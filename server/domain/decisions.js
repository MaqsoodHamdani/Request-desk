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
  main: 'main person decides',
  owner: 'owner must agree',
  lead: 'team lead decides',
};
export const MAX_CENTS = 100_000_000;

/** 12050 -> "€120.50", 60000 -> "€600" */
export const euros = (cents) => `€${(cents / 100).toLocaleString('en-GB', cents % 100 ? { minimumFractionDigits: 2 } : {})}`;

/**
 * @typedef {{id?: number, type: string, propertyId: number|null, category: string|null,
 *            overCents: number|null, upToCents: number|null, action: string}} Rule  null means any
 */

const rank = (r) => (r.propertyId ? 2 : 0) + (r.category ? 1 : 0);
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

const overlap = (a, b) => a.type === b.type && floor(a) < ceiling(b) && floor(b) < ceiling(a);

/** Live rules that a new one takes the place of: the same scope, and some of the same amounts. */
export const replacedBy = (rules, draft) => rules.filter((r) => overlap(r, draft)
  && r.propertyId === draft.propertyId && r.category === draft.category && isOwner(r) === isOwner(draft));

/** Live rules that still win over a new one in some cases. */
export const goingFirst = (rules, draft) => rules.filter((r) => meet(r.propertyId, draft.propertyId) && meet(r.category, draft.category)
  && (isOwner(r) === isOwner(draft) ? overlap(r, draft) && rank(r) > rank(draft) : isOwner(r) && overlap({ ...r, upToCents: null }, draft)));

/**
 * Who can answer, from the property's people today. Nobody means: the team lead.
 * @param {string} action what the rule says, or 'lead' when no rule fits
 * @param {{mainStaffId: number|null, backupStaffId: number|null}|null} property
 */
export function answerers(action, property, askedById) {
  if (!property || !['main', 'owner'].includes(action)) return [];
  return [property.mainStaffId, property.backupStaffId].filter((id) => id && (action === 'owner' || id !== askedById));
}

/** Why a rule can't be saved, or null. */
export function ruleProblem({ type, overCents, upToCents, action }) {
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
export function ruleText({ type, overCents, upToCents, action }, { propertyRef, categoryLabel }) {
  return [
    TYPES[type].many, categoryLabel && `(${categoryLabel})`,
    overCents && `over ${euros(overCents)}`, upToCents && `up to ${euros(upToCents)}`,
    `at ${propertyRef ?? 'any property'}: ${ACTIONS[action]}${action === 'owner' && upToCents ? ', above that the team lead decides' : ''}`,
  ].filter(Boolean).join(' ');
}
