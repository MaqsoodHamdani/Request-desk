// Builds the webhook bodies a real channel would send. Used by the simulator and the tests.
export const newMessageId = (channel) => `${channel === 'whatsapp' ? 'wamid.' : 'email-'}${crypto.randomUUID()}`;

/** type: 'image', 'audio' and so on for an attachment; `text` is then its caption. */
export function buildPayload({ channel, from, text, type = 'text', id }) {
  if (channel === 'email') return { from, text, messageId: id };
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'demo',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          messages: [{
            from: from.replace(/\D/g, ''),
            id,
            timestamp: String(Math.floor(Date.now() / 1000)),
            type,
            [type]: type === 'text' ? { body: text } : { id: 'media-demo', ...(text && { caption: text }) },
          }],
        },
      }],
    }],
  };
}
