/**
 * Channel contract. One object per channel a tenant can write on:
 *
 *   verify(req, rawBody) -> boolean: is this webhook call genuine?
 *   parseInbound(body)   -> [{ channel, from, text, externalId: string|null }]
 *                           Empty when there is nothing to handle (a photo, a delivery update).
 *                           Throws an Error with code 'invalid_payload' when the body is not this channel's format.
 *   send({ to, subject, text }) -> Promise<'simulated' | 'sent'>, throws when sending fails
 *
 * The mocks parse the real formats; only verify and send are simulated. To go
 * live, add whatsapp-cloud.js (checks X-Hub-Signature-256, sends through Meta's
 * API, reuses whatsapp-format.js) and swap one line here.
 */
import { whatsappMock } from './whatsapp-mock.js';
import { emailMock } from './email-mock.js';

export function createMessaging() {
  return { whatsapp: whatsappMock, email: emailMock };
}
