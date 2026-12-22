import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ANA, JAVIER, CARMEN } from './helpers.js';

// Seed: Javier has MAD-019 (in progress), VAL-004 and MAD-024 (on hold). Ana has OPO-012 and others.
// LIS-014, OPO-031, LIS-007, MAD-007 are New and nobody's.
describe('who sees and changes a request', () => {
  let app;
  const idOf = async (ref) => (await app.find(ref)).id;
  const assign = (id, staffId) => app.db.prepare('UPDATE requests SET assignee_id = ? WHERE id = ?').run(staffId, id);
  const all = async (staff) => (await app.call('GET', '/api/requests?status=all', { staff })).body;
  const patch = (id, body, staff) => app.call('PATCH', `/api/requests/${id}`, { body, staff });
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('an employee lists only their own, unassigned and covered requests; the lead lists all', async () => {
    const ana = await all(ANA);
    assert.ok(ana.items.length > 0);
    assert.ok(ana.items.every((i) => !i.assignee || i.assignee.id === ANA), 'nothing of Javier or Carmen');
    assert.ok(ana.items.some((i) => !i.assignee), 'unassigned ones are there to take');
    const carmen = await all(CARMEN);
    assert.ok(carmen.items.some((i) => i.assignee?.id === JAVIER));
    // Counts follow the list, so the dashboard numbers match.
    assert.equal(ana.counts.open, ana.items.filter((i) => i.status !== 'closed').length);
  });

  test("a colleague's New request does not exist for an employee", async () => {
    const id = await idOf('LIS-014');
    assign(id, JAVIER);
    assert.equal((await app.call('GET', `/api/requests/${id}`, { staff: ANA })).status, 404);
    assert.equal((await patch(id, { status: 'in_progress' }, ANA)).status, 404);
    assert.equal((await app.call('GET', `/api/requests/${id}`, { staff: JAVIER })).body.access, 'change');
    assign(id, null);
  });

  test("a colleague's in-progress, on-hold and closed requests are read only", async () => {
    const closed = app.db.prepare("SELECT id FROM requests WHERE status = 'closed' AND assignee_id = ? LIMIT 1").get(JAVIER).id;
    for (const id of [await idOf('MAD-019'), await idOf('VAL-004'), closed]) {
      const r = await app.call('GET', `/api/requests/${id}`, { staff: ANA });
      assert.equal(r.status, 200);
      assert.equal(r.body.access, 'read');
      assert.equal((await patch(id, { contractorId: 6 }, ANA)).status, 403);
      assert.equal((await app.call('POST', `/api/requests/${id}/level`, { body: { level: 'low', reason: 'Not urgent at all' }, staff: ANA })).status, 403);
      assert.equal((await app.call('GET', `/api/requests/${id}`, { staff: CARMEN })).body.access, 'change');
    }
  });

  test('an employee takes an unassigned request and gives it back', async () => {
    const id = await idOf('OPO-031');
    assert.equal((await patch(id, { assigneeId: ANA }, ANA)).body.assignee.id, ANA);
    assert.equal((await patch(id, { assigneeId: null }, ANA)).body.assignee, null);
  });

  test("an employee can't assign to someone else, the lead can", async () => {
    const id = await idOf('MAD-007');
    const r = await patch(id, { assigneeId: JAVIER }, ANA);
    assert.equal(r.status, 403);
    assert.equal(r.body.error.message, 'Only the team lead can assign a request to someone else');
    assert.equal((await patch(id, { assigneeId: JAVIER }, CARMEN)).body.assignee.id, JAVIER);
    assign(id, null);
  });

  test('the property page shows a colleague\'s started work read only, never their New requests', async () => {
    const started = await app.find('MAD-019'); // Javier's, in progress
    const page = (await app.call('GET', `/api/properties/${started.property.id}`, { staff: ANA })).body;
    assert.ok(page.openRequests.some((r) => r.id === started.id));
    const fresh = await app.find('LIS-014');
    assign(fresh.id, JAVIER);
    const lis = (await app.call('GET', `/api/properties/${fresh.property.id}`, { staff: ANA })).body;
    assert.ok(!lis.openRequests.some((r) => r.id === fresh.id));
    assert.ok(!lis.log.some((e) => e.request?.id === fresh.id), 'nor in its log');
    assert.ok((await app.call('GET', `/api/properties/${fresh.property.id}`, { staff: CARMEN })).body.openRequests.some((r) => r.id === fresh.id));
    // Past jobs are team knowledge: shared, also a colleague's.
    const jobs = async (staff) => (await app.call('GET', `/api/properties/${fresh.property.id}`, { staff })).body.tenants.map((t) => t.pastRequests.length);
    assert.deepEqual(await jobs(ANA), await jobs(CARMEN));
    assert.ok((await jobs(CARMEN)).some((n) => n > 0));
    assign(fresh.id, null);
  });

  test("decisions: an employee sees only those they asked or that are sent to them", async () => {
    const ana = (await app.call('GET', '/api/decisions', { staff: ANA })).body;
    const mine = (d) => d.askedBy.id === ANA || d.answeredBy?.id === ANA || d.sentTo.some((s) => s.id === ANA);
    assert.ok([...ana.waiting, ...ana.decided].every(mine));
    assert.ok(ana.waiting.length > 0);
    const carmen = (await app.call('GET', '/api/decisions', { staff: CARMEN })).body;
    assert.ok(carmen.waiting.some((d) => d.askedBy.id === JAVIER));
  });

  test('alerts, the bell count, the outbox and the team log follow the person', async () => {
    await app.call('POST', '/api/demo/skip', { body: { hours: 24 }, staff: CARMEN });
    const alerts = async (staff) => (await app.call('GET', '/api/alerts', { staff })).body.open;
    const javiers = (await alerts(CARMEN)).filter((a) => a.request.assignee?.id === JAVIER);
    assert.ok(javiers.length > 0, 'the lead sees alerts for every employee');
    const ana = await alerts(ANA);
    assert.ok(ana.length > 0 && ana.every((a) => !a.request.assignee || a.request.assignee.id === ANA));
    assert.equal((await app.call('GET', '/api/status', { staff: ANA })).body.openAlerts, ana.length);

    // Clearing an alert you can't see does nothing, even by its id.
    assert.deepEqual((await app.call('POST', '/api/alerts/clear', { body: { ids: [javiers[0].id] }, staff: ANA })).body, { cleared: 0 });

    const ids = new Set(javiers.map((a) => a.request.id));
    app.db.prepare("INSERT INTO outbox (request_id, kind, channel, recipient, body, status, created_at) VALUES (?, 'alert', 'email', 'r@example.com', 'Late', 'simulated', '2026-12-15T10:00:00Z')")
      .run(javiers[0].request.id); // these tests have no reviewer address, so nothing was emailed
    const outbox = (await app.call('GET', '/api/outbox', { staff: ANA })).body;
    assert.ok(!outbox.some((m) => ids.has(m.requestId)));
    assert.ok((await app.call('GET', '/api/outbox', { staff: CARMEN })).body.some((m) => ids.has(m.requestId)));
    const log = (await app.call('GET', '/api/activity', { staff: ANA })).body;
    assert.ok(log.length > 0 && log.every((e) => e.assigneeId == null || e.assigneeId === ANA));
    assert.ok((await app.call('GET', '/api/activity', { staff: CARMEN })).body.some((e) => e.assigneeId === JAVIER));
  });

  test("covering shows the colleague's requests and alerts until they are back", async () => {
    const backAt = new Date(Date.parse('2026-12-15T10:00:00Z') + 7 * 86400_000).toISOString();
    assert.equal((await app.call('POST', `/api/staff/${JAVIER}/away`, { body: { coverId: ANA, backAt }, staff: JAVIER })).status, 200);
    const has = async () => (await all(ANA)).items.some((i) => i.assignee?.id === JAVIER);
    assert.ok(await has());
    assert.ok((await app.call('GET', '/api/alerts', { staff: ANA })).body.open.some((a) => a.request.assignee?.id === JAVIER));
    await app.call('DELETE', `/api/staff/${JAVIER}/away`, { staff: JAVIER });
    assert.ok(!(await has()));
  });

  test("merging into a colleague's request is for the lead", async () => {
    const dup = await idOf('LIS-007');
    const original = await idOf('MAD-019'); // Javier's, in progress
    app.db.prepare('UPDATE requests SET duplicate_of = ? WHERE id = ?').run(original, dup);
    assert.equal((await app.call('POST', `/api/requests/${dup}/merge`, { staff: ANA })).status, 403);
    assert.equal((await app.call('POST', `/api/requests/${dup}/merge`, { staff: CARMEN })).status, 200);
  });
});

