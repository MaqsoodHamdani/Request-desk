import { createServer } from 'node:http';
import { openDb } from '../server/db/connection.js';
import { seed } from '../server/db/seed.js';
import { createApp } from '../server/app.js';
import { noneLlm } from '../server/providers/llm/none.js';
import { mockMessaging } from '../server/providers/messaging/mock.js';

// A fixed Tuesday morning, so waiting times and due dates are the same on every run.
export const NOW = new Date('2026-12-15T10:00:00.000Z');
export const ANA = 1, JAVIER = 2, CARMEN = 3;

/** A seeded in-memory app on a random port. */
export async function startApp({ llm = noneLlm, config = {} } = {}) {
  const db = openDb(':memory:');
  await seed(db, NOW);
  const handle = createApp({
    db, llm, messaging: mockMessaging, clock: () => NOW,
    config: { demoMode: true, llmTimeoutMs: 5000, ...config },
  });
  const server = createServer(handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { body, staff, raw } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (staff) headers['x-staff-id'] = String(staff);
    const res = await fetch(base + path, { method, headers, body: raw ?? (body && JSON.stringify(body)) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  const queue = async (q = '') => (await call('GET', `/api/requests${q}`)).body;
  const find = async (ref, q = '') => (await queue(q)).items.find((i) => i.property?.ref === ref);
  const propertyId = (ref) => db.prepare('SELECT id FROM properties WHERE ref = ?').get(ref).id;

  return { db, call, queue, find, propertyId, close: () => new Promise((r) => server.close(r)) };
}
