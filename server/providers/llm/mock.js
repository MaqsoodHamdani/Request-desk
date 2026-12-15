// Stand-in for AI, to show and test the AI step and every fallback without a key.
// It only knows the sample messages; anything else falls back to keyword rules.
// Modes: ok | slow | error | junk.

const KNOWN = [
  ['cheiro forte a gas', { level: 'emergency', category: 'heating', summary: 'Strong smell of gas in the kitchen', reason: 'A gas smell indoors is an immediate danger' }],
  ['pouring through the bathroom ceiling', { level: 'emergency', category: 'water_leak', summary: 'Water pouring through the bathroom ceiling', reason: 'Active flooding is damaging the property' }],
  ['no tenemos agua caliente', { level: 'urgent', category: 'heating', summary: 'No hot water since yesterday', reason: 'An essential service has been out for a day' }],
  ['no hay olor a gas', { level: 'low', category: 'heating', summary: 'Boiler check requested, no gas smell', reason: 'A routine check; the tenant says there is no gas smell' }],
  ['the lift is stuck', { level: 'normal', category: 'common_areas', summary: 'Lift is stuck again', reason: 'A repeat fault that affects the whole building, nobody reported trapped' }],
  ['os vizinhos fazem barulho', { level: 'low', category: 'noise', summary: 'Neighbours are noisy every night', reason: 'A nuisance, not a danger or a loss of service' }],
  ['thing by the door', { level: 'normal', category: 'locks', summary: 'Something by the front door needs looking at', reason: 'Unclear, but it may affect how the flat locks' }],
  ['our toilet is blocked', { level: 'urgent', category: 'drains', summary: 'The only toilet is blocked', reason: 'The home has no working toilet' }],
  ['still no heating', { level: 'urgent', category: 'heating', summary: 'Still no heating, the flat is freezing', reason: 'The home has no heating in winter' }],
];

const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param {{mode?: 'ok'|'slow'|'error'|'junk', delayMs?: number}} opts */
export function makeMockLlm({ mode = 'ok', delayMs = 6000 } = {}) {
  return {
    name: 'mock',
    async analyse({ text }) {
      if (mode === 'slow') await sleep(delayMs); // longer than the 5-second limit by default
      if (mode === 'error') throw Object.assign(new Error('Mock provider failure'), { code: 'provider_error' });
      if (mode === 'junk') return { level: 'panic', category: 'teleportation', summary: 42, reason: null };
      const hit = KNOWN.find(([phrase]) => plain(text).includes(phrase));
      if (!hit) throw Object.assign(new Error('The mock AI only knows the sample messages'), { code: 'unknown_message' });
      return { ...hit[1] };
    },
  };
}
