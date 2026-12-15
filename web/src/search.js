// How every list is searched. All words must be found, in any order and in any field.
// A row is { id, seen: [text shown in the table], more: [{ label, text } that is searched but not shown] }.
// ponytail: runs in the browser on lists that are already loaded, about 0.2 s for 5,000 requests. Beyond that, move it to SQLite full-text search.
const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const split = (s) => (plain(s).match(/\p{L}+|\p{N}+[ºª]?/gu) ?? []); // LIS-014, lis014 and "lis 014" are the same
const PHONE = /(\+?\d[\d\s-]{7,}\d)/; // on its own or inside a note
const digits = (s) => s.replace(/\D/g, '');

export function readQuery(text) {
  const q = String(text ?? '').trim();
  const number = q.match(/^#\s*(\d+)$/)?.[1];
  if (number) return { number, words: [], phone: null };
  const phone = /^[+\d\s().-]+$/.test(q) ? digits(q).replace(/^00/, '') : '';
  return { number: null, words: split(q), phone: phone.length >= 4 ? phone : null };
}

// Splitting on PHONE puts the numbers at the odd places.
const hasPhone = (text, phone) => Boolean(phone) && String(text ?? '').split(PHONE).some((s, i) => i % 2 && digits(s).includes(phone));
const hasWord = (text, word) => (/^\d{4,}$/.test(word) && hasPhone(text, word))
  || String(text ?? '').split(PHONE).some((s, i) => !(i % 2) && split(s).some((w) => w.startsWith(word)));
const texts = (row) => [...row.seen, ...row.more.map((m) => m.text)];

export function matches(row, { number, words, phone }) {
  if (number) return String(row.id) === number;
  const all = texts(row);
  return words.every((w) => w === String(row.id) || all.some((t) => hasWord(t, w))) || all.some((t) => hasPhone(t, phone));
}

/** The first match that the table does not show, so nobody wonders why a row is listed. */
export function foundIn(row, { words, phone }) {
  const hidden = words.filter((w) => w !== String(row.id) && !row.seen.some((t) => hasWord(t, w)));
  if (!hidden.length || row.seen.some((t) => hasPhone(t, phone))) return undefined;
  return row.more.find((m) => hasPhone(m.text, phone) || hidden.some((w) => hasWord(m.text, w)));
}

const inWord = (c) => /[\p{L}\p{N}]/u.test(c ?? ' ');

/** The text in parts, [text, matched], for marking what was found. */
export function pieces(text, { words, phone }) {
  const out = [];
  const add = (s, on) => { if (out.at(-1)?.[1] === on) out.at(-1)[0] += s; else if (s) out.push([s, on]); };
  String(text ?? '').normalize('NFC').split(PHONE).forEach((part, i) => {
    if (i % 2) add(part, [phone, ...words].some((w) => /^\d{4,}$/.test(w ?? '') && hasPhone(part, w)));
    else markWords(part, words, add);
  });
  return out;
}

function markWords(value, words, add) {
  const chars = [...value], folded = chars.map((c) => plain(c)[0] ?? ' ').join(''); // one for one, so positions agree
  for (let i = 0; i < chars.length;) {
    const starts = !inWord(chars[i - 1]) || (/\d/.test(chars[i]) !== /\d/.test(chars[i - 1]));
    const length = starts ? Math.max(0, ...words.filter((w) => folded.startsWith(w, i)).map((w) => w.length)) : 0;
    add(chars.slice(i, i + (length || 1)).join(''), length > 0);
    i += length || 1;
  }
}

/** A long text from just before the first match. */
export function snippet(text, query) {
  const parts = pieces(text, query);
  const before = parts.length > 1 && !parts[0][1] ? parts[0][0] : '';
  if (before.length <= 16) return text;
  return `…${before.slice(-14).replace(/^\S*\s/, '')}${parts.slice(1).map(([s]) => s).join('')}`;
}
