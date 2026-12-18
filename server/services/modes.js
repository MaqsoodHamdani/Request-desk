// Operating modes: the team lead plans Peak and Quiet periods ahead, and sees what each switch changes.
// A request keeps the mode it arrived in (see intake), so nothing here moves an open request.
import { MODES } from '../domain/weights.js';
import { dayStart, localDate } from '../domain/targets.js';
import { ruleText } from '../domain/decisions.js';
import { CATEGORIES } from '../domain/categories.js';
import { USES } from './properties.js';
import { badRequest, forbidden, notFound } from './errors.js';

const DAY = 86400_000;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && addDays(v, 0) === v;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shown = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The settings a person reads, in the order they read them. Emergency and Urgent never change, so they are not listed. */
function describe(name) {
  const m = MODES[name];
  return [
    ['Normal: start within', plural(m.targets.normal.workingDays, 'working day')],
    ['Low: start within', plural(m.targets.low.workingDays, 'working day')],
    ['Normal: finish within', plural(m.finishHours.normal / 24, 'day')],
    ['Low: finish within', plural(m.finishHours.low / 24, 'day')],
    ['On hold before an alert', plural(m.holdHours, 'hour')],
    ['Waiting for a decision, Normal and Low', plural(m.decisionHours.normal, 'hour')],
  ].map(([setting, value]) => ({ setting, value }));
}

export function makeModes({ repos, clock, seasons }) {
  // ponytail: the header and the switch list use the Lisbon date. Requests use their own property's timezone.
  const today = () => localDate(clock.now(), 'PT');
  const periodOn = (periods, day) => periods.find((p) => p.startsOn <= day && day <= p.endsOn) ?? null;
  const modeOn = (periods, day) => periodOn(periods, day)?.mode ?? 'standard';

  function current() {
    const period = periodOn(repos.modePeriods.list(), today());
    const mode = period?.mode ?? 'standard';
    return { mode, label: MODES[mode].label, until: period?.endsOn ?? null };
  }

  /** Everything the Modes page shows: the modes, the planned periods, and each switch ahead with what it changes. */
  function overview() {
    const periods = repos.modePeriods.list();
    const now = today();
    const rules = repos.rules.live().filter((r) => r.mode);
    const textOf = (r) => ruleText(r, { propertyRef: r.propertyRef, categoryLabel: CATEGORIES[r.category]?.label });
    const rulesFor = (mode) => rules.filter((r) => r.mode === mode).map(textOf);
    const days = [...new Set(periods.flatMap((p) => [p.startsOn, addDays(p.endsOn, 1)]))].filter((d) => d > now).sort();
    const switches = days.flatMap((on) => {
      const from = modeOn(periods, addDays(on, -1)), to = modeOn(periods, on);
      if (from === to) return [];
      const before = describe(from), after = describe(to);
      const changes = after.filter((a, i) => a.value !== before[i].value)
        .map((a, i) => ({ setting: a.setting, before: before.find((b) => b.setting === a.setting).value, after: a.value }));
      return [{ on, from, fromLabel: MODES[from].label, to, toLabel: MODES[to].label, changes, rulesOn: rulesFor(to), rulesOff: rulesFor(from) }];
    });
    return {
      current: current(),
      modes: Object.entries(MODES).map(([mode, m]) => ({ mode, label: m.label, settings: describe(mode) })),
      periods: periods.filter((p) => p.endsOn >= now).map((p) => ({
        id: p.id, mode: p.mode, label: MODES[p.mode].label, startsOn: p.startsOn, endsOn: p.endsOn,
        createdBy: p.createdByName, current: p.startsOn <= now && now <= p.endsOn,
      })),
      switches,
      staffEnding: seasons.ending(),
      usesEnding: repos.propertyUses.endingFrom(now).map((u) => ({ ref: u.ref, label: USES[u.use], endsOn: u.endsOn })),
    };
  }

  function addPeriod({ mode, startsOn, endsOn }, actor) {
    if (actor.role !== 'lead') throw forbidden('Only a team lead can plan operating modes');
    if (!['peak', 'quiet'].includes(mode)) throw badRequest('Choose Peak or Quiet', 'mode');
    if (!isDay(startsOn)) throw badRequest('Give the first day as a date', 'startsOn');
    if (!isDay(endsOn)) throw badRequest('Give the last day as a date', 'endsOn');
    if (endsOn < startsOn) throw badRequest('The last day comes before the first', 'endsOn');
    if (endsOn < today()) throw badRequest('That period has already ended', 'endsOn');
    const clash = repos.modePeriods.overlapping(startsOn, endsOn)[0];
    if (clash) throw badRequest(`It overlaps ${MODES[clash.mode].label}, ${clash.startsOn} to ${clash.endsOn}`, 'startsOn');
    const id = repos.modePeriods.insert({ mode, startsOn, endsOn, createdBy: actor.id, createdAt: clock.now().toISOString() });
    return overview().periods.find((p) => p.id === id);
  }

  /** Requests that arrived during it keep their mode. */
  function removePeriod(id, actor) {
    if (actor.role !== 'lead') throw forbidden('Only a team lead can plan operating modes');
    if (!repos.modePeriods.get(id)) throw notFound('That period was already removed');
    repos.modePeriods.remove(id);
    return { removed: id };
  }

  /**
   * Which stretches of time to compare, so a season is measured against the same season.
   * In a planned mode: since it started (30 days at most), against the last period of the same mode,
   * or the 30 days before it started when there was none. Otherwise the last 30 days against the 30 before.
   * @returns {{now: {from: string, to: string, label: string}, before: {from: string, to: string, label: string}}}
   */
  function compare() {
    const nowIso = clock.now().toISOString();
    const back = (iso, days) => new Date(Date.parse(iso) - days * DAY).toISOString();
    const periods = repos.modePeriods.list();
    const period = periodOn(periods, today());
    if (!period) {
      return { now: { from: back(nowIso, 30), to: nowIso, label: 'Last 30 days' }, before: { from: back(nowIso, 60), to: back(nowIso, 30), label: 'the 30 days before' } };
    }
    const { label } = MODES[period.mode];
    const started = dayStart(period.startsOn, 'PT');
    const now = started > back(nowIso, 30)
      ? { from: started, to: nowIso, label: `Since ${label} started on ${shown(period.startsOn)}` }
      : { from: back(nowIso, 30), to: nowIso, label: `Last 30 days of ${label}` };
    const last = periods.filter((p) => p.mode === period.mode && p.endsOn < period.startsOn).at(-1);
    const before = last
      ? { from: dayStart(last.startsOn, 'PT'), to: dayStart(addDays(last.endsOn, 1), 'PT'), label: `the last ${label}, ${shown(last.startsOn)} to ${shown(last.endsOn)}` }
      : { from: back(started, 30), to: started, label: `the 30 days before ${label} started` };
    return { now, before };
  }

  return { current, overview, addPeriod, removePeriod, compare };
}
