// The filters on the Requests page. They live in the address, e.g. #/requests?show=late&who=any,
// so Back, refresh and a shared link all keep them. `q` is the search text.
import { matches, readQuery } from './search.js';
import { answeredBy, channelWord, contact, senderName } from './format.js';

/** Assigned to this person, or to someone away whom they cover for. App.jsx adds `coveredBy`. */
export const isMine = (r, meId) => Boolean(r.assignee) && [r.assignee.id, r.assignee.coveredBy?.id].includes(meId);
const isOpen = (r) => r.status !== 'closed';

export const SHOW = {
  open: { label: 'All open', test: isOpen },
  new: { label: 'New', test: (r) => r.status === 'new' },
  in_progress: { label: 'In progress', test: (r) => r.status === 'in_progress' },
  on_hold: { label: 'On hold', test: (r) => r.status === 'waiting' },
  late: { label: 'Late', test: (r) => isOpen(r) && r.overdue },
  done: { label: 'Done', test: (r) => !isOpen(r) },
};
/** Besides these, `who` can be a staff ID. */
export const WHO = { me: 'Assigned to me', any: 'Anyone', none: 'Unassigned' };
export const DATES = { any: 'Any date', today: 'Received today', week: 'Received in last 7 days', month: 'Received in last 30 days', custom: 'Received between' };
const PRIORITIES = ['any', 'emergency', 'urgent', 'normal', 'low', 'check']; // check: the app was not sure
const DEFAULTS = { show: 'open', who: 'me', priority: 'any', date: 'any', from: '', to: '', q: '' };

/** Anything unknown in the address falls back to the default. */
export function readFilters(query) {
  const p = new URLSearchParams(query);
  const pick = (key, allowed) => (allowed.includes(p.get(key)) ? p.get(key) : DEFAULTS[key]);
  const date = pick('date', Object.keys(DATES));
  const who = /^\d+$/.test(p.get('who')) ? p.get('who') : pick('who', Object.keys(WHO));
  const day = (key) => (date === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(p.get(key)) ? p.get(key) : '');
  return {
    show: pick('show', Object.keys(SHOW)), who, priority: pick('priority', PRIORITIES),
    date, from: day('from'), to: day('to'), q: p.get('q') ?? '',
  };
}

/** The address for these filters. Defaults are left out. */
export function filterLink(filters = {}) {
  const p = new URLSearchParams(Object.keys(DEFAULTS).filter((k) => filters[k] && filters[k] !== DEFAULTS[k]).map((k) => [k, filters[k]]));
  return p.size ? `#/requests?${p}` : '#/requests';
}

/** The day on the viewer's calendar, as a date input writes it: 2026-12-15. */
export const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** First and last day to list, both included. Empty means no limit. */
function dayRange({ date, from, to }, now) {
  if (date === 'custom') return [from, to];
  const back = { today: 0, week: 6, month: 29 }[date];
  if (back === undefined) return ['', ''];
  const d = new Date(now);
  d.setDate(d.getDate() - back);
  return [dayOf(d), ''];
}

/** What search looks at in each list: `seen` is in the table, `more` is not. The first name of staff is shown, the rest is not. */
const first = (person) => person?.name.split(' ')[0];
const staffName = (label, person) => (person ? [{ label, text: person.name }] : []);
export const requestRow = (r) => ({
  id: r.id, seen: [r.summary, r.property?.ref, r.property?.address, senderName(r), first(r.assignee)],
  more: [...(r.property ? [{ label: 'City', text: r.property.city }] : []), ...staffName('Assignee', r.assignee), ...(r.more ?? [])],
});
export const propertyRow = (p) => ({
  id: null, seen: [p.ref, p.address, p.city, ...p.tenants.map((t) => t.fullName), ...p.vendors.map((v) => v.name), first(p.main), first(p.backup)],
  more: [...staffName('Main person', p.main), ...staffName('Backup', p.backup), ...(p.more ?? [])],
});
export const vendorRow = (v) => ({ id: null, seen: [v.name, v.tradeLabel, v.cities, contact(v.phone) || v.email], more: v.phone && v.email ? [{ label: 'Email', text: v.email }] : [] });

/** Everything except `show`, so each bubble can count what it would list. Dates are when the request arrived. */
export function narrow(items, filters, meId, now) {
  const { who, priority } = filters;
  const query = readQuery(filters.q);
  const [first, last] = dayRange(filters, now);
  return items.filter((r) => {
    const day = dayOf(new Date(r.receivedAt));
    return (who === 'any' || (who === 'none' ? !r.assignee : who === 'me' ? isMine(r, meId) : r.assignee?.id === Number(who)))
      && (priority === 'any' || (priority === 'check' ? r.needsCheck : r.level === priority))
      && (!first || day >= first) && (!last || day <= last)
      && matches(requestRow(r), query);
  });
}

// ---------- Properties, vendors and the log ----------
export const PROPERTY_SHOW = {
  all: { label: 'All', test: () => true },
  no_backup: { label: 'No backup', test: (p) => !p.backup },
  missing: { label: 'Missing details', test: (p) => p.missing.length > 0 },
  one_person: { label: 'Known by one person', test: (p) => Boolean(p.knownBy) },
  nothing: { label: 'Nothing recorded', test: (p) => p.nothingRecorded },
};

