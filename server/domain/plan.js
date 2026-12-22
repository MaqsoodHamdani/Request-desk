// One day of field work. A person's day counts minutes: the work, the drive from home to the first visit,
// between visits and back home again. It must fit in their hours.
// ponytail: minutes, not a timeline. Fixed visits are checked against each other's windows, with the drive between
// them, but not against the flexible work around them. Add clock times when the firm's days are that tight.
import { ESTIMATE_FROM, HOLD_SPARE_DAYS, LEVELS, TRAVEL_MINUTES, ZONES } from './weights.js';
import { localDate } from './targets.js';
import { dangerToLife } from './queue.js';

/** Minutes to drive from one zone to another; null between cities. */
export function travel(a, b) {
  if (a === b) return TRAVEL_MINUTES.sameZone;
  return ZONES[a] && ZONES[a].city === ZONES[b]?.city ? TRAVEL_MINUTES.otherZone : null;
}

/**
 * How long a visit should take, learned from how long recent ones of the same kind took. The middle value, so one
 * long job doesn't skew it; rounded to 15 minutes. Until there are enough, an Emergency gets 1h 30m and the rest 1h.
 * @param {number[]} took minutes on site, newest first
 * @returns {{minutes: number, from: number}} from: how many finished visits it learned from (0: none, the set length)
 */
export function estimate(level, took) {
  if (took.length < ESTIMATE_FROM) return { minutes: level === 'emergency' ? 90 : 60, from: 0 };
  const s = [...took].sort((a, b) => a - b), n = s.length;
  const mid = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  return { minutes: Math.min(480, Math.max(15, Math.round(mid / 15) * 15)), from: n };
}

/** Seasonal people work only from their first day to their last. */
export const activeOn = (p, day) => (!p.startsOn || p.startsOn <= day) && (!p.endsOn || day <= p.endsOn);

/** Whether someone can do a visit at all: the right skill, in their city. */
const can = (p, v) => p.skill === v.skill && travel(p.homeZone, v.zone) !== null;

const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const nextDay = (day) => addDays(day, 1);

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

/** The driving a visit adds to someone's day: little when they are already in its zone. */
const addedDrive = (person, others, v) => dayLoad(person, [...others, v]).travel - dayLoad(person, others).travel;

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
const zoneName = (v) => ZONES[v.zone]?.label ?? 'that zone';
const what = (v) => [v.level ? LEVEL[v.level] : null, v.dueAt ? `due ${shownDay(v.dueAt, v.country)}` : 'no deadline'].filter(Boolean).join(', ');

