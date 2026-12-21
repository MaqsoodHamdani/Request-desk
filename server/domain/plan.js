// One day of field work. A person's day counts minutes: the work, the drive from home to the first visit,
// between visits and back home again. It must fit in their hours.
// ponytail: minutes, not a timeline. Fixed visits are checked against each other's windows, with the drive between
// them, but not against the flexible work around them. Add clock times when the firm's days are that tight.
import { LEVELS, TRAVEL_MINUTES, ZONES } from './weights.js';
import { localDate } from './targets.js';
import { dangerToLife } from './queue.js';

/** Minutes to drive from one zone to another; null between cities. */
export function travel(a, b) {
  if (a === b) return TRAVEL_MINUTES.sameZone;
  return ZONES[a] && ZONES[a].city === ZONES[b]?.city ? TRAVEL_MINUTES.otherZone : null;
}

/** Seasonal people work only from their first day to their last. */
export const activeOn = (p, day) => (!p.startsOn || p.startsOn <= day) && (!p.endsOn || day <= p.endsOn);

/** Whether someone can do a visit at all: the right skill, in their city. */
const can = (p, v) => p.skill === v.skill && travel(p.homeZone, v.zone) !== null;

export const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const tier = (v) => (v.level === 'emergency' ? 0 : v.fixed ? 1 : 2);
const levelOf = (v) => (v.level ? LEVELS.indexOf(v.level) : LEVELS.length);
const dueDay = (v) => (v.dueAt ? localDate(v.dueAt, v.country) : '9999');
/**
 * The order visits are placed in: emergencies (danger to life first, then the oldest), fixed visits by their window,
 * then the rest by the day they are due, then priority, then a key property. The hour decides only after that, so
 * importance counts, but never above a higher priority or an earlier day.
 */
