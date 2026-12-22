// Time limits. Starting work: Emergency and Urgent run on a continuous clock.
// Normal and Low count working days (Mon–Fri) in the property's timezone.
// Public holidays are ignored in the prototype. Each request uses the operating mode it arrived in.
import { MODES, CHECK_HOURS, ON_SITE_HOURS } from './weights.js';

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

const settings = (mode) => MODES[mode] ?? MODES.standard;

/** The date ('YYYY-MM-DD') in the property's timezone at an instant. */
/** The instant a day ('YYYY-MM-DD') starts in the property's timezone. */
export const dayStart = (day, country) => new Date(fromWall(Date.parse(`${day}T00:00:00Z`), zoneFor(country))).toISOString();

/** The instant the wall clock in the property's timezone shows `hhmm` on `day`. */
export const wallTime = (day, hhmm, country) => new Date(fromWall(Date.parse(`${day}T${hhmm}:00Z`), zoneFor(country))).toISOString();

export const localDate = (at, country) => new Date(toWall(new Date(at).getTime(), zoneFor(country))).toISOString().slice(0, 10);

/**
 * The operating mode in force when a request arrives: a period runs from 00:00 on its first day
 * to 24:00 on its last, in the property's timezone. Days with no period are 'standard'.
 * @param {{mode: string, startsOn: string, endsOn: string}[]} periods
 */
export function modeAt(periods, at, country) {
  const day = localDate(at, country);
  return periods.find((p) => p.startsOn <= day && day <= p.endsOn)?.mode ?? 'standard';
}

/**
 * @param {string} level
 * @param {string|Date} receivedAt
 * @param {'PT'|'ES'|null} country
 * @param {string} [mode] the operating mode the request arrived in
 * @returns {string} ISO time by which work must have started
 */
export function dueAt(level, receivedAt, country, mode) {
  const start = new Date(receivedAt).getTime();
  const t = settings(mode).targets[level];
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

export const finishDueAt = (level, receivedAt, mode) =>
  new Date(new Date(receivedAt).getTime() + settings(mode).finishHours[level] * HOUR).toISOString();

/**
 * The time limits that apply to a request right now. Each one becomes an alert
 * once it has passed.
 * @param {{status: string, level: string, receivedAt: string, heldAt: string|null, country: string|null,
 *          decisionAskedAt?: string|null, needsCheck?: string|null, mode?: string}} r  decisionAskedAt: set while a decision on it waits
 * @returns {{type: 'check'|'not_started'|'on_hold'|'decision'|'not_finished', dueAt: string}[]}
 */
export function limits(r) {
  if (r.status === 'closed') return [];
  const s = settings(r.mode);
  const out = [];
  if (r.needsCheck && r.level !== 'emergency') {
    out.push({ type: 'check', dueAt: new Date(new Date(r.receivedAt).getTime() + CHECK_HOURS * HOUR).toISOString() });
  }
  // Assigning someone is not starting: only leaving New stops this clock.
  if (r.status === 'new') out.push({ type: 'not_started', dueAt: dueAt(r.level, r.receivedAt, r.country, r.mode) });
  if (r.status === 'waiting' && r.heldAt) {
    out.push({ type: 'on_hold', dueAt: new Date(new Date(r.heldAt).getTime() + s.holdHours * HOUR).toISOString() });
  }
  if (r.decisionAskedAt) {
    out.push({ type: 'decision', dueAt: new Date(new Date(r.decisionAskedAt).getTime() + s.decisionHours[r.level] * HOUR).toISOString() });
  }
  // Going on hold does not pause the finish limit.
  out.push({ type: 'not_finished', dueAt: finishDueAt(r.level, r.receivedAt, r.mode) });
  return out;
}

/**
 * An Emergency the field team is sent to: a visit nobody has been given is late at once,
 * and nobody on site within ON_SITE_HOURS of the request arriving is late too.
 * @param {{status: string, level: string, receivedAt: string}} r
 * @param {{assigneeId: number|null, arrivedAt: string|null}[]} visits its visits not finished yet
 */
export function fieldLimits(r, visits) {
  if (r.status === 'closed' || r.level !== 'emergency' || !visits.length) return [];
  const out = [];
  if (visits.some((v) => !v.assigneeId)) out.push({ type: 'no_field', dueAt: new Date(r.receivedAt).toISOString() });
  if (!visits.some((v) => v.arrivedAt)) out.push({ type: 'not_on_site', dueAt: new Date(new Date(r.receivedAt).getTime() + ON_SITE_HOURS * HOUR).toISOString() });
  return out;
}

export const isPast = (iso, now) => new Date(now).getTime() > new Date(iso).getTime();
