// Step 3 of triage: base score, level and plain-language reasons.
import { tokens, hasNear } from './text.js';
import { CATEGORIES } from './categories.js';
import { FACTOR_POINTS, THRESHOLDS } from './weights.js';

// Checked in this order; the first service that matches is the reason shown. See findNear() for how patterns are written.
const LOSS_OF_SERVICE = [
  ['No working toilet reported', [
    'only toilet', 'only bathroom', 'only loo', 'only one|only have one|only got one|just one|just the one|only 1 + toilet|bathroom|loo|flush*', 'no other|don t have another + toilet|bathroom|loo',
    'unica|so temos uma|so ha uma|so tenho uma|so uma|unico + sanita|casa de banho|retrete|wc', 'nao temos outra|nao ha outra|nao tenho outra + sanita|casa de banho|retrete', 'unico|solo tenemos uno|solo hay uno|solo tengo uno|solo uno|solo tenemos un + bano|vater|inodoro|aseo|wc|retrete',
    'no tenemos otro|no hay otro|no tengo otro + bano|vater|inodoro|aseo',
  ]],
  ['No hot water reported', [
    'no hot water', 'hot water + without|not working|stopped|gone|ran out|runs out|isn t|still no', 'shower|showers|bath|taps + cold|freezing|ice cold|icy',
    'sem agua quente', 'agua quente + nao ha|nao temos|nao tenho|nao sai|acabou|falta|deixou de', 'duche|duches|banho|agua + gelad*|so sai fria|sai fria|agua fria|so agua fria',
    'sin agua caliente', 'agua caliente + no hay|no tenemos|no tengo|no sale|no nos sale|falta', 'ducha|duchas|ducharnos|ducharme|grifo|agua + helad*|sale fria|solo fria|agua fria',
  ]],
  ['No heating reported', [
    'no heat', 'no heating', 'without heating', 'heating|boiler|heater + not working|isn t working|stopped|broken|broke|dead|won t|doesn t work|doesn t come|not come|packed in|given up|died|is off|gone off|not turning',
    'radiators + stone cold|ice cold|freezing|all cold|none|any of', 'flat|house|apartment|home|place|inside|we are|we re + freezing',
    'sem aquecimento', 'aquecimento|caldeira|esquentador|termoacumulador + nao funciona|nao liga|nao acende|nao arranca|nao trabalha|deixou de|avari*|parou|morreu|estragad*|nao pega', 'radiadores|aquecedores + gelad*|todos frios|nenhum', 'casa|apartamento|estamos + gelad*|geleira|congelar|muito frio|morrer de frio',
    'sin calefaccion', 'calefaccion|caldera|calentador|termo + no funciona|no va|no arranca|no enciende|no se enciende|ni se enciende|ni enciende|muert*|no hay|dejado de|estropead*|rota|averiad*|parado|no calienta', 'radiadores + helad*|todos frios|ninguno', 'casa|piso|estamos + helad*|congelad*|pasando frio|mucho frio',
  ]],
  ['No power reported', [
    'no power', 'no electricity', 'without power', 'without electricity', 'power|electricity|electrics|lights + cut|is out|went out|went off|gone off|has gone|is off|outage|lost|whole flat|whole house|entire', 'blackout', 'flat|house|apartment|everything + gone dark|went dark|in the dark|pitch black',
    'main switch|breaker|trip switch|fuse + won t stay|keeps tripping|won t reset',
    'sem luz', 'sem eletricidade', 'sem electricidade', 'sem corrente', 'sem energia', 'luz|eletricidade|electricidade|corrente|energia|quadro + nao ha|nao temos|nao tenho|faltou|falta de|foi abaixo|foi se|vai abaixo|cortaram|cortada|toda a casa|casa toda', 'apagao',
    'sin luz', 'sin electricidad', 'sin corriente', 'luz|electricidad|corriente + no hay|no tenemos|no tengo|se ha ido|se fue|se nos ha ido|cortado|cortada|toda la casa|todo el piso', 'apagon', 'suministro + carece|sin|corte|cortado',
  ]],
  ['No water reported', [
    'no water', 'no running water', 'without water', 'nothing|not a drop + tap|taps', 'taps + dry|dried up|no water', 'water + cut off|shut off|is off|has gone off|no longer comes',
    'sem agua', 'agua|pinga|gota + nao ha|nao temos|nao tenho|nao sai|nao corre|nao deitam|cortaram|cortada|faltou|falta de', 'torneiras|torneira + secas|nao sai nada|nao deita|nao deitam',
    'sin agua', 'agua|gota + no hay|no tenemos|no tengo|no sale|no nos sale|no corre|han cortado|cortada', 'grifos|grifo + secos|no sale nada|no echa|no echan',
  ]],
  ["The home can't be locked", [
    'front door|entrance door|main door|flat door|apartment door|house door|door to the flat|lock|lock up + won t close|won t shut|won t lock|doesn t close|doesn t shut|doesn t lock|does not close|does not shut|does not lock|not closing|not locking|can t close|cannot close|can t lock|cannot lock|can t be locked|cannot be locked|unable to lock|no longer closes|no longer locks|stays open|wide open',
    'anyone|anybody + walk in|get in|come in|push it open',
    'porta da rua|porta de entrada|porta da entrada|porta de casa|porta principal|porta do apartamento|fechadura|porta + nao fecha|nao tranca|nao se fecha|nao da para fechar|nao da para trancar|nao consigo fechar|nao consigo trancar|nao conseguimos fechar|nao conseguimos trancar|fica aberta|sem fechar', 'qualquer pessoa|qualquer um + entrar|entra',
    'puerta de entrada|puerta de la entrada|puerta de casa|puerta del piso|puerta principal|puerta de la calle|cerradura|cerrar con llave|puerta + no cierra|no se cierra|no echa|no cierra bien|no consigo cerrar|no puedo cerrar|no podemos cerrar|no se puede cerrar|no encaja|se queda abierta|sin cerrar', 'cualquiera + entrar|entra',
  ]],
];

