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
 * Where a pattern matches, as the index of its first group. A pattern is groups joined by " + "; all of them must
 * appear close together, in any order. A group lists choices with "|"; "*" at the end of a word matches any ending.
 * "rebent* + cano|tubo" matches "o cano rebentou" and "rebentou um cano".
 */
export function findNear(toks, pattern, span = 8) {
  const [first, ...rest] = pattern.split(' + ').map((group) => group.split('|').flatMap((choice) => {
    const words = choice.split(' ');
    const hits = [];
    for (let i = 0; i + words.length <= toks.length; i++) {
      if (words.every((w, j) => (w.endsWith('*') ? toks[i + j].startsWith(w.slice(0, -1)) : toks[i + j] === w))) hits.push(i);
    }
    return hits;
  }));
  return first.filter((i) => rest.every((group) => group.some((j) => Math.abs(i - j) <= span)));
}

export const hasNear = (toks, pattern) => findNear(toks, pattern).length > 0;

/** For AI: the tenant's name, email addresses and phone numbers are taken out. @param {string|null} name */
export function withoutPersonalData(text, name = null) {
  const parts = (name ?? '').split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/[^\p{L}]/gu, '')).filter(Boolean);
  const out = String(text).replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]').replace(/\+?\d(?:[\s.-]?\d){8,}/g, '[phone]');
  return parts.length ? out.replace(new RegExp(`(?<!\\p{L})(?:${parts.join('|')})(?!\\p{L})`, 'giu'), '[tenant]').replace(/\[tenant\](?:\s+\[tenant\])+/g, '[tenant]') : out;
}

/** First 90 characters, cut at a word boundary. */
export function shortSummary(text, max = 90) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  return (at > 40 ? cut.slice(0, at) : t.slice(0, max)).replace(/[\s,.;:]+$/, '') + '…';
}
