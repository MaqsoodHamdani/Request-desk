// Target response times. Emergency and Urgent run on a continuous clock.
// Normal and Low count working days (Mon–Fri) in the property's timezone.
// Public holidays are ignored in the prototype.
import { TARGETS } from './weights.js';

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
 * @returns {string} ISO time the first response is due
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

/** Overdue: the target has passed and nobody has responded yet (T1). */
export function isOverdue({ level, receivedAt, respondedAt, status, country }, now) {
  if (respondedAt || status === 'closed') return false;
  return new Date(now).getTime() > new Date(dueAt(level, receivedAt, country)).getTime();
}
