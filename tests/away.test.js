import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { ANA, CARMEN, JAVIER, startApp } from './helpers.js';

let app;
beforeEach(async () => { app = await startApp(); });
afterEach(() => app.close());

const send = (method, path, body, staff = ANA) => app.call(method, path, { body, staff });
const away = (who, coverId, backOn = '2026-12-17', staff = who) => send('POST', `/api/staff/${who}/away`, { coverId, backAt: `${backOn}T00:00:00.000Z` }, staff);
const skipDay = () => send('POST', '/api/demo/skip', { hours: 24 });
const staffOf = async (id) => (await app.call('GET', '/api/staff')).body.find((s) => s.id === id);
const setPeople = (ref, main, backup) => app.db.prepare('UPDATE properties SET main_staff_id = ?, backup_staff_id = ? WHERE ref = ?').run(main, backup, ref);
const missed = async (staff) => (await send('GET', '/api/missed', undefined, staff)).body;

describe('marking someone as away', () => {
  test('a colleague covers until the first day back, then it ends by itself', async () => {
    assert.equal((await away(ANA, JAVIER)).status, 200);
    assert.deepEqual((await staffOf(ANA)).away, { backAt: '2026-12-17T00:00:00.000Z', cover: { id: JAVIER, name: 'Javier Ruiz' } });
    assert.deepEqual((await staffOf(JAVIER)).covers, [{ id: ANA, name: 'Ana Costa' }]);
    await skipDay();
    assert.ok((await staffOf(ANA)).away);
    await skipDay();
    assert.equal((await staffOf(ANA)).away, null);
    assert.deepEqual((await staffOf(JAVIER)).covers, []);
  });

  test('only the person or a lead may do it, and the input is checked', async () => {
    assert.equal((await away(ANA, JAVIER, '2026-12-17', JAVIER)).status, 403);
    assert.equal((await away(ANA, JAVIER, '2026-12-17', CARMEN)).status, 200);
    assert.equal((await send('DELETE', `/api/staff/${ANA}/away`, undefined, JAVIER)).status, 403);
    for (const [cover, day] of [[JAVIER, '2026-12-15'], [JAVIER, '2026-13-45'], [JAVIER, '2028-01-01'], [JAVIER, 'soon'], [ANA, '2026-12-17'], [99, '2026-12-17'], [null, '2026-12-17']]) {
      assert.equal((await away(ANA, cover, day)).status, 400, `${cover} ${day}`);
    }
    assert.equal((await away(99, JAVIER, '2026-12-17', CARMEN)).status, 404);
  });

  test('a cover who leaves too has a cover, and nobody covers in a circle', async () => {
    await away(ANA, JAVIER);
    assert.match((await away(JAVIER, ANA)).body.error.message, /Ana Costa is away too/);
    await away(JAVIER, CARMEN);
    assert.equal((await staffOf(ANA)).away.cover.id, CARMEN);
    assert.deepEqual((await staffOf(CARMEN)).covers.map((s) => s.id), [ANA, JAVIER]);
  });

  test('changing the dates keeps one absence, and coming back early ends it', async () => {
    await away(ANA, JAVIER);
    await away(ANA, CARMEN, '2026-12-20');
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM absences').get().n, 1);
    assert.equal((await staffOf(ANA)).away.cover.id, CARMEN);
    await send('DELETE', `/api/staff/${ANA}/away`);
    assert.equal((await staffOf(ANA)).away, null);
    assert.equal((await send('DELETE', `/api/staff/${ANA}/away`)).status, 400);
  });
});

