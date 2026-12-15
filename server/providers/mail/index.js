/**
 * Email to the reviewer (alerts and "done" messages). One function:
 *
 *   send({ to, subject, text }) -> Promise<'simulated' | 'sent'>, throws when sending fails
 *
 * Real email needs both REVIEWER_EMAIL and SMTP_URL. Otherwise it is simulated.
 */
import { mockMail } from './mock.js';
import { makeSmtpMail } from './smtp.js';

export function createMail(config) {
  return config.reviewerEmail && config.smtpUrl ? makeSmtpMail(config) : mockMail;
}
