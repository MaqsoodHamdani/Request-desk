// Deterministic stand-in for a model, to demo and test the "model fills a gap"
// path and every fallback without a key. Modes: ok | slow | error | junk.

const LOOKUP = [
  ['thing by the door', { category: 'locks', summary: 'Something by the front door needs looking at' }],
  ['strange noise from the wall', { category: 'windows_walls', summary: 'Noise coming from inside a wall' }],
  ['not working properly', { category: 'appliances', summary: 'An appliance is not working properly' }],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param {{mode?: 'ok'|'slow'|'error'|'junk', delayMs?: number}} opts */
export function makeMockLlm({ mode = 'ok', delayMs = 6000 } = {}) {
  return {
    name: 'mock',
    async suggestCategory({ text, categories }) {
      if (mode === 'slow') await sleep(delayMs); // longer than the 5-second limit by default
      if (mode === 'error') throw Object.assign(new Error('Mock provider failure'), { code: 'provider_error' });
      if (mode === 'junk') return { category: 'teleportation', summary: 42 };
      const lower = String(text).toLowerCase();
      const hit = LOOKUP.find(([phrase]) => lower.includes(phrase));
      const out = hit ? hit[1] : { category: 'general', summary: String(text).slice(0, 80) };
      if (!categories.includes(out.category)) throw Object.assign(new Error('Unknown category'), { code: 'invalid_response' });
      return out;
    },
  };
}
