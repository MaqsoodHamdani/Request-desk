// Text helpers shared by the triage rules.

/** Lower-case, strip accents, turn punctuation into spaces, collapse spaces. */
export function normalise(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const tokens = (text) => (normalise(text) || '').split(' ').filter(Boolean);

/**
 * Indexes where `phrase` (already normalised) starts in the token list,
 * matched as whole words.
 */
export function findPhrase(toks, phrase) {
  const p = phrase.split(' ');
  const hits = [];
  for (let i = 0; i + p.length <= toks.length; i++) {
    if (p.every((w, j) => toks[i + j] === w)) hits.push(i);
  }
  return hits;
}

export const hasPhrase = (toks, phrase) => findPhrase(toks, phrase).length > 0;

/** First 90 characters, cut at a word boundary. */
export function shortSummary(text, max = 90) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  return (at > 40 ? cut.slice(0, at) : t.slice(0, max)).replace(/[\s,.;:]+$/, '') + '…';
}
