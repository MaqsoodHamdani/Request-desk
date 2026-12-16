// Stand-in for AI, to show and test the AI step and every fallback without a key.
// It only knows the sample messages; anything else falls back to keyword rules.
// Modes: ok | slow | error | junk.

const KNOWN = [
  ['cheiro forte a gas', { level: 'emergency', category: 'heating', confidence: 97 }],
  ['pouring through the bathroom ceiling', { level: 'emergency', category: 'water_leak', confidence: 95 }],
  ['no tenemos agua caliente', { level: 'urgent', category: 'heating', confidence: 92 }],
  ['no hay olor a gas', { level: 'low', category: 'heating', confidence: 84 }],
  ['the lift is stuck', { level: 'normal', category: 'common_areas', confidence: 81 }],
  ['os vizinhos fazem barulho', { level: 'low', category: 'noise', confidence: 88 }],
  ['thing by the door', { level: 'normal', category: 'locks', confidence: 35 }],
  ['our toilet is blocked', { level: 'urgent', category: 'drains', confidence: 93 }],
  ['washing machine at rua da prata', { level: 'low', category: 'appliances', confidence: 90 }],
  ['still no heating', { level: 'urgent', category: 'heating', confidence: 94 }],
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
      if (mode === 'junk') return { level: 'panic', category: 'teleportation', confidence: 'very' };
      const hit = KNOWN.find(([phrase]) => plain(text).includes(phrase));
      if (!hit) throw Object.assign(new Error('The mock AI only knows the sample messages'), { code: 'unknown_message' });
      return { ...hit[1] };
    },
  };
}
