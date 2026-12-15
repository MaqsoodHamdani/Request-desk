// WhatsApp Cloud API webhook body:
//   { object, entry: [{ changes: [{ value: { messages: [{ from, id, type, text: { body } }] } }] }] }
// One call can carry several messages. Delivery updates have `statuses` and no `messages`.
import { invalid, cleanText } from './format.js';

export function parseWhatsApp(body) {
  if (body?.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) {
    throw invalid('This is not a WhatsApp webhook message');
  }
  const messages = body.entry
    .flatMap((e) => (Array.isArray(e?.changes) ? e.changes : []))
    .flatMap((c) => (Array.isArray(c?.value?.messages) ? c.value.messages : []));

  // ponytail: photos and voice notes are skipped; store them when the live channel is added.
  return messages
    .filter((m) => m?.type === 'text' && typeof m.text?.body === 'string' && m.text.body.trim())
    .map((m) => {
      const digits = String(m.from ?? '').replace(/\D/g, '');
      if (!digits) throw invalid('The WhatsApp message has no sender');
      return { channel: 'whatsapp', from: `+${digits}`, text: cleanText(m.text.body), externalId: m.id ? String(m.id) : null };
    });
}
