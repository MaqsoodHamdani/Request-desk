// Turns passed time limits into alerts, and clears them when the request moves on.
// check() can run as often as you like: it only acts on what changed.
import { tx } from '../db/connection.js';
import { fieldLimits, limits, isPast } from '../domain/targets.js';
import { LEVELS, ON_SITE_HOURS } from '../domain/weights.js';

export const ALERT_LABEL = {
  check: 'Priority not checked',
  not_started: 'Not started',
  on_hold: 'On hold too long',
  decision: 'Waiting for a decision',
  not_finished: 'Not finished',
  ai_answered: 'Answered by AI',
  no_field: 'Nobody sent',
  not_on_site: 'Nobody on site',
  field_back: 'Sent back by the field team',
};
const PROBLEM = {
  check: 'needs someone to check its priority',
  not_started: 'has not been started',
  on_hold: 'has been on hold for more than 24 hours',
  decision: 'is waiting for a decision',
  not_finished: 'is not finished',
  no_field: 'needs someone from the field team, and nobody has been given the visit',
  not_on_site: `has nobody on site ${ON_SITE_HOURS} hours after it arrived`,
  field_back: 'was sent back by the field team: someone has to go again',
};
const LEVEL = { emergency: 'Emergency', urgent: 'Urgent', normal: 'Normal', low: 'Low' };

/** @param {string|undefined} cover who does it while the assignee is away */
function alertEmail(r, type, decision, cover) {
  return {
    subject: `Late: request #${r.id} ${PROBLEM[type]}`,
    body: [
      `Request #${r.id} ${PROBLEM[type]}.`,
      '',
      `Problem: ${r.summary}`,
      ...(type === 'decision' ? [`To decide: ${decision.question}`] : []),
      `Priority: ${LEVEL[r.level]}${type === 'check' ? `. ${r.needsCheck}.` : ''}`,
      `Property: ${r.propertyRef ? `${r.propertyRef}, ${r.propertyAddress}` : 'Not matched to a property'}`,
      `Tenant: ${r.tenantName ?? r.sender ?? 'Unknown'}`,
      `Assigned to: ${r.assigneeName ?? 'Nobody'}${cover ? ` (away, ${cover} covers)` : ''}`,
    ].join('\n'),
  };
}

export function makeAlerts({ db, repos, outbox, clock, away, access }) {
  /** @param {{notify?: boolean}} opts notify: false records alerts without emailing (sample data) */
  function check({ notify = true } = {}) {
    const now = clock.now();
    const nowIso = now.toISOString();
    const due = new Map();
    const waiting = new Map(repos.decisions.waiting().map((d) => [d.requestId, d]));
    const visits = Map.groupBy(repos.visits.openForRequests(), (v) => v.requestId);
    // The field team sent a visit back: the request's owner has to act at once, so it is late from just before then.
    const back = new Map(repos.visits.sentBack().map((v) => [v.requestId, { type: 'field_back', dueAt: new Date(Date.parse(v.backAt) - 1).toISOString() }]));
    for (const r of repos.requests.list('open')) {
      for (const l of [...limits({ ...r, country: r.propertyCountry }), ...fieldLimits(r, visits.get(r.id) ?? []), ...(back.has(r.id) ? [back.get(r.id)] : [])]) {
        if (isPast(l.dueAt, now)) due.set(`${r.id}:${l.type}`, { request: r, ...l });
      }
    }

    const coverOf = (id) => { const c = id && away.standIn(id); return c && c !== id ? repos.staff.get(c).name : undefined; };

    tx(db, () => {
      for (const a of repos.alerts.open()) {
        if (a.type === 'ai_answered') continue; // not a time limit: stays until someone has seen it
        const key = `${a.requestId}:${a.type}`;
        if (due.has(key)) due.delete(key); // already raised
        else repos.alerts.clear(a.id, nowIso);
      }
      // Cleared by hand: stays away, until another limit passes (a new priority, a new hold).
      for (const a of repos.alerts.clearedByHand()) if (due.get(`${a.requestId}:${a.type}`)?.dueAt === a.dueAt) due.delete(`${a.requestId}:${a.type}`);
      for (const { request, type, dueAt } of due.values()) {
        repos.alerts.insert({ requestId: request.id, type, dueAt, createdAt: nowIso });
        if (notify) outbox.toReviewer({ requestId: request.id, kind: 'alert', ...alertEmail(request, type, waiting.get(request.id), coverOf(request.assigneeId)) });
      }
    });
  }

  /** Alerts on requests this person works on: their own, unassigned and covered ones. The lead gets all. */
  const theirs = (staff) => (a) => access.access(staff, repos.requests.get(a.requestId)) === 'change';

  function list(staff) {
    const view = (a) => {
      const r = repos.requests.get(a.requestId);
      return {
        id: a.id, type: a.type, label: ALERT_LABEL[a.type], dueAt: a.dueAt, createdAt: a.createdAt, clearedAt: a.clearedAt, clearedBy: a.clearedByName ?? null,
        request: {
          id: r.id, summary: r.summary, level: r.level, status: r.status, holdReason: r.holdReason,
          property: r.propertyId ? { ref: r.propertyRef, address: r.propertyAddress } : null,
          assignee: r.assigneeId ? { id: r.assigneeId, name: r.assigneeName } : null,
        },
      };
    };
    const byPriority = (a, b) => LEVELS.indexOf(a.request.level) - LEVELS.indexOf(b.request.level); // then longest late
    return { open: repos.alerts.open().filter(theirs(staff)).map(view).sort(byPriority), cleared: repos.alerts.cleared(500).filter(theirs(staff)).slice(0, 20).map(view) }; // ponytail: an employee's 20 among the last 500
  }

  /** Staff have seen these. The requests themselves stay as late as they were. */
  function clear(ids, actor) {
    const now = clock.now().toISOString();
    const wanted = repos.alerts.open().filter((a) => ids.includes(a.id)).filter(theirs(actor));
    tx(db, () => wanted.forEach((a) => repos.alerts.clear(a.id, now, actor.id)));
    return { cleared: wanted.length };
  }

  return { check, clear, list, openCount: (staff) => repos.alerts.open().filter(theirs(staff)).length };
}
