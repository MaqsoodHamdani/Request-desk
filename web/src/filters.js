// The filters on the Requests page. They live in the address, e.g. #/requests?show=late&who=any,
// so Back, refresh and a shared link all keep them.
const isOpen = (r) => r.status !== 'closed';

export const SHOW = {
  open: { label: 'All open', test: isOpen },
  new: { label: 'New', test: (r) => r.status === 'new' },
  in_progress: { label: 'In progress', test: (r) => r.status === 'in_progress' },
  on_hold: { label: 'On hold', test: (r) => r.status === 'waiting' },
  late: { label: 'Late', test: (r) => isOpen(r) && r.overdue },
  done: { label: 'Done', test: (r) => !isOpen(r) },
};
export const WHO = { me: 'Assigned to me', any: 'Anyone', none: 'Unassigned' };
export const DATES = { any: 'Any date', today: 'Received today', week: 'Received in last 7 days', month: 'Received in last 30 days', custom: 'Received between' };
const PRIORITIES = ['any', 'emergency', 'urgent', 'normal', 'low'];
const DEFAULTS = { show: 'open', who: 'me', priority: 'any', date: 'any', from: '', to: '' };

/** Anything unknown in the address falls back to the default. */
export function readFilters(query) {
  const p = new URLSearchParams(query);
  const pick = (key, allowed) => (allowed.includes(p.get(key)) ? p.get(key) : DEFAULTS[key]);
  const date = pick('date', Object.keys(DATES));
  const day = (key) => (date === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(p.get(key)) ? p.get(key) : '');
  return {
    show: pick('show', Object.keys(SHOW)), who: pick('who', Object.keys(WHO)), priority: pick('priority', PRIORITIES),
    date, from: day('from'), to: day('to'),
  };
}

/** The address for these filters. Defaults are left out. */
export function filterLink(filters = {}) {
  const p = new URLSearchParams(Object.keys(DEFAULTS).filter((k) => filters[k] && filters[k] !== DEFAULTS[k]).map((k) => [k, filters[k]]));
  return p.size ? `#/requests?${p}` : '#/requests';
}

/** The day on the viewer's calendar, as a date input writes it: 2026-12-15. */
const dayOf = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** First and last day to list, both included. Empty means no limit. */
function dayRange({ date, from, to }, now) {
  if (date === 'custom') return [from, to];
  const back = { today: 0, week: 6, month: 29 }[date];
  if (back === undefined) return ['', ''];
  const d = new Date(now);
  d.setDate(d.getDate() - back);
  return [dayOf(d), ''];
}

const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Everything except `show`, so each bubble can count what it would list. Dates are when the request arrived. */
export function narrow(items, filters, search, meId, now) {
  const { who, priority } = filters;
  const q = plain(search).trim();
  const [first, last] = dayRange(filters, now);
  return items.filter((r) => {
    const day = dayOf(new Date(r.receivedAt));
    return (who === 'any' || (who === 'me' ? r.assignee?.id === meId : !r.assignee))
      && (priority === 'any' || r.level === priority)
      && (!first || day >= first) && (!last || day <= last)
      && (!q || plain([`#${r.id}`, r.summary, r.property?.ref, r.property?.address, r.property?.city, r.tenant?.fullName, r.sender, r.categoryLabel].join(' ')).includes(q));
  });
}