export function readPropertyFilters(query) {
  const p = new URLSearchParams(query);
  return { show: Object.hasOwn(PROPERTY_SHOW, p.get('show')) ? p.get('show') : 'all', person: /^\d+$/.test(p.get('person')) ? p.get('person') : 'any', q: p.get('q') ?? '' };
}
export function propertyLink({ show = 'all', person = 'any', q = '' } = {}) {
  const p = new URLSearchParams([...(show === 'all' ? [] : [['show', show]]), ...(person === 'any' ? [] : [['person', person]]), ...(q ? [['q', q]] : [])]);
  return p.size ? `#/properties?${p}` : '#/properties';
}

/** Everything except `show`, so each bubble can count what it would list. */
export const narrowProperties = (items, { person = 'any', q }) => {
  const query = readQuery(q);
  return items.filter((p) => (person === 'any' || [p.main?.id, p.backup?.id].includes(Number(person))) && matches(propertyRow(p), query));
};

export function readVendorFilters(query) {
  const p = new URLSearchParams(query);
  return { trade: p.get('trade') || 'any', q: p.get('q') ?? '' };
}
export function vendorLink({ trade = 'any', q = '' } = {}) {
  const p = new URLSearchParams([...(trade === 'any' ? [] : [['trade', trade]]), ...(q ? [['q', q]] : [])]);
  return p.size ? `#/vendors?${p}` : '#/vendors';
}
export const narrowVendors = (items, { trade = 'any', q }) => {
  const query = readQuery(q);
  return items.filter((v) => (trade === 'any' || v.trade === trade) && matches(vendorRow(v), query));
};

// ---------- Decisions ----------
export const DECISION_SHOW = { me: 'For me', waiting: 'All waiting', auto: 'Answered by rules and AI', decided: 'All decided', rules: 'Rules' };

export function readDecisionFilters(query) {
  const p = new URLSearchParams(query);
  return { show: Object.hasOwn(DECISION_SHOW, p.get('show')) ? p.get('show') : 'me', q: p.get('q') ?? '' };
}
export function decisionLink({ show = 'me', q = '' } = {}) {
  const p = new URLSearchParams([...(show === 'me' ? [] : [['show', show]]), ...(q ? [['q', q]] : [])]);
  return p.size ? `#/decisions?${p}` : '#/decisions';
}
export const decisionRow = (d) => ({
  id: d.request.id, seen: [d.question, d.typeLabel, d.reason, d.request.property?.ref, d.answeredBy && answeredBy(d)],
  more: [
    { label: 'Request', text: d.request.summary }, { label: 'Asked by', text: d.askedBy.name }, { label: 'Category', text: d.request.categoryLabel },
    ...(d.request.vendor ? [{ label: 'Vendor', text: d.request.vendor.name }] : []), ...(d.request.tenant ? [{ label: 'Tenant', text: d.request.tenant }] : []),
    ...(d.request.property ? [{ label: 'Address', text: `${d.request.property.address}, ${d.request.property.city}` }] : []),
  ],
});
export const narrowDecisions = (items, q) => {
  const query = readQuery(q);
  return items.filter((d) => matches(decisionRow(d), query));
};

// ---------- Alerts and outbox ----------
export const ALERTS = { all: 'All', check: 'Priority not checked', not_started: 'Not started', on_hold: 'On hold too long', decision: 'Waiting for a decision', not_finished: 'Not finished', ai_answered: 'Answered by AI' };
export const KIND = { alert: ['bell', 'Late alert'], done: ['check', 'Request done'], reply: ['send', 'Reply to tenant'] };

export function readAlertFilters(query) {
  const p = new URLSearchParams(query);
  return { type: Object.hasOwn(ALERTS, p.get('type')) ? p.get('type') : 'all', q: p.get('q') ?? '' };
}
export function alertLink({ type = 'all', q = '' } = {}) {
  const p = new URLSearchParams([...(type === 'all' ? [] : [['type', type]]), ...(q ? [['q', q]] : [])]);
  return p.size ? `#/alerts?${p}` : '#/alerts';
}
export const outboxLink = ({ q = '' } = {}) => (q ? `#/outbox?${new URLSearchParams({ q })}` : '#/outbox');

/** @param request the same request from the Requests list, which knows the tenant, phone number and vendor */
export function alertRow(a, request) {
  const r = a.request;
  const also = request ? requestRow(request) : null;
  return {
    id: r.id, seen: [r.summary, a.label, r.property?.ref, r.assignee?.name],
    more: [
      ...(request ? [{ label: 'From', text: senderName(request) }] : []),
      ...(r.property ? [{ label: 'Address', text: r.property.address }] : []), ...(also?.more ?? []),
    ],
  };
}
export function narrowAlerts(items, requests, q) {
  const query = readQuery(q), byId = new Map((requests ?? []).map((r) => [r.id, r]));
  return items.filter((a) => matches(alertRow(a, byId.get(a.request.id)), query));
}

export const messageRow = (m) => ({
  id: m.requestId, seen: [m.subject ?? KIND[m.kind][1], KIND[m.kind][1], channelWord(m.channel), contact(m.recipient)],
  more: [{ label: 'Message', text: m.body }],
});
export const narrowOutbox = (items, q) => {
  const query = readQuery(q);
  return items.filter((m) => matches(messageRow(m), query));
};

export const filterLog = (log, { person, kind }) => log.filter((e) => (
  (person === 'any' || e.actor?.id === Number(person)) && (kind === 'any' || e.kind === kind)));
