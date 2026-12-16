// Step 1 of triage. A match makes the request an Emergency, and nothing
// automatic can lower it. The rules prefer a false alarm (staff can lower it
// with a reason) over a missed emergency.
import { tokens, findNear } from './text.js';

// Already normalised: lower case, no accents, no punctuation. See findNear() for how patterns are written.
// The first group is the one that "no" or "not" can cancel.
const HAZARDS = [
  {
    hazard: 'gas',
    reason: 'Gas smell reported',
    patterns: [
      'smell*|stink*|reek*|leak*|hiss* + gas', 'cheir*|fuga|escape|escapar + gas', 'olor|olores|huel*|oler|fuga|escape + gas',
      'rotten egg|rotten eggs', 'ovos podres|ovo podre', 'huevos podridos|huevo podrido',
    ],
  },
  {
    hazard: 'carbon_monoxide',
    reason: 'Carbon monoxide reported',
    patterns: [
      'carbon monoxide', 'co alarm', 'co detector', 'monoxido', 'yellow|orange + flame', 'chama + amarela|laranja', 'llama + amarilla|naranja',
      // Feeling ill near something that burns
      'headache|headaches|dizzy|nausea|nauseous|faint|fainted + boiler|heater|cooker|hob|stove',
      'dor de cabeca|dores de cabeca|tonto|tonta|tonturas|enjoad*|desmai* + esquentador|caldeira|aquecedor|fogao',
      'dolor de cabeza|dolores de cabeza|maread*|mareos|nauseas|desmay* + caldera|calentador|estufa|brasero|cocina de gas',
    ],
  },
  {
    hazard: 'fire',
    reason: 'Fire or smoke reported',
    patterns: [
      'fire', 'smoke', 'smoking + socket|outlet|plug|fuse|boiler|oven|wire|wires|cable', 'flames', 'burning', 'burnt|melting + smell*', 'scorch*', 'melt* + socket|plug|outlet|wire|cable',
      'fogo', 'fumo', 'fumaca', 'incendio', 'chamas', 'queimad* + cheir*|tomada|ficha|fio|fios|quadro', 'arder', 'derret* + tomada|ficha|fio|fios|cabo',
      'fuego', 'humo', 'llamas + cocina|casa|piso|salon|horno|caldera', 'quemad* + olor|huel*|enchufe|cable|cables|cuadro', 'ardiendo', 'derret* + enchufe|cable|cables',
    ],
  },
  {
    hazard: 'flooding',
    reason: 'Flooding reported',
    patterns: [
      'flood*', 'burst* + pipe|pipes|water|tank|hose', 'under water', 'underwater', 'pouring|gushing|streaming|cascading|flowing + water|ceiling|wall',
      'water + light|lights|lamp|socket|sockets|fuse box|electrics + coming|comes|running|dripping|leaking|through|inside|into',
      'inundac*|inundad*|inundou|inundar|inunda', 'alagad*|alagou|alagar|alagamento', 'rebent* + cano|canos|tubo|canalizacao|agua|cilindro', 'jorra*|jorrar + agua|cano|teto|tecto|parede',
      'agua + candeeiro|lampada|tomada|quadro + cai|cair|sai|sair|escorre|escorrer|entra|entrar|pinga|pingar|dentro',
      'inundacion|inundando|encharcad*|anegad*', 'revent*|rompio|roto|rota|rompido|estall* + tuberia|tuberias|caneria|canerias|tubo', 'chorro*|chorrea*|brota* + agua|techo|pared',
      'agua + lampara|enchufe|cuadro|bombilla + cae|caer|cayendo|sale|saliendo|entra|entrando|gotea|dentro',
    ],
  },
  {
    hazard: 'electrical',
    reason: 'Electrical danger reported',
    patterns: [
      'spark|sparks|sparking|sparked', 'crackling|fizzing|flash + socket|switch|plug|outlet|fuse*|wire|wires', 'exposed|bare|live|loose|hanging + wire|wires|wiring|cable|cables', 'electric shock|electrocuted|electrical shock', 'shock|shocks|zapped + socket|switch|tap|washing machine|oven|shower|touch*',
      'faisca*', 'choque|choques + eletric*|electric*|tomada|interruptor|torneira|maquina|toco|tocar|toquei', 'fios|cabos + descarnad*|a mostra|expost*|soltos|pendurad*',
      'chispa*|chispazo*', 'cables|cable + pelad*|suelt*|al aire|colgando|a la vista|descubiert*', 'descarga|calambre|calambres|calambrazo + electric*|enchufe|interruptor|grifo|toc*|lavadora|ducha|cada vez',
    ],
  },
  {
    hazard: 'trapped',
    reason: 'Someone may be trapped',
    patterns: [
      'trapped', 'stuck in|stuck inside|locked in|locked inside + lift|elevator|bathroom|room|toilet|balcony',
      'preso|presa|presos|presas|fechad*|encravad* + no elevador|dentro do elevador|no ascensor|na casa de banho|na varanda', 'atrapad*|encerrad* + ascensor|elevador|bano|balcon|terraza|habitacion|dentro',
    ],
  },
  {
    hazard: 'lockout',
    reason: 'Lock-out or break-in reported',
    patterns: [
      'locked out|locked myself out|locked ourselves out', 'break in|breaking in|broken in|broke in|broken into|broke into', 'forced|kicked|smashed|jemmied + door|lock|window', 'burgl*|robbed|robbery|intruder|thief|thieves',
      'cannot|can t|cant|couldn t|unable to + get in|get into|get inside|enter|open the door|get back in',
      'trancad* + fora|rua|porta|fiquei|ficamos', 'assalt*|arromb*|roub*|ladrao|ladroes', 'forcaram|forcad* + porta|fechadura|janela', 'entraram + casa|apartamento + noite|porta|janela|levaram|alguem',
      'nao consigo|nao conseguimos|nao consegue|nao ha forma|nao ha maneira|sem conseguir|nao posso + entrar|abrir a porta',
      'no puedo|no podemos|no puede|no consigo|no conseguimos|no hay forma|no hay manera|sin poder + entrar|abrir la puerta', 'robo|robos|robado|robaron|robar|ladron|ladrones|atraco', 'forzar*|forzad*|reventad* + puerta|cerradura|ventana',
      'han entrado|entraron|entro alguien|ha entrado alguien + casa|piso|robar|noche', 'fuera de casa|en la calle|en el rellano + llave|llaves|encerrad*|puerta',
    ],
  },
  {
    hazard: 'structural',
    reason: 'Structural damage reported',
    patterns: [
      'collaps*|caved in|caving in|coming down|came down|fell|fallen|falling|sagging + ceiling|roof|balcony', 'collaps*|caved in|crumbl* + wall|stairs|floor',
      'caiu|cair|caindo|caido|caiam|desab*|cedeu|ceder|abateu + teto|tecto|varanda|telhado|estuque', 'desab*|cedeu|ceder|abateu + parede|escada|chao',
      'cae|caer|caido|cayo|caen|cayendo|derrumb*|hundi*|hundiendo|desplom*|vencid* + techo|balcon|tejado|cornisa', 'derrumb*|hundi*|hundiendo|desplom* + pared|muro|escalera|suelo',
    ],
  },
];

// A match is ignored only when one of these sits one or two words before it, in the same part of the sentence:
// "no gas smell" is fine, "no power, smoke in the hall" is not.
const NEGATIONS = new Set(['no', 'not', 'nao', 'sem', 'sin', 'without', 'isn', 'doesn', 'never', 'nunca', 'ni', 'nem', 'nor']);

/** The words, and the positions where a comma, full stop or similar starts a new part. */
function parts(text) {
  const toks = [], starts = new Set();
  for (const part of String(text ?? '').split(/[.,;:!?()\n]+/)) { starts.add(toks.length); toks.push(...tokens(part)); }
  return { toks, starts };
}

/** @returns {{hazard: string, reason: string} | null} */
export function detectHazard(text) {
  const { toks, starts } = parts(text);
  const negated = (i) => !starts.has(i) && (NEGATIONS.has(toks[i - 1]) || (!starts.has(i - 1) && NEGATIONS.has(toks[i - 2])));
  for (const h of HAZARDS) {
    if (h.patterns.some((p) => findNear(toks, p).some((i) => !negated(i)))) return { hazard: h.hazard, reason: h.reason };
  }
  return null;
}

export const HAZARD_KEYS = HAZARDS.map((h) => h.hazard);
