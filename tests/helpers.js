import { createServer } from 'node:http';
import { openDb } from '../server/db/connection.js';
import { seed } from '../server/db/seed.js';
import { createApp } from '../server/app.js';
import { noneLlm } from '../server/providers/llm/none.js';
import { createMessaging } from '../server/providers/messaging/index.js';
import { mockMail } from '../server/providers/mail/mock.js';
import { buildPayload, newMessageId } from '../web/src/payloads.js';

// A fixed Tuesday morning, so waiting times and due dates are the same on every run.
export const NOW = new Date('2026-12-15T10:00:00.000Z');
export const ANA = 1, JAVIER = 2, CARMEN = 3;
const EMAILS = { [ANA]: 'ana@desk.test', [JAVIER]: 'javier@desk.test', [CARMEN]: 'carmen@desk.test' };

/** A seeded in-memory app on a random port. */
export async function startApp({ llm = noneLlm, mail = mockMail, config = {} } = {}) {
  const db = openDb(':memory:');
  await seed(db, NOW);
  const handle = createApp({
    db, llm, mail, messaging: createMessaging(), now: () => NOW,
    config: { demoMode: true, llmTimeoutMs: 5000, reviewerEmail: '', ...config },
  });
  const server = createServer(handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  // Everyone signs in once. A read with no person given is the team lead's, who sees everything;
  // a change with no person given is sent signed out.
  const cookies = {};
  for (const [id, email] of Object.entries(EMAILS)) {
    const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'demo' }) });
    cookies[id] = res.headers.get('set-cookie').split(';')[0];
  }

  async function call(method, path, { body, staff = method === 'GET' ? CARMEN : null, raw } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (cookies[staff]) headers.cookie = cookies[staff];
    const res = await fetch(base + path, { method, headers, body: raw ?? (body && JSON.stringify(body)) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  /** Sends a message the way the simulator does. Returns { status, body: { requestId, repeated } }. */
  async function inbound({ channel = 'whatsapp', from, text, type, id = newMessageId(channel) }) {
    const r = await call('POST', `/api/inbound/${channel}`, { body: buildPayload({ channel, from, text, type, id }) });
    return { status: r.status, body: r.body.results?.[0] ?? r.body };
  }
  const detail = async (id) => (await call('GET', `/api/requests/${id}`)).body;

  const queue = async (q = '') => (await call('GET', `/api/requests${q}`)).body;
  const find = async (ref, q = '') => (await queue(q)).items.find((i) => i.property?.ref === ref);
  const propertyId = (ref) => db.prepare('SELECT id FROM properties WHERE ref = ?').get(ref).id;
  /** Work starts with an owner: whoever acts takes a request nobody has first, as the app asks them to. */
  const own = async (id, staff) => { if (staff && !(await detail(id)).assignee) await call('PATCH', `/api/requests/${id}`, { body: { assigneeId: staff }, staff }); };

  return { base, db, call, inbound, detail, handle, queue, find, propertyId, own, close: () => new Promise((r) => server.close(r)) };
}
