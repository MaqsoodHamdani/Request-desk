// Stand-in for AI, to show and test the AI step and every fallback without a key.
// Triage: it only knows the sample messages; anything else falls back to keyword rules.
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
const COMMON = new Set(['tenant', 'tenants', 'vendor', 'their', 'they', 'this', 'that', 'with', 'from', 'when', 'have', 'does', 'wants', 'want', 'paid', 'pays', 'before', 'after', 'allow']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param {{mode?: 'ok'|'slow'|'error'|'junk', delayMs?: number}} opts */
export function makeMockLlm({ mode = 'ok', delayMs = 6000 } = {}) {
  const fault = async () => {
    if (mode === 'slow') await sleep(delayMs); // longer than the 5-second limit by default
    if (mode === 'error') throw Object.assign(new Error('Mock provider failure'), { code: 'provider_error' });
  };
  return {
    name: 'mock',
    /** Counts the words a question shares with each rule: two is sure, one is not. Real AI goes by meaning. */
    async chooseRule({ question, rules }) {
      await fault();
      if (mode === 'junk') return { rule: 99, confidence: 'very' };
      const words = (s) => new Set(plain(s).match(/[a-z]{4,}/g)?.filter((w) => !COMMON.has(w)).map((w) => w.slice(0, 5)));
      const asked = words(question);
      const [best] = rules.map((r, i) => ({ rule: i, shared: [...words(r.body)].filter((w) => asked.has(w)).length })).sort((a, b) => b.shared - a.shared);
      return best?.shared ? { rule: best.rule, confidence: best.shared > 1 ? 90 : 45 } : { rule: null, confidence: 90 };
    },
    async analyse({ text }) {
      await fault();
      if (mode === 'junk') return { level: 'panic', category: 'teleportation', confidence: 'very' };
      const hit = KNOWN.find(([phrase]) => plain(text).includes(phrase));
      if (!hit) throw Object.assign(new Error('The mock AI only knows the sample messages'), { code: 'unknown_message' });
      return { ...hit[1] };
    },
  };
}
