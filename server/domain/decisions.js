// Which rule fits a decision, who may answer it, and how a rule reads. No database.
// The rule form in the browser uses this file too, so both always agree.

export const TYPES = {
  spending: { label: 'Spending', many: 'Spending' },
  exception: { label: 'Exception', many: 'Exceptions' },
  vendor_conflict: { label: 'Vendor conflict', many: 'Vendor conflicts' },
  tenant_dispute: { label: 'Tenant dispute', many: 'Tenant disputes' },
};
export const ACTIONS = {
  approve: 'approve automatically',
  tell: 'staff follow the rule',
  owner: 'owner must agree',
  lead: 'team lead decides',
};
export const MAX_CENTS = 100_000_000;

/** 12050 -> "€120.50", 60000 -> "€600" */
export const euros = (cents) => `€${(cents / 100).toLocaleString('en-GB', cents % 100 ? { minimumFractionDigits: 2 } : {})}`;

/**
 * @typedef {{id?: number, type: string|null, body?: string|null, propertyId: number|null, category: string|null,
 *            overCents: number|null, upToCents: number|null, action: string}} Rule  null means any.
 *   With a body, the rule is written in plain words: it has no type or category, and AI finds the questions it fits.
 */

// The more specific rule wins: its property first, then its category, then its season. So a newer all-year rule can't undo a Quiet limit.
const rank = (r) => (r.propertyId ? 4 : 0) + (r.category ? 2 : 0) + (r.mode ? 1 : 0);
const isOwner = (r) => r.action === 'owner';
const floor = (r) => r.overCents ?? 0;
const ceiling = (r) => r.upToCents ?? Infinity;
const meet = (a, b) => a === null || b === null || a === b;

/**
 * The rule that decides this case, or null: then the team lead answers.
 * An owner rule can never be skipped: above its upper limit the team lead answers, whatever broader rules say.
 * After a decline nothing else applies, so a smaller amount can't slip through.
 * @param {Rule[]} rules
 * @param {{type: string, propertyId: number|null, category: string, costCents: number|null, declinedBefore: boolean}} c
 */
export function pickRule(rules, c) {
  const here = rules.filter((r) => r.type === c.type
    && (r.propertyId === null || r.propertyId === c.propertyId)
    && (r.category === null || r.category === c.category));
  const aboveOwner = here.some((r) => isOwner(r) && c.costCents > ceiling(r));
  const fits = here.filter((r) => (c.type !== 'spending' || (c.costCents > floor(r) && c.costCents <= ceiling(r)))
    && (isOwner(r) || !(c.declinedBefore || aboveOwner)));
  return fits.sort((a, b) => isOwner(b) - isOwner(a) || rank(b) - rank(a) || b.id - a.id)[0] ?? null;
}

/** Above the limit of an owner rule here: the team lead answers, whatever other rules say. */
const overOwnerLimit = (rules, c) => rules.some((r) => isOwner(r) && !r.body && r.type === 'spending' && meet(r.category, c.category)
  && (r.propertyId === null || r.propertyId === c.propertyId) && c.costCents > ceiling(r));
/** Money follows the spending rules, whatever type was chosen. undefined: the question has no cost. */
const forMoney = (rules, c) => (c.costCents ? pickRule(rules, { ...c, type: 'spending' }) : undefined);

/** The written rules AI may choose from. None when the owner must be asked, or when a person said no before. */
export function forAi(rules, c) {
  if (c.saidNo || c.declinedBefore || overOwnerLimit(rules, c) || [pickRule(rules, c), forMoney(rules, c)].some((r) => r && isOwner(r))) return [];
  return rules.filter((r) => r.body && (r.propertyId === null || r.propertyId === c.propertyId));
}

const STRICT = { tell: 0, approve: 1, lead: 3, owner: 4 };
const stricter = (a, b) => (b !== undefined && STRICT[b?.action ?? 'lead'] > STRICT[a?.action ?? 'lead'] ? b : a);

/**
 * The rule that counts in the end, or null: then the team lead answers. AI only names a written rule; the amounts are checked here.
 * @param {Rule|null} written the rule AI is sure about
 */
export function settle(rules, c, written = null) {
  const money = forMoney(rules, c);
  if (!written) return stricter(pickRule(rules, c), money);
  if (written.upToCents !== null) return c.costCents && c.costCents <= written.upToCents ? written : null;
  return written.action === 'tell' ? written : stricter(written, money); // no limit of its own: the usual amounts apply
}

const overlap = (a, b) => a.type === b.type && floor(a) < ceiling(b) && floor(b) < ceiling(a);

/** Live rules that a new one takes the place of: the same scope, and some of the same amounts. */
export const replacedBy = (rules, draft) => (draft.body ? [] : rules).filter((r) => overlap(r, draft)
  && r.propertyId === draft.propertyId && r.category === draft.category && isOwner(r) === isOwner(draft) && (r.mode ?? null) === (draft.mode ?? null));

/** Live rules that still win over a new one in some cases. */
export const goingFirst = (rules, draft) => rules.filter((r) => meet(r.propertyId, draft.propertyId) && meet(r.category, draft.category)
  && (isOwner(r) === isOwner(draft) ? overlap(r, draft) && rank(r) > rank(draft) : isOwner(r) && overlap({ ...r, upToCents: null }, draft)));

/**
 * Who can answer besides the team lead, from the property's people today. Only the owner's answer is passed on by them:
 * everything else is the team lead's.
 * @param {string} action what the rule says, or 'lead' when no rule fits
 * @param {{mainStaffId: number|null, backupStaffId: number|null}|null} property
 */
export function answerers(action, property) {
  if (!property || action !== 'owner') return [];
  return [property.mainStaffId, property.backupStaffId].filter(Boolean);
}

/** Why a rule can't be saved, or null. */
export function ruleProblem({ type, body = null, overCents, upToCents, action }) {
  if (body !== null) return body.trim().length < 10 ? 'Write the rule in a full sentence' : null;
  if (action === 'tell') return 'Only a rule in your own words can tell staff what to do';
  if (type !== 'spending') {
    if (action === 'approve') return 'Only spending can be approved automatically';
    if (overCents !== null || upToCents !== null) return 'Only spending rules have amounts';
    return null;
  }
  if (action === 'approve' && upToCents === null) return 'Automatic approval needs an upper limit';
  if (floor({ overCents }) >= ceiling({ upToCents })) return '"Up to" must be more than "over"';
  return null;
}

/** "Spending up to €200 at any property: approve automatically" */
export function ruleText(rule, names) {
  const text = baseText(rule, names);
  return rule.mode ? `${text} (${{ peak: 'Peak', quiet: 'Quiet' }[rule.mode]} only)` : text;
}

function baseText({ type, body, overCents, upToCents, action }, { propertyRef, categoryLabel }) {
  if (body) {
    const scope = [propertyRef && `at ${propertyRef}`, upToCents && `up to ${euros(upToCents)}`].filter(Boolean).join(', ');
    return `“${body}”${scope && ` (${scope})`}: ${ACTIONS[action]}`;
  }
  return [
    TYPES[type].many, categoryLabel && `(${categoryLabel})`,
    overCents && `over ${euros(overCents)}`, upToCents && `up to ${euros(upToCents)}`,
    `at ${propertyRef ?? 'any property'}: ${ACTIONS[action]}${action === 'owner' && upToCents ? ', above that the team lead decides' : ''}`,
  ].filter(Boolean).join(' ');
}
