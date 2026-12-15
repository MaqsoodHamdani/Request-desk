// Step 3 of triage: base score, level and plain-language reasons.
import { tokens, hasPhrase } from './text.js';
import { CATEGORIES } from './categories.js';
import { FACTOR_POINTS, THRESHOLDS } from './weights.js';

// Checked in this order; the first service that matches is the reason shown.
const LOSS_OF_SERVICE = [
  ['No working toilet reported', ['only toilet', 'only one toilet', 'only bathroom', 'it s the only one', 'it is the only one',
    'unica sanita', 'unica casa de banho', 'unico bano', 'es el unico']],
  ['No hot water reported', ['no hot water', 'without hot water', 'sem agua quente',
    'nao ha agua quente', 'nao temos agua quente', 'sin agua caliente', 'no hay agua caliente',
    'no tenemos agua caliente']],
  ['No heating reported', ['no heating', 'no heat', 'heating not working', 'heating is not working',
    'heating stopped', 'heating broken', 'heating has stopped', 'boiler not working', 'boiler broken',
    'sem aquecimento', 'aquecimento nao funciona', 'sin calefaccion', 'no hay calefaccion',
    'calefaccion no funciona']],
  ['No power reported', ['no power', 'no electricity', 'power cut', 'power is out', 'power outage',
    'sem luz', 'sem eletricidade', 'sem electricidade', 'nao ha luz', 'sin luz', 'no hay luz',
    'sin electricidad']],
  ['No water reported', ['no water', 'without water', 'sem agua', 'nao ha agua', 'nao temos agua',
    'sin agua', 'no hay agua', 'no tenemos agua']],
];

const VULNERABILITY = ['baby', 'babies', 'infant', 'newborn', 'toddler', 'bebe', 'recem nascido',
  'idoso', 'idosa', 'anciano', 'anciana', 'elderly', 'pregnant', 'gravida', 'embarazada',
  'wheelchair', 'cadeira de rodas', 'silla de ruedas'];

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

  const loss = LOSS_OF_SERVICE.find(([, phrases]) => phrases.some((p) => hasPhrase(toks, p)));
  if (loss) reasons.push({ text: loss[0], points: FACTOR_POINTS.lossOfService });

  // Vulnerability counts once, whether it comes from the tenant record or the text.
  if (tenantFlag) {
    const why = tenantFlagReason ? `: ${tenantFlagReason.charAt(0).toLowerCase()}${tenantFlagReason.slice(1)}` : '';
    reasons.push({ text: `Tenant flagged${why}`, points: FACTOR_POINTS.vulnerability });
  } else if (VULNERABILITY.some((w) => hasPhrase(toks, w))) {
    reasons.push({ text: 'Vulnerable person mentioned', points: FACTOR_POINTS.vulnerability });
  }

  if (repeatDaysAgo != null) {
    reasons.push({ text: `Same issue at this property ${ago(repeatDaysAgo)}`, points: FACTOR_POINTS.repeat });
  }

  const baseScore = reasons.reduce((sum, r) => sum + r.points, 0);
  return { baseScore, level: levelFromScore(baseScore), reasons };
}
