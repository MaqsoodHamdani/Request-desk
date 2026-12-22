// The field team's day: who does which visit, and a draft for each visit waiting for someone.
// A visit that fits someone's day without moving other work is placed at once. Anything that would move other work
// waits as a draft: only the team lead's confirm moves anyone, and it is logged with the reasons.
import { tx } from '../db/connection.js';
import { activeOn, dayLoad, holdFor, lastHoldDay, nextDay, placingOrder, propose, shownDay, travel, windowClash, windowOf, windowProblem, zoneDay } from '../domain/plan.js';
import { dangerToLife } from '../domain/queue.js';
import { dueAt as startDueAt, finishDueAt, localDate } from '../domain/targets.js';
import { ZONES } from '../domain/weights.js';
import { shortSummary } from '../domain/text.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { isDay } from './modes.js';

const SKILL = { cleaning: 'cleaning', maintenance: 'maintenance' };

/** Why a visit sits where it does on the board. */
function why(v) {
  if (v.level === 'emergency') return dangerToLife(v) ? 'Danger to life: goes before everything else' : 'Emergency: goes before planned work';
  if (v.fixed) return `Fixed, ${windowOf(v)}: never moved by the planner`;
  const key = v.importance === 'key' ? 'key property' : null;
  if (v.dueAt) return [`Due ${shownDay(v.dueAt, v.country)}`, key].filter(Boolean).join(', '); // the priority shows beside it
  return `Flexible${key ? `, ${key}` : ''}: can move to another day`;
}

/** What the planner compares: a draft still stands if the same visits go to the same people on the same days. */
const signature = (p) => JSON.stringify([p.to?.id ?? null, p.day, p.moves.map((m) => [m.visitId, m.toId, m.day])]);
// How far ahead a visit may wait: for its zone to fill, or for a day with room. Its deadline usually comes first.
const WAIT_DAYS = 7;

