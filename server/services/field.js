// The field team's day: who does which visit, and a draft for each visit waiting for someone.
// A draft changes nothing. Only the team lead's confirm moves anyone, and it is logged with the reasons.
import { tx } from '../db/connection.js';
import { activeOn, dayLoad, placingOrder, propose, shownDay, travel } from '../domain/plan.js';
import { finishDueAt, localDate } from '../domain/targets.js';
import { ZONES } from '../domain/weights.js';
import { shortSummary } from '../domain/text.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { isDay } from './modes.js';

const LEVEL = { emergency: 'Emergency', urgent: 'Urgent', normal: 'Normal', low: 'Low' };
const SKILL = { cleaning: 'cleaning', maintenance: 'maintenance' };

/** Why a visit sits where it does on the board. */
function why(v) {
  if (v.level === 'emergency') return 'Emergency: goes first';
  if (v.fixed) return `Fixed, ${v.windowFrom}–${v.windowTo}: never moved by the planner`;
  const key = v.importance === 'key' ? 'key property' : null;
  if (v.dueAt) return [LEVEL[v.level], `due ${shownDay(v.dueAt, v.country)}`, key].filter(Boolean).join(', ');
  return `Flexible${key ? `, ${key}` : ''}: can move to another day`;
}

/** What the planner compares: a draft still stands if the same visits go to the same people on the same days. */
const signature = (p) => JSON.stringify([p.to?.id ?? null, p.moves.map((m) => [m.visitId, m.toId, m.day])]);