export function placingOrder(a, b) {
  return tier(a) - tier(b)
    || (a.fixed && b.fixed ? (a.windowFrom ?? '').localeCompare(b.windowFrom ?? '') : 0)
    || dangerToLife(b) - dangerToLife(a)
    || (tier(a) ? dueDay(a).localeCompare(dueDay(b)) || levelOf(a) - levelOf(b)
      || (a.importance === 'key' ? 0 : 1) - (b.importance === 'key' ? 0 : 1) : 0)
    || (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999')
    || a.id - b.id;
}

/**
 * A person's day: visits in placing order, those in one zone done together.
 * @returns {{stops: object[], work: number, travel: number, total: number, capacity: number, over: boolean}}
 */
export function dayLoad(person, visits) {
  const order = [...visits].sort(placingOrder);
  const zones = [...new Set(order.map((v) => v.zone))];
  let at = person.homeZone, drive = 0, work = 0;
  const stops = zones.flatMap((z) => order.filter((v) => v.zone === z)).map((v) => {
    const t = travel(at, v.zone);
    drive += t; work += v.minutes; at = v.zone;
    return { ...v, travelBefore: t };
  });
  if (stops.length) drive += travel(at, person.homeZone);
  const capacity = Math.round(person.hoursPerDay * 60);
  return { stops, work, travel: drive, total: work + drive, capacity, over: work + drive > capacity };
}

const clockTime = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
/** Whether these can all be done inside their windows, in some order, with the drive between them. */
const inTime = (zone, now, left) => !left.length || (left.every((v) => now + v.minutes <= clockTime(v.windowTo))
  && now + left.reduce((sum, v) => sum + v.minutes, 0) <= Math.max(...left.map((v) => clockTime(v.windowTo))) // too much work: don't try every order
  && left.some((v) => {
    const start = Math.max(now + travel(zone, v.zone), clockTime(v.windowFrom)), end = start + v.minutes;
    return end <= clockTime(v.windowTo) && inTime(v.zone, end, left.filter((x) => x !== v));
  }));

/**
 * The fixed visits one person can't all do inside their windows, or null when they fit. Two that clash if there
 * are any, so the reason names them; otherwise all of them.
 */
export function windowClash(person, visits) {
  const fixed = visits.filter((v) => v.fixed);
  if (inTime(person.homeZone, 0, fixed)) return null;
  for (const [i, a] of fixed.entries()) for (const b of fixed.slice(i + 1)) if (!inTime(person.homeZone, 0, [a, b])) return [a, b];
  return fixed;
}
export const windowOf = (v) => `${v.windowFrom}–${v.windowTo}`;
/** Why this person can't take a fixed visit on top of the others, or null. */
export function windowProblem(person, others, visit) {
  const clash = visit.fixed && windowClash(person, [...others, visit]);
  if (!clash) return null;
  const with_ = clash.filter((v) => v !== visit).map((v) => `${v.label} (${windowOf(v)})`).join(' and ');
  return `can't do it within ${windowOf(visit)} as well as ${with_}`;
}

export const minutes = (m) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`);
export const shownDay = (iso, country) => new Date(`${localDate(iso, country)}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const LEVEL = { emergency: 'Emergency', urgent: 'Urgent', normal: 'Normal', low: 'Low' };
const what = (v) => [v.level ? LEVEL[v.level] : null, v.dueAt ? `due ${shownDay(v.dueAt, v.country)}` : 'no deadline'].filter(Boolean).join(', ');

/**
 * Where a visit waiting for someone could go on `day`, as a draft: nothing changes until the team lead confirms.
 * Only visits it outranks may move to make room, and never a fixed one, an emergency, or one already under way.
 * A moved visit goes to a colleague with room that day, else to the first later day with room before its deadline.
 * @param {{day: string, people: object[], visits: object[], visit: object, ahead?: {day: string, visits: object[]}[]}} input
 *   visits: the day's, with assigneeId. ahead: the next days, in order
 * @returns {{to: {id: number, name: string}|null, reason: string, moves: {visitId: number, label: string, toId: number|null, toName: string|null, day: string, reason: string}[], fails: {id: number, name: string, why: string}[]}}
 */
export function propose({ day, people, visits, visit, ahead = [{ day: nextDay(day), visits: [] }] }) {
  const working = people.filter((p) => activeOn(p, day));
  const candidates = working.filter((p) => can(p, visit));
  const of = (p) => visits.filter((v) => v.assigneeId === p.id);

  /** The first later day, before its deadline, that someone has room for it. Whoever had it comes first. */
  const firstRoom = (v, team, pushed) => {
    const last = v.dueAt ? localDate(v.dueAt, v.country) : '9999';
    for (const a of ahead.filter((x) => x.day > day && x.day <= last)) {
      const q = team.find((x) => activeOn(x, a.day) && can(x, v)
        && !dayLoad(x, [...a.visits.filter((o) => o.assigneeId === x.id), ...pushed.filter((o) => o.on === a.day && o.assigneeId === x.id), v]).over);
      if (q) return { q, day: a.day };
    }
    return null;
  };

  const options = [], fails = [];
  let clashed = false;
  for (const p of candidates) {
    const problem = windowProblem(p, of(p), visit);
    if (problem) { clashed = true; fails.push({ id: p.id, name: p.name, why: problem }); continue; }
    let kept = [...of(p), visit];
    const added = new Map(); // what this option already moved to each colleague
    const pushed = []; // and to later days
    const moves = [], stuck = [];
    const movable = of(p).filter((v) => !v.fixed && !v.locked && v.level !== 'emergency' && placingOrder(visit, v) < 0)
      .sort(placingOrder).reverse(); // the least urgent first
    for (const v of movable) {
      if (!dayLoad(p, kept).over) break;
      const room = working.filter((q) => q.id !== p.id && can(q, v))
        .map((q) => ({ q, load: dayLoad(q, [...of(q), ...(added.get(q.id) ?? []), v]) }))
        .filter((o) => !o.load.over)
        .sort((a, b) => (b.load.capacity - b.load.total) - (a.load.capacity - a.load.total))[0];
      if (room) {
        added.set(room.q.id, [...(added.get(room.q.id) ?? []), v]);
        moves.push({ visitId: v.id, label: v.label, toId: room.q.id, toName: room.q.name, day,
          reason: `Flexible and ${what(v)}: ${room.q.name} has room today (${minutes(room.load.capacity - room.load.total)} free with it)` });
      } else {
        const later = firstRoom(v, [p, ...people.filter((q) => q.id !== p.id)], pushed);
        if (!later) { stuck.push(v); continue; }
        pushed.push({ ...v, assigneeId: later.q.id, on: later.day });
        moves.push({ visitId: v.id, label: v.label, toId: later.q.id, toName: later.q.name, day: later.day,
          reason: `Flexible and ${what(v)}: nobody has room for it today, so it waits until ${later.day === nextDay(day) ? 'tomorrow' : shownDay(`${later.day}T12:00:00Z`, 'PT')}` });
      }
      kept = kept.filter((k) => k !== v);
    }
    const load = dayLoad(p, kept);
    if (!load.over) { options.push({ p, moves, load }); continue; }
    const fixed = of(p).filter((v) => v.fixed || v.locked || v.level === 'emergency');
    fails.push({ id: p.id, name: p.name, why: [
      `${minutes(dayLoad(p, of(p)).total)} of ${minutes(load.capacity)} already planned`,
      fixed.length ? `fixed: ${fixed.map((v) => v.label).join(', ')}` : null,
      ...stuck.map((v) => (v.dueAt && localDate(v.dueAt, v.country) <= day ? `${v.label} can't wait: due today` : `${v.label} can't wait: no room before it is due`)),
    ].filter(Boolean).join('; ') });
  }

  // Fewest moves; then fewest visits pushed to tomorrow, as handing work to a colleague delays nothing; then the most room left.
  const late = (o) => o.moves.filter((m) => m.day !== day).length;
  const best = options.sort((a, b) => a.moves.length - b.moves.length || late(a) - late(b)
    || (b.load.capacity - b.load.total) - (a.load.capacity - a.load.total))[0];
  if (!best) {
    return { to: null, moves: [], fails,
      reason: candidates.length ? `No plan works: everyone who could go is full${clashed ? ' or already busy in that window' : ''}, and nothing in their day can move`
        : `Nobody in the field team who does ${visit.skill} works near there that day` };
  }
  return { to: { id: best.p.id, name: best.p.name }, moves: best.moves, fails,
    reason: best.moves.length ? `${best.p.name} has room once ${best.moves.length === 1 ? '1 visit moves' : `${best.moves.length} visits move`}${late(best) ? '' : ', and nothing waits until tomorrow'}. Nobody needs fewer moves`
      : `${best.p.name} has room: ${minutes(best.load.total)} of ${minutes(best.load.capacity)} planned with it` };
}

/**
 * A Normal or Low visit that nobody works near today waits for a day someone already works in its zone and has room,
 * so nobody drives across town for one small job. Never past its deadline: if the zone fills only later, it is placed today.
 * @param {{day: string, people: object[], visits: object[], visit: object, ahead: {day: string, visits: object[]}[]}} input ahead: the next days, in order
 * @returns {{to: {id: number, name: string}, day: string, reason: string}|null} null: place it today
 */
export function zoneDay({ day, people, visits, visit, ahead }) {
  if (!['normal', 'low'].includes(visit.level) || !visit.dueAt) return null;
  const there = (d, list) => people.filter((p) => activeOn(p, d) && can(p, visit) && list.some((v) => v.assigneeId === p.id && v.zone === visit.zone));
  if (there(day, visits).length) return null;
  const last = localDate(visit.dueAt, visit.country);
  for (const a of ahead.filter((x) => x.day > day && x.day <= last)) {
    const p = there(a.day, a.visits).find((q) => !dayLoad(q, [...a.visits.filter((v) => v.assigneeId === q.id), visit]).over);
    if (p) {
      return { to: { id: p.id, name: p.name }, day: a.day,
        reason: `Nobody works in ${ZONES[visit.zone]?.label ?? 'that zone'} today. ${p.name} is there on ${shownDay(`${a.day}T12:00:00Z`, 'PT')} with room, before it is due ${shownDay(visit.dueAt, visit.country)}` };
    }
  }
  return null;
}
