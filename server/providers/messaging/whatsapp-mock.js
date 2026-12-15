import { parseWhatsApp } from './whatsapp-format.js';

export const whatsappMock = {
  verify: () => true,
  parseInbound: parseWhatsApp,
  send: async () => 'simulated',
};
