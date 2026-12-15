/**
 * Messaging contract (incoming messages only; the PRD has no outgoing messages).
 *
 *   name                     -> the :provider segment in POST /api/inbound/:provider
 *   verify(req, rawBody)     -> boolean: webhook signature check (the mock always passes)
 *   parseInbound(body)       -> { channel: 'whatsapp'|'email', from, text, receivedAt (ISO or null), externalId }
 *                               or throws an Error with code 'invalid_payload'
 *
 * Later: whatsapp.js (Meta Cloud API, verifies X-Hub-Signature-256) and email.js
 * (parsed-email webhook). Each is one file plus one line below.
 */
import { mockMessaging } from './mock.js';

export function createMessaging(config) {
  switch (config.messagingProvider) {
    default: return mockMessaging;
  }
}