const VULNERABILITY = ['baby', 'babies', 'infant', 'newborn', 'new born', 'toddler', 'elderly', 'pregnant', 'disabled', 'wheelchair', 'grandmother', 'grandma', 'grandfather', 'grandad', 'asthma*',
  'oxygen', 'is ill', 'very ill', 'seriously ill', 'bedridden', 'heart|breathing + trouble|condition|problem|problems',
  'bebe*', 'recem nascid*', 'idos*', 'gravida', 'cadeira de rodas', 'avo', 'acamad*', 'deficien*', 'doente', 'asma*', 'oxigenio', 'pessoa de idade',
  'recien nacid*', 'ancian*', 'embarazada', 'silla de ruedas', 'abuel*', 'discapacidad', 'discapacitad*', 'enferm*', 'oxigeno', 'persona mayor', 'personas mayores', 'muy mayor', 'muy mayores'];
const OLD_AGE = /\b(7[5-9]|[89]\d|10\d) (years old|year old|anos)\b/; // "tiene 91 años"

export function levelFromScore(baseScore) {
  if (baseScore >= THRESHOLDS.urgent) return 'urgent';
  if (baseScore >= THRESHOLDS.normal) return 'normal';
  return 'low';
}

const ago = (days) => (days === 0 ? 'earlier today' : days === 1 ? '1 day ago' : `${days} days ago`);

/**
 * @param {{category: string, text: string, tenantFlag?: boolean, tenantFlagReason?: string|null,
 *          repeatDaysAgo?: number|null}} facts
 * @returns {{baseScore: number, level: string, reasons: {text: string, points: number}[]}}
 */
export function score({ category, text, tenantFlag = false, tenantFlagReason = null, repeatDaysAgo = null }) {
  const toks = tokens(text);
  const cat = CATEGORIES[category] ?? CATEGORIES.general;
  const reasons = [{ text: cat.label, points: cat.points }];

  const loss = LOSS_OF_SERVICE.find(([, phrases]) => phrases.some((p) => hasNear(toks, p)));
  if (loss) reasons.push({ text: loss[0], points: FACTOR_POINTS.lossOfService });

  // Vulnerability counts once, whether it comes from the tenant record or the text.
  if (tenantFlag) {
    const why = tenantFlagReason ? `: ${tenantFlagReason.charAt(0).toLowerCase()}${tenantFlagReason.slice(1)}` : '';
    reasons.push({ text: `Tenant flagged${why}`, points: FACTOR_POINTS.vulnerability });
  } else if (OLD_AGE.test(toks.join(' ')) || VULNERABILITY.some((w) => hasNear(toks, w))) {
    reasons.push({ text: 'Vulnerable person mentioned', points: FACTOR_POINTS.vulnerability });
  }

  if (repeatDaysAgo != null) {
    reasons.push({ text: `Same issue at this property ${ago(repeatDaysAgo)}`, points: FACTOR_POINTS.repeat });
  }

  const baseScore = reasons.reduce((sum, r) => sum + r.points, 0);
  return { baseScore, level: levelFromScore(baseScore), reasons };
}