describe('work while someone is away', () => {
  test('a new message at their property becomes theirs; at other times it stays unassigned', async () => {
    setPeople('LIS-022', ANA, null);
    const tell = async (text) => app.detail((await app.inbound({ from: app.db.prepare("SELECT t.phone FROM tenants t JOIN properties p ON p.id = t.property_id WHERE p.ref = 'LIS-022'").get().phone, text })).body.requestId);
    assert.equal((await tell('The kitchen tap drips')).assignee, null);
    await away(ANA, JAVIER);
    const r = await tell('A window does not close');
    assert.equal(r.assignee.id, ANA);
    assert.ok(r.activity.some((a) => a.type === 'assigned' && a.reason === 'Away, so Javier Ruiz covers'));
  });

  test('the cover may reassign their requests, others may not', async () => {
    const mine = (await app.queue()).items.find((i) => i.assignee?.id === ANA);
    const take = (staff) => send('PATCH', `/api/requests/${mine.id}`, { assigneeId: staff }, staff);
    assert.equal((await take(JAVIER)).status, 403);
    await away(ANA, JAVIER);
    assert.equal((await take(JAVIER)).status, 200);
  });

  /** A decision about a request at OPO-034. With an owner rule, the main person or backup records the owner's answer. */
  async function askMain(staff, main, backup, action = 'owner') {
    setPeople('OPO-034', main, backup);
    app.db.prepare("UPDATE rules SET removed_at = '2026-01-01' WHERE type = 'exception'").run();
    await send('POST', '/api/rules', { type: 'exception', action }, CARMEN);
    const id = Number(app.db.prepare("INSERT INTO requests (property_id, channel, raw_text, summary, category, category_source, level, level_source, base_score, received_at) VALUES (?, 'phone', 'x', 'x', 'general', 'staff', 'normal', 'staff', 0, '2026-12-15T09:00:00.000Z')").run(app.propertyId('OPO-034')).lastInsertRowid);
    await app.own(id, staff);
    return (await send('POST', `/api/requests/${id}/decisions`, { type: 'exception', question: 'May they paint the wall?' }, staff)).body;
  }
  const waiting = async (id) => (await app.call('GET', '/api/decisions')).body.waiting.find((d) => d.id === id);
  const answer = (id, staff, rule) => send('POST', `/api/decisions/${id}/answer`, { answer: 'approved', reason: 'Fine by me', rule }, staff);

  test('the owner\'s answer for someone away is recorded by the cover', async () => {
    const d = await askMain(CARMEN, ANA, null);
    assert.deepEqual(d.sentTo.map((s) => s.id), [ANA]);
    assert.equal((await answer(d.id, JAVIER)).status, 403);
    await away(ANA, JAVIER);
    assert.deepEqual((await waiting(d.id)).sentTo, [{ id: JAVIER, name: 'Javier Ruiz', for: 'Ana Costa' }]);
    const done = await answer(d.id, JAVIER);
    assert.deepEqual([done.status, done.body.answeredAs], [200, 'owner']);
  });

  test('a backup who also covers is asked once, as the backup', async () => {
    const d = await askMain(CARMEN, ANA, JAVIER);
    await away(ANA, JAVIER);
    assert.deepEqual((await waiting(d.id)).sentTo, [{ id: JAVIER, name: 'Javier Ruiz' }]);
  });

  test('covering never lets someone answer their own question', async () => {
    const d = await askMain(JAVIER, ANA, null, 'lead');
    await away(ANA, JAVIER);
    assert.deepEqual((await waiting(d.id)).sentTo.map((s) => s.id), [CARMEN]);
    assert.equal((await answer(d.id, JAVIER)).status, 403);
    await away(CARMEN, JAVIER);
    assert.deepEqual((await waiting(d.id)).sentTo.map((s) => s.id), [CARMEN]);
    assert.equal((await answer(d.id, JAVIER)).status, 403);
  });

  test('the lead\'s cover answers for the lead, but can\'t make rules', async () => {
    const d = await askMain(ANA, null, null, 'lead');
    assert.deepEqual(d.sentTo.map((s) => s.id), [CARMEN]);
    await away(CARMEN, JAVIER);
    assert.equal((await answer(d.id, JAVIER, { type: 'exception', action: 'lead' })).status, 403);
    assert.ok(await waiting(d.id));
    const done = await answer(d.id, JAVIER);
    assert.deepEqual([done.status, done.body.answeredAs], [200, 'lead']);
  });

  test('the cover may withdraw what they asked', async () => {
    const d = await askMain(ANA, CARMEN, null);
    const withdraw = () => send('POST', `/api/decisions/${d.id}/withdraw`, {}, JAVIER);
    assert.equal((await withdraw()).status, 403);
    await away(ANA, JAVIER);
    assert.equal((await withdraw()).status, 200);
  });
});

test('on return: what others did, once per request, until it is read', async () => {
  const [first, second] = (await app.queue()).items.filter((i) => i.assignee?.id === ANA && !i.waitingDecision);
  await away(ANA, JAVIER);
  assert.equal(await missed(ANA), null);
  await skipDay();
  await send('PATCH', `/api/requests/${first.id}`, { status: 'in_progress' }, JAVIER);
  await send('POST', `/api/requests/${first.id}/close`, { note: 'Changed the washer' }, JAVIER);
  await send('PATCH', `/api/requests/${second.id}`, { contractorId: 1 }, ANA);
  await skipDay();
  const m = await missed(ANA);
  assert.deepEqual([m.cover.name, m.finished, m.arrived], ['Javier Ruiz', 1, 0]);
  assert.deepEqual(m.changes.map((c) => [c.request.id, c.type, c.reason, c.actorName]), [[first.id, 'closed', 'Changed the washer', 'Javier Ruiz']]);
  assert.equal(await missed(JAVIER), null);
  await send('POST', '/api/missed/seen', {});
  assert.equal(await missed(ANA), null);
});

test('a demo reset brings everyone back', async () => {
  await away(ANA, JAVIER);
  assert.equal((await send('POST', '/api/demo/reset', {})).status < 300, true);
  assert.equal((await staffOf(ANA)).away, null);
});