export function makeField({ db, repos, clock, access }) {
  // ponytail: the field team is in Lisbon, so its days are Lisbon days.
  const today = () => localDate(clock.now(), 'PT');
  const mustLead = (actor, what) => { if (actor.role !== 'lead') throw forbidden(`Only a team lead can ${what}`); };

  /** A request's visit is due when the request must be finished, read live, unless the team lead set a date. */
  function toVisit(v) {
    return {
      id: v.id, title: v.title, label: `${v.title} at ${v.propertyRef}`, day: v.day, skill: v.skill, fixed: Boolean(v.fixed),
      windowFrom: v.windowFrom, windowTo: v.windowTo, minutes: v.minutes,
      zone: v.zone, zoneLabel: ZONES[v.zone]?.label ?? null, country: v.country, importance: v.importance,
      property: { id: v.propertyId, ref: v.propertyRef, address: v.propertyAddress },
      requestId: v.requestId, level: v.requestId ? v.level : null,
      assigneeId: v.assigneeId, assignee: v.assigneeId ? { id: v.assigneeId, name: v.assigneeName } : null,
      dueAt: v.dueAt ?? (v.requestId ? finishDueAt(v.level, v.receivedAt, v.mode) : null), dueSet: Boolean(v.dueAt),
      assignedAt: v.assignedAt, arrivedAt: v.arrivedAt, finishedAt: v.finishedAt, locked: Boolean(v.arrivedAt || v.finishedAt),
    };
  }

  /** The day's visits. One given to someone not working that day waits for someone again. */
  function dayVisits(day, team) {
    const on = new Set(team.filter((p) => activeOn(p, day)).map((p) => p.id));
    return repos.visits.onDay(day).map(toVisit).map((v) => (!v.assigneeId || on.has(v.assigneeId) ? v
      : { ...v, assigneeId: null, assignee: null, why: `${v.assignee.name} isn't working that day` }));
  }

  function draft(day, team, visits, visit) {
    const p = propose({ day, people: team, visits, visit });
    return { ...p, expect: signature(p) };
  }

  function board(day, actor) {
    mustLead(actor, "see the field team's day");
    if (!isDay(day)) throw badRequest('Give the day as a date', 'day');
    const team = repos.field.people();
    const visits = dayVisits(day, team);
    return {
      day, today: today(),
      people: team.filter((p) => activeOn(p, day)).map((p) => {
        const { stops, ...load } = dayLoad(p, visits.filter((v) => v.assigneeId === p.id));
        return {
          id: p.id, name: p.name, skill: p.skill, zoneLabel: ZONES[p.homeZone].label, hoursPerDay: p.hoursPerDay, startsOn: p.startsOn, endsOn: p.endsOn,
          load, stops: stops.map((s) => ({ ...s, why: why(s) })),
        };
      }),
      waiting: visits.filter((v) => !v.assigneeId && !v.finishedAt).sort(placingOrder)
        .map((v) => ({ visit: { ...v, why: v.why ?? why(v) }, proposal: draft(day, team, visits, v) })),
    };
  }

  function mustGet(id) {
    const v = repos.visits.get(id);
    if (!v) throw notFound('That visit does not exist');
    return toVisit(v);
  }

  function log(v, actor, entry) {
    repos.activity.insert({ ...(v.requestId ? { requestId: v.requestId } : { propertyId: v.property.id }), actorId: actor?.id ?? null, createdAt: clock.now().toISOString(), ...entry });
  }

  /** Gives a visit to someone, or to nobody, on a day. Runs inside the caller's transaction. */
  function place(v, toId, day, reason, actor) {
    const name = toId && repos.field.people().find((p) => p.id === toId).name;
    repos.visits.update(v.id, { assigneeId: toId, day, ...(toId !== v.assigneeId && { assignedAt: toId ? clock.now().toISOString() : null }) });
    log(v, actor, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: name || null,
      reason: `${v.label}${day !== v.day ? `, moved to ${shownDay(`${day}T12:00:00Z`, v.country)}` : ''}. ${reason}` });
  }

  /** Applies the draft the team lead saw, if it still stands. */
  function confirm(visitId, expect, actor) {
    mustLead(actor, 'confirm a plan');
    const { day } = mustGet(visitId);
    const team = repos.field.people();
    const visits = dayVisits(day, team);
    const visit = visits.find((v) => v.id === visitId);
    if (visit.assigneeId) throw conflict(`${visit.assignee.name} already does this visit`);
    const p = propose({ day, people: team, visits, visit });
    if (!p.to) throw conflict(p.reason);
    if (signature(p) !== expect) throw conflict('The day changed while you looked. Check the new draft and confirm again');
    tx(db, () => {
      place(visit, p.to.id, day, p.reason, actor);
      for (const m of p.moves) place(visits.find((v) => v.id === m.visitId), m.toId, m.day, m.reason, actor);
    });
    return { to: p.to, moves: p.moves };
  }

  /** The team lead changes a draft by hand, or a visit's deadline. */
  function update(visitId, patch, actor) {
    mustLead(actor, 'change who does a visit or when it is due');
    const v = mustGet(visitId);
    tx(db, () => {
      if ('assigneeId' in patch && patch.assigneeId !== v.assigneeId) {
        const f = patch.assigneeId && repos.field.people().find((p) => p.id === patch.assigneeId);
        if (patch.assigneeId && !f) throw badRequest('That person is not in the field team', 'assigneeId');
        if (f && f.skill !== v.skill) throw badRequest(`${f.name} doesn't do ${SKILL[v.skill]}`, 'assigneeId');
        if (f && !activeOn(f, v.day)) throw badRequest(`${f.name} isn't working that day`, 'assigneeId');
        if (f && travel(f.homeZone, v.zone) === null) throw badRequest(`${f.name} doesn't work in that city`, 'assigneeId');
        place(v, patch.assigneeId, v.day, 'Chosen by the team lead', actor);
      }
      if ('dueAt' in patch) {
        if (patch.dueAt !== null && (typeof patch.dueAt !== 'string' || Number.isNaN(Date.parse(patch.dueAt)))) throw badRequest('Give the deadline as a date and time', 'dueAt');
        const dueAt = patch.dueAt && new Date(patch.dueAt).toISOString();
        repos.visits.update(v.id, { dueAt });
        log(v, actor, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: v.assignee?.name ?? null,
          reason: `${v.label}: ${dueAt ? `due ${shownDay(dueAt, v.country)}, set by the team lead` : 'due when the request must be finished'}` });
      }
    });
    return toVisit(repos.visits.get(visitId));
  }

  /** Someone from the office sends the field team to a request. It waits on the board until the team lead places it. */
  function add(requestId, { day = today(), minutes }, actor) {
    const r = repos.requests.get(requestId);
    if (r.status === 'closed') throw conflict('This request is finished');
    if (!r.propertyId) throw badRequest('Match the request to a property first');
    const p = repos.properties.get(r.propertyId);
    if (!p.zone) throw badRequest(`Nobody from the field team works in ${p.city}. Send a vendor instead`);
    if (!isDay(day) || day < today()) throw badRequest('Choose today or a day ahead', 'day');
    const length = minutes ?? (r.level === 'emergency' ? 90 : 60);
    if (!Number.isInteger(length) || length < 15 || length > 480) throw badRequest('A visit takes between 15 minutes and 8 hours', 'minutes');
    const id = repos.visits.insert({
      propertyId: p.id, requestId, title: shortSummary(r.summary, 50), skill: 'maintenance', day, minutes: length, createdAt: clock.now().toISOString(),
    });
    const v = toVisit(repos.visits.get(id));
    log(v, actor, { type: 'visit_planned', toValue: shownDay(`${day}T12:00:00Z`, v.country), reason: v.label });
    return v;
  }

  /** Marked from the office, when the field person calls in. */
  function mark(visitId, what, actor) {
    const v = mustGet(visitId);
    if (v.requestId) access.mustChange(actor, repos.requests.get(v.requestId));
    if (!v.assignee) throw conflict('Nobody has been sent yet');
    const at = clock.now().toISOString();
    if (what === 'arrived' && !v.arrivedAt) {
      repos.visits.update(v.id, { arrivedAt: at });
      log(v, actor, { type: 'visit_arrived', toValue: v.assignee.name, reason: v.label });
    }
    if (what === 'finished' && !v.finishedAt) {
      repos.visits.update(v.id, { finishedAt: at, arrivedAt: v.arrivedAt ?? at });
      log(v, actor, { type: 'visit_finished', toValue: v.assignee.name, reason: v.label });
    }
    return toVisit(repos.visits.get(visitId));
  }

  /** For the request page: its visits, and whether the field team works there. */
  const forRequest = (r) => ({
    visits: repos.visits.ofRequest(r.id).map(toVisit),
    fieldTeam: Boolean(r.propertyId && repos.properties.get(r.propertyId).zone),
  });

  return { board, confirm, update, add, mark, forRequest, today };
}