export function makeField({ db, repos, clock, access, decisions }) {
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
      requestId: v.requestId, level: v.requestId ? v.level : null, safetyHazard: v.safetyHazard,
      assigneeId: v.assigneeId, assignee: v.assigneeId ? { id: v.assigneeId, name: v.assigneeName } : null,
      dueAt: v.dueAt ?? (v.requestId ? finishDueAt(v.level, v.receivedAt, v.mode) : null), dueSet: Boolean(v.dueAt),
      startDueAt: v.requestStatus === 'new' ? startDueAt(v.level, v.receivedAt, v.country, v.mode) : null,
      assignedAt: v.assignedAt, arrivedAt: v.arrivedAt, finishedAt: v.finishedAt, locked: Boolean(v.arrivedAt || v.finishedAt),
      // The vendor goes only if the cost isn't turned down. Until it is approved, they are still waiting.
      vendor: v.contractorId && !['declined', 'withdrawn'].includes(v.costStatus) ? { id: v.contractorId, name: v.vendorName, waiting: v.costStatus === 'waiting' } : null,
    };
  }

  /**
   * The day's visits for the field team: not those handed to a vendor. One given to someone not working that day waits
   * for someone again. Today also has those from earlier days that nobody was given, so none is forgotten overnight.
   * ponytail: one given to someone and never marked done stays on its own day. Its request is still open, with its alerts.
   */
  function dayVisits(day, team) {
    const on = new Set(team.filter((p) => activeOn(p, day)).map((p) => p.id));
    const left = day === today() ? repos.visits.leftBefore(day).map(toVisit)
      .map((v) => ({ ...v, why: `Planned for ${shownDay(`${v.day}T12:00:00Z`, 'PT')}, but nobody was given it. ${why(v)}` })) : [];
    return [...repos.visits.onDay(day).map(toVisit), ...left].filter((v) => !v.vendor).map((v) => (!v.assigneeId || on.has(v.assigneeId) ? v
      : { ...v, assigneeId: null, assignee: null, why: `${v.assignee.name} isn't working that day` }));
  }

  /**
   * Where a visit waiting for someone should go: a later day when its zone fills, else today, moving others if it must.
   * `hold` says a small Low job is better left waiting for more work there. The rest is what happens if it is sent anyway.
   */
  function plan(day, team, visits, visit) {
    const ahead = Array.from({ length: WAIT_DAYS }).reduce((days) => [...days, nextDay(days.at(-1) ?? day)], []).map((d) => ({ day: d, visits: dayVisits(d, team) }));
    const wait = zoneDay({ day, people: team, visits, visit, ahead });
    if (wait) return { ...wait, moves: [], fails: [], hold: null };
    const last = lastHoldDay(visit);
    const hold = last && holdFor({ day, people: team, visits, visit, lastVisits: dayVisits(last, team) });
    return { ...propose({ day, people: team, visits, visit, ahead }), day, hold };
  }

  function draft(day, team, visits, visit) {
    const p = plan(day, team, visits, visit);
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
        const theirs = visits.filter((v) => v.assigneeId === p.id);
        const { stops, ...load } = dayLoad(p, theirs);
        load.clash = windowClash(p, theirs)?.map((v) => `${v.label} (${windowOf(v)})`) ?? null;
        return {
          id: p.id, name: p.name, skill: p.skill, zoneLabel: ZONES[p.homeZone].label, hoursPerDay: p.hoursPerDay, startsOn: p.startsOn, endsOn: p.endsOn,
          load, stops: stops.map((s) => ({ ...s, why: why(s) })),
        };
      }),
      // A past day can't be planned any more: what nobody was given waits on today's page.
      waiting: day < today() ? [] : visits.filter((v) => !v.assigneeId && !v.finishedAt).sort(placingOrder)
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

  /** A request nobody has goes to whoever acts on it, as when they ask for a decision. */
  function take(r, actor) {
    if (r.assigneeId) return;
    repos.requests.update(r.id, { assigneeId: actor.id });
    repos.activity.insert({ requestId: r.id, actorId: actor.id, type: 'assigned', toValue: actor.name, createdAt: clock.now().toISOString() });
  }

  /** Someone is sent, so the request is no longer New. */
  function start(v, actor) {
    const r = v.requestId && repos.requests.get(v.requestId);
    if (r?.status !== 'new') return;
    take(r, actor);
    const at = clock.now().toISOString();
    repos.requests.update(r.id, { status: 'in_progress', respondedAt: r.respondedAt ?? at });
    repos.activity.insert({ requestId: r.id, actorId: actor.id, type: 'status_changed', fromValue: 'new', toValue: 'in_progress', createdAt: at });
  }

  /** Gives a visit to someone, or to nobody, on a day. Runs inside the caller's transaction. */
  function place(v, toId, day, reason, actor) {
    const name = toId && repos.field.people().find((p) => p.id === toId).name;
    repos.visits.update(v.id, { assigneeId: toId, day, ...(toId && { contractorId: null, decisionId: null }), ...(toId !== v.assigneeId && { assignedAt: toId ? clock.now().toISOString() : null }) });
    if (toId) start(v, actor);
    log(v, actor, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: name || null,
      reason: `${v.label}${day !== v.day ? `, moved to ${shownDay(`${day}T12:00:00Z`, v.country)}` : ''}. ${reason}` });
  }

  /**
   * Places what needs nobody's judgement: a waiting visit that fits someone's day without moving other work, and isn't
   * held for more work in its area. One at a time in placing order, since each one placed changes the room left.
   * A visit whose request has nobody to answer for it is left to the team lead, as is everything else.
   */
  function settle(day, actor) {
    for (let placed = true; placed;) {
      placed = false;
      const team = repos.field.people();
      const visits = dayVisits(day, team);
      for (const v of visits.filter((x) => !x.assigneeId && !x.finishedAt).sort(placingOrder)) {
        const owner = v.requestId ? repos.requests.get(v.requestId).assigneeId : actor.id;
        if (!owner) continue;
        const p = plan(day, team, visits, v);
        if (!p.to || p.moves.length || p.hold) continue;
        tx(db, () => place(v, p.to.id, p.day, `Planned automatically: nothing else had to move. ${p.reason}`, repos.staff.get(owner)));
        placed = true;
        break;
      }
    }
  }

  /** Applies the draft the team lead saw, if it still stands. */
  function confirm(visitId, expect, actor) {
    mustLead(actor, 'confirm a plan');
    const found = mustGet(visitId);
    const day = found.day < today() ? today() : found.day;
    const team = repos.field.people();
    const visits = dayVisits(day, team);
    const visit = visits.find((v) => v.id === visitId);
    if (!visit) throw conflict(found.vendor ? `${found.vendor.name} does this visit` : 'This visit is no longer needed: its request is done');
    if (visit.assigneeId) throw conflict(`${visit.assignee.name} already does this visit`);
    const p = plan(day, team, visits, visit);
    if (!p.to) throw conflict(p.reason);
    if (signature(p) !== expect) throw conflict('The day changed while you looked. Check the new draft and confirm again');
    tx(db, () => {
      place(visit, p.to.id, p.day, `${p.hold ? 'Sent now instead of waiting for more work there. ' : ''}${p.reason}`, actor);
      for (const m of p.moves) place(visits.find((v) => v.id === m.visitId), m.toId, m.day, m.reason, actor);
    });
    settle(day, actor); // what waited may fit now
    return { to: p.to, day: p.day, moves: p.moves };
  }

  /**
   * The team lead changes a draft by hand, moves a visit, or sets its deadline. A fixed visit never moves by itself:
   * giving it to someone else or another day is the team lead's decision, and the reason goes in the log.
   */
  function update(visitId, patch, actor) {
    mustLead(actor, 'change who does a visit or when it is due');
    const v = mustGet(visitId);
    if (v.vendor) throw conflict(`${v.vendor.name} does this visit`);
    tx(db, () => {
      const toId = 'assigneeId' in patch ? patch.assigneeId : v.assigneeId;
      // Given to someone by hand after its day has passed: they go today.
      const day = patch.day ?? (patch.assigneeId && v.day < today() ? today() : v.day);
      if (toId !== v.assigneeId || day !== v.day) {
        if (day !== v.day && (!isDay(day) || day < today())) throw badRequest('Choose today or a day ahead', 'day');
        const f = toId && repos.field.people().find((p) => p.id === toId);
        if (toId && !f) throw badRequest('That person is not in the field team', 'assigneeId');
        if (f && f.skill !== v.skill) throw badRequest(`${f.name} doesn't do ${SKILL[v.skill]}`, 'assigneeId');
        if (f && !activeOn(f, day)) throw badRequest(`${f.name} isn't working that day`, 'assigneeId');
        if (f && travel(f.homeZone, v.zone) === null) throw badRequest(`${f.name} doesn't work in that city`, 'assigneeId');
        const problem = f && windowProblem(f, dayVisits(day, repos.field.people()).filter((x) => x.assigneeId === toId && x.id !== v.id), v);
        if (problem) throw badRequest(`${f.name} ${problem}`, 'assigneeId');
        // Placing a fixed visit nobody has yet is not moving it.
        const moving = v.fixed && (v.assigneeId || (patch.day && patch.day !== v.day));
        if (moving && !patch.reason) throw badRequest('A fixed visit moves only for a reason. Say why', 'reason');
        place(v, toId, day, moving ? `Fixed visit moved by the team lead: ${patch.reason}` : 'Chosen by the team lead', actor);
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

  /** Someone from the office sends the field team to a request. It is placed at once if that moves no other work; otherwise it waits for the team lead. */
  function add(requestId, { day = today(), minutes }, actor) {
    const r = repos.requests.get(requestId);
    if (r.status === 'closed') throw conflict('This request is finished');
    if (!r.propertyId) throw badRequest('Match the request to a property first');
    const p = repos.properties.get(r.propertyId);
    if (!p.zone) throw badRequest(`Nobody from the field team works in ${p.city}. Send a vendor instead`);
    if (!isDay(day) || day < today()) throw badRequest('Choose today or a day ahead', 'day');
    const length = minutes ?? (r.level === 'emergency' ? 90 : 60);
    if (!Number.isInteger(length) || length < 15 || length > 480) throw badRequest('A visit takes between 15 minutes and 8 hours', 'minutes');
    take(r, actor);
    const id = repos.visits.insert({
      propertyId: p.id, requestId, title: shortSummary(r.summary, 50), skill: 'maintenance', day, minutes: length, createdAt: clock.now().toISOString(),
    });
    const v = toVisit(repos.visits.get(id));
    log(v, actor, { type: 'visit_planned', toValue: shownDay(`${day}T12:00:00Z`, v.country), reason: v.label });
    settle(day, actor);
    return toVisit(repos.visits.get(id));
  }

  /**
   * The field team has no room: an outside vendor does the visit instead. That is spending, so it goes through
   * the decision flow like any other: a rule may approve it, otherwise the team lead decides.
   */
  async function toVendor(visitId, { vendorId, costCents }, actor) {
    const v = mustGet(visitId);
    if (!v.requestId) throw badRequest('Only a request\'s visit can go to a vendor: scheduled work has no request to decide the cost on');
    access.mustChange(actor, repos.requests.get(v.requestId));
    if (v.finishedAt) throw conflict('This visit is done');
    if (v.vendor) throw conflict(`${v.vendor.name} already does this visit`);
    const c = repos.contractors.get(vendorId);
    if (!c) throw badRequest('That vendor does not exist', 'vendorId');
    // Asked first: it checks the request and the amount, and changes nothing if either is wrong.
    const decision = await decisions.ask(v.requestId, {
      type: 'spending', costCents, question: `Send ${c.name} to ${v.label}: the field team has no room on ${shownDay(`${v.day}T12:00:00Z`, v.country)}`,
    }, actor);
    tx(db, () => {
      repos.visits.update(v.id, { contractorId: c.id, decisionId: decision.id, assigneeId: null });
      if (decision.status === 'approved') decisions.setVendor(v.requestId, c.id, actor);
      log(v, actor, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: c.name, reason: `${v.label}. ${decision.status === 'approved' ? 'Handed to a vendor' : 'A vendor goes once the cost is approved'}: the field team has no room` });
    });
    return { visit: toVisit(repos.visits.get(v.id)), decision };
  }

  /** Marked from the office, when the field person calls in. */
  function mark(visitId, what, actor) {
    const v = mustGet(visitId);
    if (v.requestId) access.mustChange(actor, repos.requests.get(v.requestId));
    if (!v.assignee) throw conflict('Nobody has been sent yet');
    start(v, actor);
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

  /** The request turned out to be about another property: a visit not begun goes there, and is planned again. Runs inside the caller's transaction. */
  function follow(requestId, propertyId, actor) {
    for (const v of repos.visits.ofRequest(requestId).map(toVisit).filter((x) => !x.locked && x.property.id !== propertyId)) {
      repos.visits.update(v.id, { propertyId, assigneeId: null, assignedAt: null });
      const now = toVisit(repos.visits.get(v.id));
      log(now, actor, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: now.vendor?.name ?? null, reason: `${now.label}. The request moved here from ${v.property.ref}${now.vendor ? '' : ', so the visit waits for someone again'}` });
    }
  }

  /** For the request page: its visits, and whether the field team works there. */
  const forRequest = (r) => ({
    visits: repos.visits.ofRequest(r.id).map(toVisit),
    fieldTeam: Boolean(r.propertyId && repos.properties.get(r.propertyId).zone),
  });

  return { board, confirm, update, add, mark, toVendor, follow, forRequest, today };
}
