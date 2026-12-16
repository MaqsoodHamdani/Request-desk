// Step 1 of triage. A match makes the request an Emergency, and nothing
// automatic can lower it. The rules prefer a false alarm (staff can lower it
// with a reason) over a missed emergency.
import { tokens, findNear } from './text.js';

// Already normalised: lower case, no accents, no punctuation. See findNear() for how patterns are written.
// The first group is the one that "no" or "not" can cancel.
const PEOPLE = {
  en: 'mother|father|mum|dad|wife|husband|grandmother|grandfather|neighbour|neighbor|son|daughter|child|baby|someone|man|woman',
  pt: 'mae|pai|mulher|marido|avo|vizinho|vizinha|filho|filha|crianca|bebe|alguem|senhora|senhor',
  es: 'madre|padre|mujer|marido|abuela|abuelo|vecino|vecina|hijo|hija|nino|nina|bebe|alguien|senora|senor',
};
/** A person and what happened, directly after each other: "my mother fell" counts, "a tile fell near my mother" doesn't. */
const person = (lang, ...verbs) => PEOPLE[lang].split('|').flatMap((who) => verbs.map((v) => `${who} ${v}`)).join('|');

const HAZARDS = [
  {
    hazard: 'person',
    reason: 'Someone may be hurt or threatened',
    patterns: [
      person('en', 'fell', 'has fallen', 'had a fall'), `bleeding|collapsed|passed out|not moving|isn t moving|violent + ${PEOPLE.en}|he|she`,
      'unconscious|not breathing|can t breathe|cannot breathe|heart attack|having a stroke|call an ambulance|need an ambulance',
      'kill|killing|hurt|hurting|harm + myself', 'suicid*|end my life|want to die|kill me', `knife|gun|weapon|threatening|attacked + ${PEOPLE.en}|he|she|me|us|door`,
      person('pt', 'caiu'), `a sangrar|nao se mexe|desmaiou + ${PEOPLE.pt}|ele|ela`,
      'inconsciente|nao respira|nao consigo respirar|ataque cardiaco|avc|chamem uma ambulancia|preciso de uma ambulancia',
      'matar me|me matar|acabar com a minha vida|quero morrer', `faca|pistola|arma|ameac*|agredi* + ${PEOPLE.pt}|ele|ela|me|nos|porta`,
      person('es', 'se cayo', 'se ha caido'), `sangrando|no se mueve|se desmayo + ${PEOPLE.es}|ella`,
      'inconsciente|no respira|no puedo respirar|no consigo respirar|infarto|ictus|llamen a una ambulancia|necesito una ambulancia',
      'matarme|quitarme la vida|quiero morir|acabar con mi vida', `cuchillo|navaja|pistola|arma|amenaz*|agredi* + ${PEOPLE.es}|ella|me|nos|puerta`,
    ],
  },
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
      'alarm|alarms|detector|detectors|alarme|alarma + going off|went off|ringing|sounding|a tocar|disparou|tocou|sonando|salto|suena',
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

// Things named after a danger. "The fire door squeaks" is not a fire.
const HARMLESS = ['fire door', 'fire doors', 'fire extinguisher', 'fire extinguishers', 'fire escape', 'fire alarm', 'fire alarms', 'fire certificate', 'fire insurance', 'fire drill',
  'smoke alarm', 'smoke alarms', 'smoke detector', 'smoke detectors', 'alarme de incendio', 'detetor de fumo', 'detetores de fumo', 'detector de fumo', 'porta corta fogo', 'escada de incendio', 'seguro de incendio',
  'alarma de incendios', 'detector de humo', 'detectores de humo', 'puerta contra incendios', 'escalera de incendios', 'seguro de incendios'].map((p) => p.split(' '));

/** The same words in the same places, with the harmless names blanked out. */
function withoutHarmless(toks) {
  const out = [...toks];
  toks.forEach((_, i) => {
    for (const name of HARMLESS) if (name.every((w, j) => toks[i + j] === w)) out.fill('', i, i + name.length);
  });
  return out;
}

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
  const { toks: all, starts } = parts(text);
  const toks = withoutHarmless(all);
  const negated = (i) => !starts.has(i) && (NEGATIONS.has(toks[i - 1]) || (!starts.has(i - 1) && NEGATIONS.has(toks[i - 2])));
  for (const h of HAZARDS) {
    if (h.patterns.some((p) => findNear(p.startsWith('alarm|') ? all : toks, p).some((i) => !negated(i)))) return { hazard: h.hazard, reason: h.reason };
  }
  return null;
}

export const HAZARD_KEYS = HAZARDS.map((h) => h.hazard);