/**
 * Where a visit waiting for someone could go on `day`, as a draft: nothing changes until the team lead confirms.
 * Only visits it outranks may move to make room, and never a fixed one, an emergency, or one already under way.
 * A moved visit goes to a colleague with room that day, else to the first later day with room before its deadline.
 * @param {{day: string, people: object[], visits: object[], visit: object, ahead?: {day: string, visits: object[]}[]}} input
 *   visits: the day's, with assigneeId. ahead: the next days, in order
 * @returns {{to: {id: number, name: string}|null, reason: string, moves: {visitId: number, label: string, toId: number|null, toName: string|null, day: string, reason: string}[], fails: {id: number, name: string, why: string}[],
 *   options: {to: {id: number, name: string}, moves: object[], drive: number, free: number, reason: string}[]}} options: everyone who could go, best first; to, moves and reason are the first's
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
        .map((q) => { const theirs = [...of(q), ...(added.get(q.id) ?? [])]; return { q, load: dayLoad(q, [...theirs, v]), drive: addedDrive(q, theirs, v) }; })
        .filter((o) => !o.load.over)
        .sort((a, b) => a.drive - b.drive || (b.load.capacity - b.load.total) - (a.load.capacity - a.load.total))[0];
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
    if (!load.over) { options.push({ p, moves, load, drive: addedDrive(p, of(p), visit) }); continue; }
    const fixed = of(p).filter((v) => v.fixed || v.locked || v.level === 'emergency');
    fails.push({ id: p.id, name: p.name, why: [
      `${minutes(dayLoad(p, of(p)).total)} of ${minutes(load.capacity)} already planned`,
      fixed.length ? `fixed: ${fixed.map((v) => v.label).join(', ')}` : null,
      ...stuck.map((v) => (v.dueAt && localDate(v.dueAt, v.country) <= day ? `${v.label} can't wait: due today` : `${v.label} can't wait: no room before it is due`)),
    ].filter(Boolean).join('; ') });
  }

  // Fewest moves; then fewest visits pushed to tomorrow, as handing work to a colleague delays nothing;
  // then the least extra driving, so visits in one zone go to one person; then the most room left.
  const late = (o) => o.moves.filter((m) => m.day !== day).length;
  options.sort((a, b) => a.moves.length - b.moves.length || late(a) - late(b) || a.drive - b.drive
    || (b.load.capacity - b.load.total) - (a.load.capacity - a.load.total));
  if (!options.length) {
    return { to: null, moves: [], fails, options: [],
      reason: candidates.length ? `No plan works: everyone who could go is full${clashed ? ' or already busy in that window' : ''}, and nothing in their day can move`
        : `Nobody in the field team who does ${visit.skill} works near there that day` };
  }
  const drive = (o) => (o.drive ? `, and it adds ${minutes(o.drive)} of driving` : ', and it adds no driving');
  const shown = options.map((o, i) => ({ to: { id: o.p.id, name: o.p.name }, moves: o.moves, drive: o.drive, free: o.load.capacity - o.load.total,
    reason: o.moves.length ? `${o.p.name} has room once ${o.moves.length === 1 ? '1 visit moves' : `${o.moves.length} visits move`}${late(o) ? '' : ', and nothing waits until tomorrow'}${i ? '' : '. Nobody needs fewer moves'}`
      : `${o.p.name} ${of(o.p).some((v) => v.zone === visit.zone) ? `is in ${zoneName(visit)} already and ` : ''}has room: ${minutes(o.load.total)} of ${minutes(o.load.capacity)} planned with it${drive(o)}` }));
  return { ...shown[0], fails, options: shown };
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
        reason: `Nobody works in ${zoneName(visit)} today. ${p.name} is there on ${shownDay(`${a.day}T12:00:00Z`, 'PT')} with room, before it is due ${shownDay(visit.dueAt, visit.country)}` };
    }
  }
  return null;
}

/** The last day a small job may wait for more work in its area; null when it may not wait at all. */
export function lastHoldDay(v) {
  if (v.level !== 'low' || v.fixed || !v.dueAt) return null;
  const finish = addDays(localDate(v.dueAt, v.country), -HOLD_SPARE_DAYS);
  // A request still New must be started in time too, and sending someone is what starts it.
  const start = v.startDueAt ? addDays(localDate(v.startDueAt, v.country), -1) : finish;
  return start < finish ? start : finish;
}

/**
 * A Low visit in an area nobody goes to waits until the work waiting there is worth the drive. It is asked again
 * every day, so it goes early if its last day fills up. Ask zoneDay first: a trip already planned there beats waiting.
 * @param {{day: string, people: object[], visits: object[], visit: object, lastVisits: object[]}} input lastVisits: those on lastHoldDay(visit)
 * @returns {{until: string, reason: string}|null} null: it goes now
 */
export function holdFor({ day, people, visits, visit, lastVisits }) {
  const until = lastHoldDay(visit);
  if (!until || until <= day) return null;
  const there = visits.filter((v) => v.id !== visit.id && v.zone === visit.zone && v.skill === visit.skill);
  const team = people.filter((p) => activeOn(p, day) && can(p, visit));
  if (!team.length || there.some((v) => v.assigneeId)) return null;
  const waiting = [visit, ...there];
  const work = waiting.reduce((sum, v) => sum + v.minutes, 0);
  const drive = 2 * Math.min(...team.map((p) => travel(p.homeZone, visit.zone)));
  if (work >= drive) return null;
  const roomThen = people.some((p) => activeOn(p, until) && can(p, visit) && !dayLoad(p, [...lastVisits.filter((v) => v.assigneeId === p.id), ...waiting]).over);
  if (!roomThen) return null;
  return { until, reason: `Only ${minutes(work)} of work waits in ${zoneName(visit)}, and the drive there and back is ${minutes(drive)}. It goes with the next job there, or on ${shownDay(`${until}T12:00:00Z`, 'PT')} at the latest` };
}