// Found by the final review: places that still showed, or tripped over, a colleague's New request.
describe('review fixes', () => {
  let app;
  const find = async (ref) => app.find(ref);
  const assign = (id, staffId) => app.db.prepare('UPDATE requests SET assignee_id = ? WHERE id = ?').run(staffId, id);
  const week = new Date(Date.parse('2026-12-15T10:00:00Z') + 7 * 86400_000).toISOString();
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test("'while you were away' leaves out a colleague's New request", async () => {
    const lis = await find('LIS-014'); // Ana is the main person there; New and nobody's
    await app.call('POST', `/api/staff/${ANA}/away`, { body: { coverId: JAVIER, backAt: week }, staff: ANA });
    await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN });
    assert.equal((await app.call('PATCH', `/api/requests/${lis.id}`, { body: { assigneeId: JAVIER }, staff: JAVIER })).status, 200);
    await app.call('DELETE', `/api/staff/${ANA}/away`, { staff: ANA });
    const carmen = await app.call('GET', '/api/requests/' + lis.id, { staff: CARMEN });
    assert.equal(carmen.body.assignee.id, JAVIER);
    const missed = (await app.call('GET', '/api/missed', { staff: ANA })).body;
    assert.ok(!missed?.changes.some((c) => c.request.id === lis.id), 'hidden from Ana');
    assign(lis.id, null);
  });

  test('logging a call that goes to an away colleague says it was saved', async () => {
    const mad = await find('MAD-019'); // Javier is the main person
    await app.call('POST', `/api/staff/${JAVIER}/away`, { body: { coverId: CARMEN, backAt: week }, staff: JAVIER });
    const r = await app.call('POST', '/api/requests', { body: { text: 'The front door lock is broken', channel: 'phone', propertyId: mad.property.id }, staff: ANA });
    assert.equal(r.status, 201);
    assert.ok(r.body.id > 0);
    await app.call('DELETE', `/api/staff/${JAVIER}/away`, { staff: JAVIER });
  });

  test('only the team lead hands requests over to someone else', async () => {
    const r = await app.call('POST', '/api/handover', { body: { fromId: ANA, toId: JAVIER, requests: true }, staff: ANA });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.message, 'Only the team lead can hand requests to someone else');
  });

  test("a duplicate of a colleague's request is the lead's to merge, and the banner says nothing of it", async () => {
    const original = await find('LIS-014'), dup = await find('LIS-007');
    assign(original.id, JAVIER);
    app.db.prepare('UPDATE requests SET duplicate_of = ? WHERE id = ?').run(original.id, dup.id);
    assert.equal((await app.call('GET', `/api/requests/${dup.id}`, { staff: ANA })).body.duplicateOf, null);
    assert.ok(!(await app.queue('?status=all').then(() => app.call('GET', '/api/requests', { staff: ANA }))).body.items.some((i) => i.duplicateOf === original.id));
    assert.equal((await app.call('GET', `/api/requests/${dup.id}`, { staff: CARMEN })).body.duplicateOf, original.id);
    const merge = await app.call('POST', `/api/requests/${dup.id}/merge`, { staff: ANA });
    assert.equal(merge.status, 403);
    assert.equal(merge.body.error.message, 'Only the team lead can merge into a colleague\'s request');
  });
});

