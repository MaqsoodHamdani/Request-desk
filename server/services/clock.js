// The app's clock: real time plus the demo's "Skip ahead". Everything reads time from here.
const KEY = 'clock_offset_ms';

export function makeClock({ repos, base = () => new Date() }) {
  const offset = () => Number(repos.settings.get(KEY) ?? 0);
  return {
    now: () => new Date(base().getTime() + offset()),
    offset,
    skip: (ms) => repos.settings.set(KEY, offset() + ms),
  };
}
