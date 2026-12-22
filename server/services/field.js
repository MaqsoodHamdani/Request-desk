// The field team's day: who does which visit, and the scheduler's choices for each visit waiting for someone.
// The scheduler lists everyone who could go, best first, with what would move for each and why. Whoever owns the
// request confirms one; nothing is placed or moved before that, and the log keeps the scheduler's reasons.
import { tx } from '../db/connection.js';
import { activeOn, dayLoad, estimate, holdFor, lastHoldDay, minutes, nextDay, placingOrder, propose, shownDay, travel, windowClash, windowOf, windowProblem, zoneDay } from '../domain/plan.js';
import { dangerToLife } from '../domain/queue.js';
import { dueAt as startDueAt, finishDueAt, localDate, wallTime } from '../domain/targets.js';
import { CHANGE_FIXED_HOURS, CHANGE_FLEXIBLE_BY, ESTIMATE_OVER, ZONES } from '../domain/weights.js';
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

/** Until when someone may change who does a visit, or its day: null once someone is on site, or before anyone has it. */
function changeBy(v) {
  if (!v.assigneeId || v.arrivedAt || v.finishedAt) return null;
  if (v.fixed) return new Date(Date.parse(wallTime(v.day, v.windowFrom, v.country)) - CHANGE_FIXED_HOURS * 3600_000).toISOString();
  const eve = new Date(Date.parse(`${v.day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return wallTime(eve, CHANGE_FLEXIBLE_BY, v.country);
}

/** What the planner compares: a draft still stands if the same visits go to the same people on the same days. */
const when = (iso, country) => `${shownDay(iso, country)}, ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: country === 'ES' ? 'Europe/Madrid' : 'Europe/Lisbon' })}`;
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
      back: v.backAt ? { at: v.backAt, reason: v.backReason } : null,
      took: v.arrivedAt && v.finishedAt ? Math.round((Date.parse(v.finishedAt) - Date.parse(v.arrivedAt)) / 60_000) : null,
      changeBy: changeBy(v), changeOpen: Boolean(changeBy(v) && Date.parse(changeBy(v)) > clock.now().getTime()),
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
   * Everyone who could do a visit waiting for someone, best first: the first is the scheduler's recommendation.
   * A later day comes first when someone already works in its zone then; otherwise today, moving others if it must.
   * Each choice says how busy that person is, what it adds and what would move. `hold` says a small Low job is better
   * left waiting for more work there; the choices are what happens if it is sent anyway.
   */
  function choose(day, team, visits, visit) {
    const ahead = Array.from({ length: WAIT_DAYS }).reduce((days) => [...days, nextDay(days.at(-1) ?? day)], []).map((d) => ({ day: d, visits: dayVisits(d, team) }));
    const wait = zoneDay({ day, people: team, visits, visit, ahead });
    const last = !wait && lastHoldDay(visit);
    const hold = (last && holdFor({ day, people: team, visits, visit, lastVisits: dayVisits(last, team) })) || null;
    const now = propose({ day, people: team, visits, visit, ahead });
    const later = wait && ahead.find((a) => a.day === wait.day).visits;
    const choices = [
      ...(wait ? [{ to: wait.to, day: wait.day, moves: [], reason: wait.reason, on: later }] : []),
      // A later day with nothing to move beats every option today, whatever their reasons say about each other.
      ...now.options.map((o) => ({ ...o, reason: wait ? o.reason.replace('. Nobody needs fewer moves', '') : o.reason, day, on: visits })),
    ].map(({ on, free, drive, ...c }) => {
      const p = team.find((x) => x.id === c.to.id);
      const theirs = on.filter((v) => v.assigneeId === p.id);
      const before = dayLoad(p, theirs);
      const added = drive ?? dayLoad(p, [...theirs, visit]).travel - before.travel;
      return { ...c, expect: signature(c), visits: theirs.length, free: before.capacity - before.total,
        freeAfter: free ?? before.capacity - dayLoad(p, [...theirs, visit]).total, drive: added,
        zones: [...new Set(theirs.map((v) => ZONES[v.zone]?.label).filter(Boolean))], home: ZONES[p.homeZone].label };
    });
    const best = choices[0];
    return { to: best?.to ?? null, day: best?.day ?? day, moves: best?.moves ?? [], reason: best?.reason ?? now.reason,
      expect: best?.expect ?? null, hold, fails: now.fails, choices };
  }

  /** Who decides where a visit goes: whoever may change its request, the team lead, or for scheduled work the property's people. */
  function mustPlan(actor, visit) {
    if (actor.role === 'lead') return;
    if (visit.requestId) { access.mustChange(actor, repos.requests.get(visit.requestId)); return; }
    const p = repos.properties.get(visit.property.id);
    if (![p.mainStaffId, p.backupStaffId].includes(actor.id)) throw forbidden(`Only ${p.ref}'s main person, its backup or the team lead plans this visit`);
  }

  /** The scheduler's choices for one visit, for its request page. */
  function choicesFor(visitId, actor) {
    const found = mustGet(visitId);
    mustPlan(actor, found);
    const day = found.day < today() ? today() : found.day;
    const team = repos.field.people();
    const visits = dayVisits(day, team);
    const visit = visits.find((v) => v.id === visitId);
    if (!visit || visit.assigneeId) throw conflict(visit?.assignee ? `${visit.assignee.name} already does this visit` : 'This visit is no longer waiting for someone');
    return { visit: { ...visit, why: visit.why ?? why(visit) }, ...choose(day, team, visits, visit), planDay: day };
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
        .map((v) => ({ visit: { ...v, why: v.why ?? why(v) }, proposal: choose(day, team, visits, v) })),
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
    if (actor.role !== 'field') take(r, actor); // the field team never owns a request
    const at = clock.now().toISOString();
    repos.requests.update(r.id, { status: 'in_progress', respondedAt: r.respondedAt ?? at });
    repos.activity.insert({ requestId: r.id, actorId: actor.id, type: 'status_changed', fromValue: 'new', toValue: 'in_progress', createdAt: at });
  }

  /** Gives a visit to someone, or to nobody, on a day. Runs inside the caller's transaction. `by` is who the log names. */
  function place(v, toId, day, reason, actor, by = actor) {
    const name = toId && repos.field.people().find((p) => p.id === toId).name;
    repos.visits.update(v.id, { assigneeId: toId, day, ...(toId && { contractorId: null, decisionId: null, backAt: null, backReason: null }), ...(toId !== v.assigneeId && { assignedAt: toId ? clock.now().toISOString() : null }) });
    if (toId) start(v, actor);
    log(v, by, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: name || null,
      reason: `${v.label}${day !== v.day ? `, moved to ${shownDay(`${day}T12:00:00Z`, v.country)}` : ''}. ${reason}` });
  }

  /**
   * Places a visit with the person chosen from the scheduler's list, and makes the moves that choice needs. It still
   * stands only if nothing changed since the list was shown. The log speaks for the scheduler and names who confirmed.
   */
  function confirm(visitId, choice, actor) {
    const found = mustGet(visitId);
    mustPlan(actor, found);
    const day = found.day < today() ? today() : found.day;
    const team = repos.field.people();
    const visits = dayVisits(day, team);
    const visit = visits.find((v) => v.id === visitId);
    if (!visit) throw conflict(found.vendor ? `${found.vendor.name} does this visit` : 'This visit is no longer needed: its request is done');
    if (visit.assigneeId) throw conflict(`${visit.assignee.name} already does this visit`);
    return tx(db, () => apply(day, team, visits, visit, choice, actor));
  }

  /** Places the visit with the chosen person, and makes the moves that needs. Runs inside the caller's transaction. */
  function apply(day, team, visits, visit, { toId, day: onDay, expect }, actor) {
    const p = choose(day, team, visits, visit);
    const c = p.choices.find((x) => x.to.id === toId && (!onDay || x.day === onDay));
    const fail = p.fails.find((f) => f.id === toId);
    if (!c) throw conflict(fail ? `${fail.name} can't take it now: ${fail.why}` : 'That person can no longer take it. Check the new list');
    if (c.expect !== expect) throw conflict('The day changed while you looked. Check the new list and confirm again');
    const by = `Confirmed by ${actor.name}`;
    place(visit, c.to.id, c.day, `Planned by the scheduler${p.hold ? ', sent now instead of waiting for more work there' : ''}: ${c.reason}. ${by}`, actor);
    for (const m of c.moves) place(visits.find((v) => v.id === m.visitId), m.toId, m.day, `Rescheduled by the scheduler to make room for ${visit.label}: ${m.reason}. ${by}`, actor, null);
    return { to: c.to, day: c.day, moves: c.moves };
  }

  /**
   * Changing the plan by hand: who does a visit, or its day. Whoever plans the visit may, with a reason, until its
   * cut-off: people were told when someone comes. The new person must do that work, be working that day, have room
   * and fit any window, which stays as agreed. Placing a visit nobody has yet needs no reason and has no cut-off.
   * Setting a visit's own deadline stays with the team lead.
   */
  function update(visitId, patch, actor) {
    const v = mustGet(visitId);
    if ('dueAt' in patch) mustLead(actor, 'set when a visit is due');
    if ('assigneeId' in patch || 'day' in patch) mustPlan(actor, v);
    if (v.vendor) throw conflict(`${v.vendor.name} does this visit`);
    tx(db, () => {
      const toId = 'assigneeId' in patch ? patch.assigneeId : v.assigneeId;
      // Given to someone by hand after its day has passed: they go today.
      const day = patch.day ?? (patch.assigneeId && v.day < today() ? today() : v.day);
      if (toId !== v.assigneeId || day !== v.day) {
        if (v.locked) throw conflict(`${v.assignee?.name ?? 'Someone'} is on site already: the plan for this visit can't change`);
        if (day !== v.day && (!isDay(day) || day < today())) throw badRequest('Choose today or a day ahead', 'day');
        const f = toId && repos.field.people().find((p) => p.id === toId);
        if (toId && !f) throw badRequest('That person is not in the field team', 'assigneeId');
        if (f && f.skill !== v.skill) throw badRequest(`${f.name} doesn't do ${SKILL[v.skill]}`, 'assigneeId');
        if (f && !activeOn(f, day)) throw badRequest(`${f.name} isn't working that day`, 'assigneeId');
        if (f && travel(f.homeZone, v.zone) === null) throw badRequest(`${f.name} doesn't work in that city`, 'assigneeId');
        const theirs = f ? dayVisits(day, repos.field.people()).filter((x) => x.assigneeId === toId && x.id !== v.id) : [];
        const problem = f && windowProblem(f, theirs, v);
        if (problem) throw badRequest(`${f.name} ${problem}`, 'assigneeId');
        const load = f && dayLoad(f, [...theirs, v]);
        if (load?.over) throw badRequest(`${f.name} has no room that day: ${minutes(load.total - v.minutes)} of ${minutes(load.capacity)} already planned, and this takes ${minutes(v.minutes)} more`, 'assigneeId');
        const changing = Boolean(v.assigneeId);
        if (changing && Date.parse(v.changeBy) <= clock.now().getTime()) {
          throw conflict(`Too late to change: ${v.fixed ? `a fixed visit can change until ${CHANGE_FIXED_HOURS} hours before its window opens` : `a visit can change until ${CHANGE_FLEXIBLE_BY} the evening before its day`}, and that was ${when(v.changeBy, v.country)}`);
        }
        // Placing a fixed visit nobody has yet is not changing it.
        if ((changing || (v.fixed && patch.day && patch.day !== v.day)) && !patch.reason) throw badRequest('Say why the plan changes', 'reason');
        place(v, toId, day, changing || v.fixed ? `Plan changed by ${actor.name}: ${patch.reason}` : `Chosen by ${actor.name}`, actor);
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

  /** Whether the field team can go to this request at all, and for how long. */
  function fieldable(r, day, minutes) {
    if (r.status === 'closed') throw conflict('This request is finished');
    if (!r.propertyId) throw badRequest('Match the request to a property first');
    const p = repos.properties.get(r.propertyId);
    if (!p.zone) throw badRequest(`Nobody from the field team works in ${p.city}. Send a vendor instead`);
    if (!isDay(day) || day < today()) throw badRequest('Choose today or a day ahead', 'day');
    const length = minutes ?? guess(r).minutes;
    if (!Number.isInteger(length) || length < 15 || length > 480) throw badRequest('A visit takes between 15 minutes and 8 hours', 'minutes');
    return { p, length };
  }

  /**
   * Asking the scheduler before anyone is sent: the same list as for a visit waiting for someone, for a visit not made
   * yet. It is the newest visit, as it will be once made, so the list still stands when someone is chosen from it.
   */
  function preview(requestId, { minutes } = {}) {
    const r = repos.requests.get(requestId);
    const day = today();
    const { p, length } = fieldable(r, day, minutes);
    const visit = toVisit({ id: Number.MAX_SAFE_INTEGER, title: shortSummary(r.summary, 50), propertyRef: p.ref, propertyAddress: p.address, propertyId: p.id,
      day, skill: 'maintenance', fixed: 0, minutes: length, zone: p.zone, country: p.country, importance: p.importance,
      requestId: r.id, level: r.level, safetyHazard: r.safetyHazard, receivedAt: r.receivedAt, mode: r.mode, requestStatus: r.status });
    const team = repos.field.people();
    const visits = [...dayVisits(day, team), visit];
    return { visit: { ...visit, id: null, why: why(visit) }, ...choose(day, team, visits, visit), planDay: day, estimate: guess(r), minutes: length };
  }

  /**
   * Someone from the office sends the field team to a request. With a choice from the scheduler's list, the visit is
   * made and placed in one go; without one it waits on the list (held, or for a vendor).
   */
  function add(requestId, { day = today(), minutes, choice = null }, actor) {
    const r = repos.requests.get(requestId);
    const { p, length } = fieldable(r, day, minutes);
    return tx(db, () => {
      take(r, actor);
      repos.visits.clearBack(requestId); // someone goes again: what the field team sent back is dealt with
      const id = repos.visits.insert({
        propertyId: p.id, requestId, title: shortSummary(r.summary, 50), skill: 'maintenance', day, minutes: length, createdAt: clock.now().toISOString(),
      });
      const v = toVisit(repos.visits.get(id));
      log(v, actor, { type: 'visit_planned', toValue: shownDay(`${day}T12:00:00Z`, v.country), reason: v.label });
      if (choice) {
        const team = repos.field.people();
        const visits = dayVisits(day, team);
        apply(day, team, visits, visits.find((x) => x.id === id), choice, actor);
      }
      return toVisit(repos.visits.get(id));
    });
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
  /** The office, or the person doing it, marks being on site and done. The field team only their own visits. */
  function mustMark(v, actor) {
    if (actor.role === 'field') { if (v.assigneeId !== actor.id) throw notFound('That visit does not exist'); return; }
    if (v.requestId) access.mustChange(actor, repos.requests.get(v.requestId));
  }

  function mark(visitId, what, actor, note = null) {
    const v = mustGet(visitId);
    mustMark(v, actor);
    if (!v.assignee) throw conflict('Nobody has been sent yet');
    start(v, actor);
    const at = clock.now().toISOString();
    if (what === 'arrived' && !v.arrivedAt) {
      repos.visits.update(v.id, { arrivedAt: at });
      log(v, actor, { type: 'visit_arrived', toValue: v.assignee.name, reason: v.label });
    }
    if (what === 'finished' && !v.finishedAt) {
      repos.visits.update(v.id, { finishedAt: at, arrivedAt: v.arrivedAt ?? at });
      log(v, actor, { type: 'visit_finished', toValue: v.assignee.name, reason: `${v.label}${note ? `. ${note}` : ''}` });
    }
    return toVisit(repos.visits.get(visitId));
  }

  /**
   * The field person sends a visit back to the office: they can't make it, so it waits for someone again, or they were
   * there and it needs another visit. Either way the request's owner gets an alert until someone is sent.
   */
  function sendBack(visitId, { reason, again }, actor) {
    if (actor.role !== 'field') throw forbidden('Only the person doing the visit sends it back');
    const v = mustGet(visitId);
    mustMark(v, actor);
    if (!v.requestId) throw badRequest('This is planned work with no request: call the office');
    if (v.finishedAt) throw conflict('This visit is done already');
    if (!again && v.arrivedAt) throw conflict('You are on site already: mark it done, or say it needs another visit');
    const at = clock.now().toISOString();
    tx(db, () => {
      if (again) {
        repos.visits.update(v.id, { finishedAt: at, arrivedAt: v.arrivedAt ?? at, backAt: at, backReason: `Needs another visit: ${reason}` });
        log(v, actor, { type: 'visit_finished', toValue: v.assignee.name, reason: `${v.label}. Needs another visit: ${reason}` });
      } else {
        place(v, null, v.day, `Sent back by ${actor.name}: ${reason}`, actor);
        repos.visits.update(v.id, { backAt: at, backReason: `Can't make it: ${reason}` });
      }
    });
    return toVisit(repos.visits.get(visitId));
  }

  /**
   * A field person's own page: their visits from today for a week, each day in the order they drive it, with what
   * they need at the door. What the office changed for them in the last day is listed at the top.
   */
  function mine(actor) {
    if (actor.role !== 'field') throw forbidden('This page is for the field team');
    const me = repos.field.people().find((p) => p.id === actor.id);
    const from = today();
    const days = Array.from({ length: WAIT_DAYS }).reduce((d) => [...d, nextDay(d.at(-1))], [from]);
    const all = repos.visits.ofPerson(me.id, from, days.at(-1)).map(toVisit);
    const detail = (v) => {
      const r = v.requestId && repos.requests.get(v.requestId);
      const p = repos.properties.get(v.property.id);
      return {
        ...v, notNeeded: Boolean(r && r.status === 'closed' && !v.arrivedAt),
        problem: r ? { summary: r.summary, message: r.rawText, tenant: r.tenantName ? { name: r.tenantName, phone: r.tenantPhone } : null } : null,
        place: { access: p.accessInfo, shutoff: p.shutoffInfo, heating: p.heatingInfo, notes: repos.notes.forProperty(p.id).filter((n) => !n.invoicing).slice(0, 3).map((n) => n.body) },
      };
    };
    const since = new Date(clock.now().getTime() - 86_400_000).toISOString();
    return {
      name: me.name, today: from, hours: me.hoursPerDay, home: ZONES[me.homeZone].label,
      days: days.map((day) => {
        const theirs = all.filter((v) => v.day === day).map(detail);
        const { stops, ...load } = dayLoad(me, theirs.filter((v) => !v.notNeeded));
        const order = new Map(stops.map((x, i) => [x.id, { i, travelBefore: x.travelBefore }]));
        return { day, load, visits: theirs.map((v) => ({ ...v, ...order.get(v.id) })).sort((a, b) => (a.i ?? 99) - (b.i ?? 99)) };
      }),
      changes: repos.field.changes(me.name, since).map((c) => ({ at: c.createdAt, reason: c.reason,
        what: c.toValue === me.name && c.fromValue !== me.name ? 'New for you' : c.fromValue === me.name && c.toValue !== me.name ? 'Taken off your day' : 'Changed' })),
    };
  }

  /** The request turned out to be about another property: a visit not begun goes there, and is planned again. Runs inside the caller's transaction. */
  function follow(requestId, propertyId, actor) {
    for (const v of repos.visits.ofRequest(requestId).map(toVisit).filter((x) => !x.locked && x.property.id !== propertyId)) {
      repos.visits.update(v.id, { propertyId, assigneeId: null, assignedAt: null });
      const now = toVisit(repos.visits.get(v.id));
      log(now, actor, { type: 'visit_assigned', fromValue: v.assignee?.name ?? null, toValue: now.vendor?.name ?? null, reason: `${now.label}. The request moved here from ${v.property.ref}${now.vendor ? '' : ', so the visit waits for someone again'}` });
    }
  }

  /** How long a visit for this request should take, from how long the last ones of its kind took. */
  const guess = (r) => estimate(r.level, r.category ? repos.visits.took(r.category, ESTIMATE_OVER) : []);

  /** For the request page: its visits, and whether the field team works there. */
  const forRequest = (r) => ({
    visits: repos.visits.ofRequest(r.id).map(toVisit),
    fieldTeam: Boolean(r.propertyId && repos.properties.get(r.propertyId).zone),
    fieldPeople: repos.field.people().map((p) => ({ id: p.id, name: p.name, skill: p.skill })),
    estimate: guess(r),
  });

  return { board, choicesFor, preview, confirm, update, add, mark, sendBack, mine, toVendor, follow, forRequest, today };
}
