// WhatsApp Cloud API webhook body:
//   { object, entry: [{ changes: [{ value: { messages: [{ from, id, type, text: { body } }] } }] }] }
// One call can carry several messages. Delivery updates have `statuses` and no `messages`.
import { invalid, cleanText } from './format.js';

// The app can't look at these, so it says that they are there. Reactions, stickers and the like are ignored.
const ATTACHMENTS = { image: 'Photo', video: 'Video', audio: 'Voice message', document: 'Document', location: 'Location' };

/** @returns {{text: string, unread?: true} | null} unread: there are no words to rank it by */
function read(m) {
  const what = ATTACHMENTS[m?.type];
  const words = m?.type === 'text' ? m.text?.body : m?.[m?.type]?.caption;
  const text = typeof words === 'string' ? words.trim() : '';
  if (!what) return text ? { text: cleanText(text) } : null;
  return text ? { text: `${cleanText(text)}\n\n(${what} attached. Open WhatsApp to see it.)` } : { text: `${what} without text. Open WhatsApp to see it.`, unread: true };
}

export function parseWhatsApp(body) {
  if (body?.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) {
    throw invalid('This is not a WhatsApp webhook message');
  }
  const messages = body.entry
    .flatMap((e) => (Array.isArray(e?.changes) ? e.changes : []))
    .flatMap((c) => (Array.isArray(c?.value?.messages) ? c.value.messages : []));

  // ponytail: the photo or voice note itself is not stored; download it when the live channel is added.
  const readable = messages.map((m) => ({ ...read(m), digits: String(m?.from ?? '').replace(/\D/g, ''), id: m?.id })).filter((m) => m.text);
  const good = readable.filter((m) => m.digits);
  // One broken message must not make the sender repeat, and us refuse, the good ones that came with it.
  if (readable.length && !good.length) throw invalid('The WhatsApp message has no sender');
  return good.map((m) => ({
    channel: 'whatsapp', from: `+${m.digits}`, text: m.text, externalId: m.id ? String(m.id) : null, ...(m.unread && { unread: true }),
  }));
}
