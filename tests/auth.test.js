import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.js';

/** A plain browser: keeps the cookie it is given, and nothing else. */
function browser(base) {
  let cookie = '';
  async function call(method, path, body) {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...(cookie && { cookie }) }, body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: set };
  }
  return { call, get cookie() { return cookie; }, set cookie(c) { cookie = c; } };
}

describe('signing in', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('the right password sets an httpOnly cookie and /api/me returns the person', async () => {
    const b = browser(app.base);
    const r = await b.call('POST', '/api/login', { email: 'Ana@desk.test ', password: 'demo' });
    assert.equal(r.status, 200);
    assert.match(r.setCookie, /^session=[\w-]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=43200$/);
    const me = await b.call('GET', '/api/me');
    assert.equal(me.status, 200);
    assert.deepEqual({ name: me.body.name, role: me.body.role, email: me.body.email }, { name: 'Ana Costa', role: 'coordinator', email: 'ana@desk.test' });
  });

  test('behind HTTPS (a host such as Vercel) the cookie is also Secure, when signing in and out', async () => {
    const over = (path, body) => fetch(app.base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' }, body: JSON.stringify(body) });
    assert.match((await over('/api/login', { email: 'ana@desk.test', password: 'demo' })).headers.get('set-cookie'), /; Secure$/);
    assert.match((await over('/api/logout', {})).headers.get('set-cookie'), /; Secure$/);
  });

  test('only a hash of the token is stored', async () => {
    const b = browser(app.base);
    await b.call('POST', '/api/login', { email: 'javier@desk.test', password: 'demo' });
    const token = b.cookie.split('=')[1];
    const rows = app.db.prepare('SELECT token_hash FROM sessions').all().map((s) => s.token_hash);
    assert.ok(rows.length > 0 && !rows.includes(token));
  });

  test('a wrong password gives 401, and after 5 the 6th try waits even with the right one', async () => {
    const b = browser(app.base);
    for (let i = 0; i < 5; i++) {
      const r = await b.call('POST', '/api/login', { email: 'javier@desk.test', password: 'nope' });
      assert.equal(r.status, 401);
      assert.equal(r.body.error.message, 'Email or password is wrong');
    }
    const sixth = await b.call('POST', '/api/login', { email: 'javier@desk.test', password: 'demo' });
    assert.equal(sixth.status, 429);
    assert.equal(sixth.body.error.message, 'Too many tries. Wait a minute and try again');
  });

  test('an unknown email gives the same answer as a wrong password', async () => {
    const r = await browser(app.base).call('POST', '/api/login', { email: 'nobody@desk.test', password: 'demo' });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.message, 'Email or password is wrong');
  });

  test('signing out ends the session, also for the old cookie', async () => {
    const b = browser(app.base);
    await b.call('POST', '/api/login', { email: 'carmen@desk.test', password: 'demo' });
    const old = b.cookie;
    const out = await b.call('POST', '/api/logout');
    assert.match(out.setCookie, /Max-Age=0/);
    b.cookie = old;
    assert.equal((await b.call('GET', '/api/me')).status, 401);
  });

  test('resetting the demo and skipping a day keep you signed in', async () => {
    const b = browser(app.base);
    await b.call('POST', '/api/login', { email: 'carmen@desk.test', password: 'demo' });
    assert.equal((await b.call('POST', '/api/demo/skip', { hours: 24 })).status, 204);
    assert.equal((await b.call('GET', '/api/me')).status, 200);
    assert.equal((await b.call('POST', '/api/demo/reset')).status, 204);
    assert.equal((await b.call('GET', '/api/me')).status, 200);
  });

  test('without a session reads are refused too; health, changes and login stay open', async () => {
    const b = browser(app.base);
    assert.equal((await b.call('GET', '/api/requests')).status, 401);
    assert.equal((await b.call('GET', '/api/me')).status, 401);
    assert.equal((await b.call('GET', '/api/health')).status, 200);
    assert.equal((await b.call('GET', '/api/changes')).status, 200);
  });

  test('the old X-Staff-Id header no longer works', async () => {
    const res = await fetch(`${app.base}/api/requests`, { headers: { 'x-staff-id': '3' } });
    assert.equal(res.status, 401);
  });
});

describe('signing in: hardening', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('a change sent as a plain form, not JSON, is refused even with a valid cookie', async () => {
    const b = browser(app.base);
    await b.call('POST', '/api/login', { email: 'carmen@desk.test', password: 'demo' });
    // What a page on another localhost port could send: a form post carries the cookie but can't set JSON.
    const res = await fetch(`${app.base}/api/alerts/clear`, { method: 'POST', headers: { cookie: b.cookie, 'content-type': 'text/plain' }, body: '{"ids":[1]}' });
    assert.equal(res.status, 415);
    assert.equal((await res.json()).error.message, 'Send the request as JSON');
    // The webhook is called by WhatsApp and email services, not browsers: it checks its signature instead.
    assert.equal((await b.call('POST', '/api/alerts/clear', { ids: [] })).status, 200);
  });
});

describe('sessions end after 12 hours of real time', () => {
  test('a session works until 12 hours have passed, then not', async () => {
    const { openDb } = await import('../server/db/connection.js');
    const { seed } = await import('../server/db/seed.js');
    const { makeRepos } = await import('../server/db/repos.js');
    const { makeAuth } = await import('../server/services/auth.js');
    const db = openDb(':memory:');
    await seed(db, new Date('2026-12-15T10:00:00Z'));
    let now = 1_000_000;
    const auth = makeAuth({ repos: makeRepos(db), password: 'demo', nowMs: () => now });
    const { token } = auth.login('ana@desk.test', 'demo');
    now += 12 * 3600_000 - 1;
    assert.equal(auth.staffFor(token)?.name, 'Ana Costa');
    now += 1;
    assert.equal(auth.staffFor(token), null);
  });
});
