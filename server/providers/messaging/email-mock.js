// Body: { from, subject?, text, messageId? }, close to what email-to-webhook services post.
import { invalid, cleanText } from './format.js';

export const emailMock = {
  verify: () => true,

  parseInbound(body) {
    const { from, subject, text, messageId } = body ?? {};
    if (typeof from !== 'string' || !from.includes('@')) throw invalid('from must be an email address');
    const words = [subject, text].filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim());
    if (!words.length) throw invalid('The email is empty');
    return [{ channel: 'email', from: from.trim(), text: cleanText(words.join('\n\n')), externalId: messageId ? String(messageId) : null }];
  },

  send: async () => 'simulated',
};
