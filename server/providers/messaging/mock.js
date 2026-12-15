// Accepts a simple JSON payload: { channel?, from, text, receivedAt?, externalId? }.
const invalid = (message) => Object.assign(new Error(message), { code: 'invalid_payload' });

export const mockMessaging = {
  name: 'mock',

  verify() {
    return true;
  },

  parseInbound(body) {
    const { channel = 'whatsapp', from, text, receivedAt, externalId = null } = body ?? {};
    if (!['whatsapp', 'email'].includes(channel)) throw invalid('channel must be whatsapp or email');
    if (typeof from !== 'string' || !from.trim()) throw invalid('from is required');
    if (typeof text !== 'string' || !text.trim()) throw invalid('text is required');
    if (text.length > 4000) throw invalid('text must be at most 4000 characters');
    let at = null; // null: the app stamps the time it received the message
    if (receivedAt !== undefined) {
      const d = new Date(receivedAt);
      if (Number.isNaN(d.getTime()) || d > new Date()) throw invalid('receivedAt must be a past ISO time');
      at = d.toISOString();
    }
    return { channel, from: from.trim(), text: text.trim(), receivedAt: at, externalId };
  },
};
