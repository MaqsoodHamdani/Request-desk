// Time limits. Starting work: Emergency and Urgent run on a continuous clock.
// Normal and Low count working days (Mon–Fri) in the property's timezone.
// Public holidays are ignored in the prototype.
import { TARGETS, FINISH_HOURS, HOLD_HOURS, DECISION_HOURS, CHECK_HOURS } from './weights.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export const TIMEZONES = { PT: 'Europe/Lisbon', ES: 'Europe/Madrid' };
const zoneFor = (country) => TIMEZONES[country] ?? TIMEZONES.PT;

const partsFmt = new Map();
/** Wall-clock time in `tz` for an instant, as a UTC-based "naive" millisecond value. */
function toWall(ms, tz) {
  if (!partsFmt.has(tz)) {
    partsFmt.set(tz, new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }));
  }
  const p = Object.fromEntries(partsFmt.get(tz).formatToParts(ms).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) + (ms % 1000);
}

/** Inverse of toWall: the instant at which the wall clock in `tz` shows `wall`. */
function fromWall(wall, tz) {
  let ms = wall - (toWall(wall, tz) - wall);
  ms -= toWall(ms, tz) - wall; // second pass settles DST edges
  return ms;
}

const isWeekend = (wall) => [0, 6].includes(new Date(wall).getUTCDay());

/**
 * @param {string} level
 * @param {string|Date} receivedAt
 * @param {'PT'|'ES'|null} country
 * @returns {string} ISO time by which work must have started
 */
export function dueAt(level, receivedAt, country) {
  const start = new Date(receivedAt).getTime();
  const t = TARGETS[level];
  if (t.hours) return new Date(start + t.hours * HOUR).toISOString();

  const tz = zoneFor(country);
  let wall = toWall(start, tz);
  // Received at the weekend: the clock starts on Monday at 00:00.
  if (isWeekend(wall)) {
    wall = Math.floor(wall / DAY) * DAY;
    while (isWeekend(wall)) wall += DAY;
  }
  for (let left = t.workingDays; left > 0;) {
    wall += DAY;
    if (!isWeekend(wall)) left--;
  }
  return new Date(fromWall(wall, tz)).toISOString();
}

export const finishDueAt = (level, receivedAt) =>
  new Date(new Date(receivedAt).getTime() + FINISH_HOURS[level] * HOUR).toISOString();

/**
 * The time limits that apply to a request right now. Each one becomes an alert
 * once it has passed.
 * @param {{status: string, level: string, receivedAt: string, heldAt: string|null, country: string|null,
 *          decisionAskedAt?: string|null, needsCheck?: string|null}} r  decisionAskedAt: set while a decision on it waits
 * @returns {{type: 'check'|'not_started'|'on_hold'|'decision'|'not_finished', dueAt: string}[]}
 */
export function limits(r) {
  if (r.status === 'closed') return [];
  const out = [];
  if (r.needsCheck && r.level !== 'emergency') {
    out.push({ type: 'check', dueAt: new Date(new Date(r.receivedAt).getTime() + CHECK_HOURS * HOUR).toISOString() });
  }
  // Assigning someone is not starting: only leaving New stops this clock.
  if (r.status === 'new') out.push({ type: 'not_started', dueAt: dueAt(r.level, r.receivedAt, r.country) });
  if (r.status === 'waiting' && r.heldAt) {
    out.push({ type: 'on_hold', dueAt: new Date(new Date(r.heldAt).getTime() + HOLD_HOURS * HOUR).toISOString() });
  }
  if (r.decisionAskedAt) {
    out.push({ type: 'decision', dueAt: new Date(new Date(r.decisionAskedAt).getTime() + DECISION_HOURS[r.level] * HOUR).toISOString() });
  }
  // Going on hold does not pause the finish limit.
  out.push({ type: 'not_finished', dueAt: finishDueAt(r.level, r.receivedAt) });
  return out;
}

export const isPast = (iso, now) => new Date(now).getTime() > new Date(iso).getTime();
