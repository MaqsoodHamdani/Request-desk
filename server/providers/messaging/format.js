// Shared by every channel parser.
const MAX_TEXT = 20_000; // a WhatsApp message has at most 4,096 characters, an email can be far longer

export const invalid = (message) => Object.assign(new Error(message), { code: 'invalid_payload' });

/** A long message is shortened, never refused: losing a tenant's message is worse. */
export function cleanText(text) {
  const t = text.trim();
  return t.length <= MAX_TEXT ? t : `${t.slice(0, MAX_TEXT - 22).trimEnd()} [message shortened]`;
}
