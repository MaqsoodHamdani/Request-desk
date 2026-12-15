// Every outgoing message is saved first and sent afterwards, so a mail problem
// can never undo the work that caused the message.
export function makeOutbox({ repos, messaging, mail, config, clock }) {
  function add({ requestId, kind, channel, recipient, subject = null, body }) {
    return repos.outbox.insert({ requestId, kind, channel, recipient, subject, body, status: 'pending', createdAt: clock.now().toISOString() });
  }

  /** An email to the reviewer. Without an address it is still saved, so the Outbox shows it. */
  const toReviewer = ({ requestId, kind, subject, body }) =>
    add({ requestId, kind, channel: 'email', recipient: config.reviewerEmail || 'Reviewer (REVIEWER_EMAIL not set)', subject, body });

  async function sendPending() {
    for (const m of repos.outbox.pending()) {
      const message = { to: m.recipient, subject: m.subject, text: m.body };
      try {
        const status = m.kind === 'reply' ? await messaging[m.channel].send(message) : await mail.send(message);
        repos.outbox.update(m.id, { status });
      } catch (err) {
        console.error(`Could not send outbox message ${m.id}:`, err.message);
        repos.outbox.update(m.id, { status: 'failed', error: String(err.message).slice(0, 300) });
      }
    }
  }

  // One run at a time, so a message is never picked up twice.
  let running = Promise.resolve();
  const flush = () => (running = running.then(sendPending).catch((err) => console.error('Outbox:', err)));

  return { add, toReviewer, flush, list: () => repos.outbox.list(100) };
}