describe('left for later, now fixed', () => {
  let app;
  const week = new Date(Date.parse('2026-12-15T10:00:00Z') + 7 * 86400_000).toISOString();
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test("recently cleared alerts: an employee's own still show when colleagues cleared many more", async () => {
    const javiers = (await app.find('MAD-019')).id, anas = (await app.find('OPO-012')).id;
    const add = app.db.prepare("INSERT INTO alerts (request_id, type, due_at, created_at, cleared_at) VALUES (?, 'not_finished', ?, ?, ?)");
    for (let i = 0; i < 3; i++) add.run(anas, `2026-12-0${i + 1}T09:00:00Z`, '2026-12-10T09:00:00Z', `2026-12-10T0${i}:00:00Z`);
    for (let i = 0; i < 25; i++) add.run(javiers, `2026-11-${10 + i}T09:00:00Z`, '2026-12-11T09:00:00Z', `2026-12-11T${String(i % 24).padStart(2, '0')}:30:00Z`);
    const cleared = (await app.call('GET', '/api/alerts', { staff: ANA })).body.cleared;
    assert.equal(cleared.filter((a) => a.request.id === anas).length, 3);
    assert.equal((await app.call('GET', '/api/alerts', { staff: CARMEN })).body.cleared.length, 20);
  });

  test("everyone gets each person's open count, so a colleague's isn't 0 for an employee", async () => {
    const staff = (await app.call('GET', '/api/staff', { staff: ANA })).body;
    const lead = (await app.call('GET', '/api/requests', { staff: CARMEN })).body.items;
    assert.equal(staff.find((s) => s.id === JAVIER).openRequests, lead.filter((i) => i.assignee?.id === JAVIER).length);
    assert.ok(staff.find((s) => s.id === JAVIER).openRequests > 0);
  });

  test('once the lead moves a request to someone else, the asker can no longer withdraw its decision', async () => {
    const d = (await app.call('GET', '/api/decisions', { staff: ANA })).body.waiting.find((x) => x.askedBy.id === ANA);
    await app.call('PATCH', `/api/requests/${d.request.id}`, { body: { assigneeId: null }, staff: ANA }); // Ana gives it back
    assert.equal((await app.call('PATCH', `/api/requests/${d.request.id}`, { body: { assigneeId: JAVIER }, staff: CARMEN })).status, 200);
    assert.equal((await app.call('POST', `/api/decisions/${d.id}/withdraw`, { staff: ANA })).status, 403);
    assert.equal((await app.call('POST', `/api/decisions/${d.id}/withdraw`, { staff: CARMEN })).status, 200); // the lead still can
  });

  test("covering ends: the colleague's alerts go too", async () => {
    await app.call('POST', `/api/staff/${JAVIER}/away`, { body: { coverId: ANA, backAt: week }, staff: JAVIER });
    const javiers = async () => (await app.call('GET', '/api/alerts', { staff: ANA })).body.open.filter((a) => a.request.assignee?.id === JAVIER).length;
    assert.ok(await javiers() > 0);
    await app.call('DELETE', `/api/staff/${JAVIER}/away`, { staff: JAVIER });
    assert.equal(await javiers(), 0);
  });
});
