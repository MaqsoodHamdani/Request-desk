// Problem 2: what the firm knows about properties, tenants and vendors, and handing it over.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ANA, JAVIER, CARMEN, NOW } from './helpers.js';

let app;
beforeEach(async () => { app = await startApp(); });
afterEach(() => app.close());

const count = (sql, ...args) => app.db.prepare(sql).get(...args).n;

describe('sample data', () => {
  test('shows each kind of risk', () => {
    assert.equal(count('SELECT COUNT(*) n FROM properties WHERE main_staff_id IS NULL'), 0);
    assert.equal(count('SELECT COUNT(*) n FROM properties WHERE backup_staff_id IS NULL'), 10);
    assert.equal(count('SELECT COUNT(*) n FROM notes WHERE invoicing = 1'), 8);
    assert.ok(count("SELECT COUNT(DISTINCT property_id) n FROM requests WHERE status = 'closed'") >= 35);
  });

  test('a vendor is attached wherever it has done a job', () => {
    assert.equal(count(`SELECT COUNT(*) n FROM requests r WHERE contractor_id IS NOT NULL AND property_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM property_vendors v WHERE v.property_id = r.property_id AND v.contractor_id = r.contractor_id)`), 0);
    assert.ok(count('SELECT COUNT(*) n FROM property_vendors') >= 35);
  });

  test('reset works after knowledge was added', async () => {
    const id = app.propertyId('LIS-003');
    const at = NOW.toISOString();
    app.db.prepare("INSERT INTO activity (property_id, actor_id, type, reason, created_at) VALUES (?, ?, 'fact_changed', 'Access', ?)").run(id, ANA, at);
    app.db.prepare('INSERT INTO notes (property_id, body, author_id, created_at, removed_at, removed_by) VALUES (?, ?, ?, ?, ?, ?)').run(id, 'Old', ANA, at, at, JAVIER);
    await app.call('POST', `/api/properties/${id}/vendors`, { body: { vendorId: 7 }, staff: ANA });
    const r = await app.call('POST', '/api/demo/reset', { body: {}, staff: ANA });
    assert.equal(r.status, 204);
    assert.equal(count("SELECT COUNT(*) n FROM notes WHERE body = 'Old'"), 0);
  });
});

const get = async (path) => (await app.call('GET', path)).body;
const property = (ref) => get(`/api/properties/${app.propertyId(ref)}`);

describe('what search can find', () => {
  const has = (row, label, part) => row.more.some((m) => m.label === label && m.text.includes(part));

  test('a request carries its phone number, own words, vendor and how it was fixed', async () => {
    const { items } = await get('/api/requests?status=all');
    const marta = items.find((r) => r.tenant?.fullName === 'Marta Silva' && r.status === 'new');
    assert.ok(has(marta, 'Phone', '+351912345678') && has(marta, 'Message', 'flame error'));
    const done = items.find((r) => r.status === 'closed' && r.more.some((m) => m.label === 'Vendor'));
    assert.ok(done.more.some((m) => m.label === 'How it was fixed'));
    assert.ok(items.every((r) => r.more.every((m) => m.label && m.text)));
  });

  test('a property carries its facts, notes and tenant phone numbers, without removed notes', async () => {
    const lis = async () => (await get('/api/properties')).find((p) => p.ref === 'LIS-014');
    const p = await lis();
    assert.ok(has(p, 'Heating', 'Vaillant') && has(p, 'Phone', '+351912345678') && has(p, 'Note', 'radiator valve is stiff') && has(p, 'About Marta Silva', 'Infant at home'));
    const id = app.db.prepare("SELECT id FROM notes WHERE body LIKE '%radiator valve is stiff%' AND property_id = ?").get(p.id).id;
    assert.equal((await app.call('DELETE', `/api/notes/${id}`, { staff: ANA })).status, 204);
    assert.equal(has(await lis(), 'Note', 'radiator valve is stiff'), false);
  });
});

const vendorId = (name) => app.db.prepare('SELECT id FROM contractors WHERE name = ?').get(name).id;

describe('the property page', () => {
  test('gathers everything about LIS-014', async () => {
    const p = await property('LIS-014');
    assert.deepEqual([p.main.name, p.backup.name, p.tenants[0].fullName, p.tenants[0].pastRequests.length], ['Ana Costa', 'Javier Ruiz', 'Marta Silva', 2]);
    assert.match(p.heatingInfo, /Vaillant/);
    assert.ok(p.tenants[0].notes.some((n) => /earliest slot/.test(n.body)));
    const fixa = p.vendors.find((v) => v.name === 'Fixa Lda');
    assert.equal(fixa.jobs, 2);
    assert.ok(p.notes.some((n) => /valve is stiff/.test(n.body) && n.author.name === 'Ana Costa'));
    assert.ok(!p.notes.some((n) => /over €200/.test(n.body)));
    assert.ok(p.invoicing.some((n) => /over €200/.test(n.body) && n.vendor === null));
    assert.ok(p.invoicing.some((n) => /one invoice a month/.test(n.body) && n.vendor.name === 'Fixa Lda'));
    assert.equal(p.openRequests.length, 1);
  });

  test('a tenant\'s past requests say what happened and how each was fixed, newest first', async () => {
    const past = (await property('LIS-014')).tenants[0].pastRequests;
    assert.ok(past[0].closedAt > past[1].closedAt);
    for (const j of past) assert.ok(j.summary && j.resolutionNote && j.handledBy.name, `#${j.id}`);
    const open = (await property('LIS-014')).openRequests[0].id;
    assert.ok(!past.some((j) => j.id === open));
  });

  test('the log is newest first, without automatic steps', async () => {
    const { log } = await property('LIS-014');
    assert.deepEqual(log.map((e) => e.at), log.map((e) => e.at).toSorted().reverse());
    assert.ok(!log.some((e) => ['replied', 'duplicate_flagged', 'classified'].includes(e.type)));
    const done = log.find((e) => e.type === 'closed');
    assert.deepEqual([done.kind, done.actor.name, done.reason, done.request.summary],
      ['request', 'Ana Costa', 'Replaced thermocouple; valve is stiff', 'No heating, boiler shows a flame error']);
    assert.equal(done.vendor, 'Fixa Lda');
    const came = log.find((e) => e.type === 'created' && e.request.id === done.request.id);
    assert.equal(came.toValue, (await app.detail(done.request.id)).channel);
    const tenantNote = log.find((e) => e.type === 'note_added' && /earliest slot/.test(e.note.body));
    assert.deepEqual([tenantNote.kind, tenantNote.note.about], ['note', 'Marta Silva']);
  });

  test('a request moved to another property takes its log entries along', async () => {
    const r = await app.find('LIS-030');
    await app.call('PATCH', `/api/requests/${r.id}`, { body: { propertyId: app.propertyId('LIS-003') }, staff: ANA });
    const about = (p) => p.log.filter((e) => e.request?.id === r.id).length;
    assert.equal(about(await property('LIS-030')), 0);
    assert.ok(about(await property('LIS-003')) >= 3);
  });

  test('an unknown property or vendor is a 404 with a plain message', async () => {
    for (const [path, message] of [['/api/properties/999', 'That property does not exist'], ['/api/vendors/999', 'That vendor does not exist']]) {
      const r = await app.call('GET', path);
      assert.deepEqual([r.status, r.body.error.message], [404, message]);
    }
  });
});

describe('the property list', () => {
  test('known by one person, nothing recorded, missing details', async () => {
    const list = await get('/api/properties');
    assert.equal(list.length, 50);
    const known = list.filter((p) => p.knownBy), none = list.filter((p) => p.nothingRecorded);
    assert.ok(known.length >= 8 && known.length <= 18, `known ${known.length}`);
    assert.ok(none.length >= 3 && none.length <= 8, `none ${none.length}`);
    assert.ok(!list.some((p) => p.knownBy && p.nothingRecorded));
    const lis = list.find((p) => p.ref === 'LIS-014');
    assert.deepEqual([lis.main.name, lis.backup.name, lis.openRequests, lis.missing], ['Ana Costa', 'Javier Ruiz', 1, []]);
    assert.ok(lis.vendors.some((v) => v.name === 'Fixa Lda') && lis.tenants.some((t) => t.fullName === 'Marta Silva'));
    assert.ok(list.filter((p) => p.missing.length).length >= 10);
  });

  test('a removed note no longer counts as someone knowing the place', async () => {
    const empty = (await get('/api/properties')).find((p) => p.nothingRecorded);
    const at = NOW.toISOString();
    const { lastInsertRowid } = app.db.prepare('INSERT INTO notes (property_id, body, author_id, created_at) VALUES (?, ?, ?, ?)').run(empty.id, 'Loud pipes', ANA, at);
    const again = async () => (await get('/api/properties')).find((p) => p.id === empty.id);
    assert.equal((await again()).knownBy.name, 'Ana Costa');
    app.db.prepare('UPDATE notes SET removed_at = ?, removed_by = ? WHERE id = ?').run(at, ANA, lastInsertRowid);
    assert.deepEqual([(await again()).knownBy, (await again()).nothingRecorded], [null, true]);
  });
});

describe('vendors', () => {
  test('the list counts properties and jobs', async () => {
    const fixa = (await get('/api/vendors')).find((v) => v.name === 'Fixa Lda');
    const detail = await get(`/api/vendors/${fixa.id}`);
    assert.equal(fixa.tradeLabel, 'Heating or hot water');
    assert.deepEqual([fixa.jobs, fixa.properties, fixa.lastJobAt], [detail.pastJobs.length, detail.attached.length, detail.pastJobs[0].closedAt]);
  });

  test('the page lists past jobs, newest first, with who handled them', async () => {
    const v = await get(`/api/vendors/${vendorId('Fixa Lda')}`);
    const job = v.pastJobs.find((j) => j.property.ref === 'LIS-014');
    assert.deepEqual([job.property.ref, job.handledBy.name, job.resolutionNote], ['LIS-014', 'Ana Costa', 'Replaced thermocouple; valve is stiff']);
    assert.deepEqual(v.pastJobs.map((j) => j.closedAt), v.pastJobs.map((j) => j.closedAt).toSorted().reverse());
    assert.ok(v.notes.some((n) => /same-day/.test(n.body)) && v.invoicing.some((n) => /one invoice a month/.test(n.body)));
    assert.deepEqual(v.removedNotes, []);
  });

  test('a merged duplicate is not a job', async () => {
    const before = await property('LIS-014');
    const { body } = await app.inbound({ from: '+351912345678', text: 'Still no heating!!' });
    await app.call('PATCH', `/api/requests/${body.requestId}`, { body: { contractorId: vendorId('Fixa Lda') }, staff: ANA });
    assert.equal((await app.call('POST', `/api/requests/${body.requestId}/merge`, { body: {}, staff: ANA })).status, 200);
    const after = await property('LIS-014');
    const jobs = (p) => [p.vendors.find((v) => v.name === 'Fixa Lda').jobs, p.tenants[0].pastRequests.length];
    assert.deepEqual(jobs(after), jobs(before));
    const isDup = (j) => j.id === body.requestId;
    assert.ok(!(await get(`/api/vendors/${vendorId('Fixa Lda')}`)).pastJobs.some(isDup));
    assert.ok(!(await app.detail((await app.find('LIS-014')).id)).knowledge.fixedBefore.some(isDup));
  });
});

const send = (method, path, body, staff = ANA) => app.call(method, path, { body, staff });
const setProperty = (ref, body, staff) => send('PATCH', `/api/properties/${app.propertyId(ref)}`, body, staff);

describe('changing a property', () => {
  test('anyone can fill an empty place', async () => {
    const r = await setProperty('LIS-003', { backupStaffId: JAVIER }, JAVIER);
    assert.deepEqual([r.status, r.body.backup.name], [200, 'Javier Ruiz']);
  });

  test('only the person or a lead can replace or remove someone', async () => {
    const no = await setProperty('LIS-014', { mainStaffId: CARMEN }, JAVIER);
    assert.deepEqual([no.status, no.body.error.message], [403, 'Only Ana Costa or a team lead can change this']);
    assert.equal((await setProperty('LIS-014', { mainStaffId: null }, JAVIER)).status, 403);
    assert.equal((await setProperty('LIS-014', { backupStaffId: null }, JAVIER)).status, 200);
    const yes = await setProperty('LIS-014', { mainStaffId: CARMEN }, CARMEN);
    const { type, fromValue, toValue, reason, actor, kind } = yes.body.log[0];
    assert.deepEqual([type, fromValue, toValue, reason, actor.name, kind], ['people_changed', 'Ana Costa', 'Carmen López', 'Main person', 'Carmen López', 'change']);
  });

  test('main and backup must be different people, and exist', async () => {
    const r = await setProperty('LIS-014', { backupStaffId: ANA }, CARMEN);
    assert.deepEqual([r.status, r.body.error.field], [400, 'backupStaffId']);
    assert.equal((await setProperty('LIS-003', { backupStaffId: 99 })).status, 400);
    const swap = await setProperty('LIS-014', { mainStaffId: JAVIER, backupStaffId: ANA }, CARMEN);
    assert.deepEqual([swap.status, swap.body.main.name, swap.body.backup.name], [200, 'Javier Ruiz', 'Ana Costa']);
  });

  test('two edits of one fact: the last wins, and the log keeps the first', async () => {
    await setProperty('LIS-014', { accessInfo: 'Code 1234' }, ANA);
    const { body } = await setProperty('LIS-014', { accessInfo: ' Code 9876 ' }, JAVIER);
    assert.equal(body.accessInfo, 'Code 9876');
    const [last] = body.log;
    assert.deepEqual([last.type, last.reason, last.fromValue, last.toValue], ['fact_changed', 'Access', 'Code 1234', 'Code 9876']);
  });

  test('clearing a fact makes it missing again; saving the same text logs nothing', async () => {
    const { body } = await setProperty('LIS-014', { accessInfo: '' });
    assert.equal(body.accessInfo, null);
    assert.equal((await setProperty('LIS-014', { accessInfo: '  ' })).body.log.length, body.log.length);
    assert.equal((await setProperty('LIS-014', { accessInfo: 'x'.repeat(1001) })).status, 400);
    assert.equal((await setProperty('LIS-014', {})).status, 400);
  });
});

describe('vendors at a property', () => {
  const path = (ref, vendor = '') => `/api/properties/${app.propertyId(ref)}/vendors${vendor && `/${vendor}`}`;

  test('attaching twice logs once; detaching keeps past jobs', async () => {
    const sol = vendorId('Cerrajería Sol');
    await send('POST', path('LIS-014'), { vendorId: sol });
    const { status, body } = await send('POST', path('LIS-014'), { vendorId: sol });
    assert.equal(status, 200);
    assert.equal(body.log.filter((e) => e.type === 'vendor_attached' && e.toValue === 'Cerrajería Sol').length, 1);

    const fixa = vendorId('Fixa Lda');
    const jobs = (await get(`/api/vendors/${fixa}`)).jobs;
    const after = (await send('DELETE', path('LIS-014', fixa))).body;
    assert.ok(!after.vendors.some((v) => v.id === fixa));
    assert.deepEqual([after.log[0].type, after.log[0].fromValue], ['vendor_detached', 'Fixa Lda']);
    assert.equal((await get(`/api/vendors/${fixa}`)).jobs, jobs);
    assert.equal((await send('DELETE', path('LIS-014', fixa))).status, 404);
    assert.equal((await send('POST', path('LIS-014'), { vendorId: 999 })).status, 400);
  });
});

describe('notes', () => {
  const note = (body, staff) => send('POST', '/api/notes', body, staff);

  test('a note goes to the right place', async () => {
    const propertyId = app.propertyId('LIS-014'), fixa = vendorId('Fixa Lda');
    const { tenants: [{ id: tenantId }] } = await property('LIS-014');
    const made = await note({ type: 'property', body: 'Loose tile by the door', propertyId }, JAVIER);
    assert.deepEqual([made.status, made.body.body, made.body.author.name], [201, 'Loose tile by the door', 'Javier Ruiz']);
    await note({ type: 'tenant', body: 'Has a dog', tenantId });
    await note({ type: 'invoicing', body: 'Bill in January', propertyId });
    await note({ type: 'vendor', body: 'New van', vendorId: fixa });
    await note({ type: 'invoicing', body: 'Pays by transfer', vendorId: fixa });
    const p = await property('LIS-014'), v = await get(`/api/vendors/${fixa}`);
    const has = (list, text) => list.some((n) => n.body === text);
    assert.ok(has(p.notes, 'Loose tile by the door') && has(p.tenants[0].notes, 'Has a dog') && has(p.invoicing, 'Bill in January') && has(p.invoicing, 'Pays by transfer'));
    assert.ok(has(v.notes, 'New van') && has(v.invoicing, 'Pays by transfer') && !has(v.notes, 'Pays by transfer'));
  });

  test('a note needs a type, a matching subject and 3 to 1000 characters', async () => {
    const propertyId = app.propertyId('LIS-014');
    for (const bad of [
      { type: 'invoicing', body: 'For a tenant', tenantId: 1 }, { type: 'property', body: 'No subject' }, { type: 'tenant', body: 'Wrong subject', propertyId },
      { type: 'property', body: 'Not there', propertyId: 999 }, { type: 'gossip', body: 'What type?', propertyId },
      { type: 'invoicing', body: 'Two subjects', propertyId, vendorId: 1 },
      { type: 'property', body: 'ab', propertyId }, { type: 'property', body: 'x'.repeat(1001), propertyId },
    ]) assert.equal((await note(bad)).status, 400, JSON.stringify(bad).slice(0, 80));
    assert.equal((await app.call('POST', '/api/notes', { body: { type: 'property', body: 'Nobody', propertyId } })).status, 401);
  });

  test('a removed note leaves the page and stays on record', async () => {
    const p = await property('LIS-014');
    const n = p.notes[0];
    assert.equal((await send('DELETE', `/api/notes/${n.id}`, undefined, JAVIER)).status, 204);
    const after = await property('LIS-014');
    assert.ok(!after.notes.some((x) => x.id === n.id));
    assert.deepEqual([after.log[0].type, after.log[0].actor.name, after.log[0].note.body], ['note_removed', 'Javier Ruiz', n.body]);
    assert.ok(after.log.some((e) => e.type === 'note_added' && e.note.body === n.body));
    assert.equal((await send('DELETE', `/api/notes/${n.id}`)).status, 404);

    const fixa = vendorId('Fixa Lda');
    const { notes: [about] } = await get(`/api/vendors/${fixa}`);
    await send('DELETE', `/api/notes/${about.id}`, undefined, JAVIER);
    const v = await get(`/api/vendors/${fixa}`);
    assert.deepEqual([v.notes.length, v.removedNotes[0].body, v.removedNotes[0].removedBy.name], [0, about.body, 'Javier Ruiz']);
  });
});

describe('adding and editing vendors', () => {
  const good = { name: 'Gás Lisboa', trade: 'heating', cities: 'Lisboa', phone: '+351213400999', email: '' };

  test('a vendor can be added and changed', async () => {
    const r = await send('POST', '/api/vendors', good);
    assert.deepEqual([r.status, r.body.name, r.body.email, r.body.jobs], [201, 'Gás Lisboa', null, 0]);
    const e = await send('PATCH', `/api/vendors/${r.body.id}`, { ...good, cities: 'Lisboa, Porto' });
    assert.deepEqual([e.status, e.body.cities], [200, 'Lisboa, Porto']);
    assert.equal((await send('PATCH', '/api/vendors/999', good)).status, 404);
  });

  test('changing one detail leaves the others as a colleague left them', async () => {
    const path = `/api/vendors/${vendorId('Fixa Lda')}`;
    await send('PATCH', path, { phone: '+351213400111' }, JAVIER);
    const { status, body } = await send('PATCH', path, { email: 'nova@fixa.example.com' });
    assert.deepEqual([status, body.phone, body.email, body.name], [200, '+351213400111', 'nova@fixa.example.com', 'Fixa Lda']);
    await send('PATCH', path, { phone: '' });
    assert.equal((await send('PATCH', path, { email: '' })).status, 400);
  });

  test('it needs a name, a trade, cities, and a phone or an email', async () => {
    for (const [patch, field] of [[{ name: ' ' }, 'name'], [{ trade: 'magic' }, 'trade'], [{ cities: '' }, 'cities']]) {
      const r = await send('POST', '/api/vendors', { ...good, ...patch });
      assert.deepEqual([r.status, r.body.error.field], [400, field]);
    }
    const r = await send('POST', '/api/vendors', { ...good, phone: '' });
    assert.deepEqual([r.status, r.body.error.message], [400, 'Add a phone number or an email']);
  });
});

describe('knowledge on a request', () => {
  const marta = async () => app.detail((await app.find('LIS-014')).id);
  const patch = (id, body, staff) => send('PATCH', `/api/requests/${id}`, body, staff);
  const close = (id, learned) => send('POST', `/api/requests/${id}/close`, { note: 'Replaced the valve', learned });

  test("Marta's request shows the facts, the notes and what was fixed before", async () => {
    const { knowledge: k } = await marta();
    assert.match(k.heatingInfo, /Vaillant/);
    assert.deepEqual([k.main.name, k.backup.name, k.fixedBefore.length], ['Ana Costa', 'Javier Ruiz', 2]);
    const [last] = k.fixedBefore;
    assert.deepEqual([last.vendor.name, last.handledBy.name, last.resolutionNote], ['Fixa Lda', 'Ana Costa', 'Replaced thermocouple; valve is stiff']);
    assert.ok(k.notes.some((n) => /valve is stiff/.test(n.body)) && k.tenantNotes.some((n) => /earliest slot/.test(n.body)));
    assert.ok(k.vendorIds.includes(vendorId('Fixa Lda')));
  });

  test("the chosen vendor's invoicing exceptions appear with the property's own", async () => {
    const r = await marta();
    assert.deepEqual(r.knowledge.invoicing.map((n) => n.vendor), [null]);
    const { body } = await patch(r.id, { contractorId: vendorId('Fixa Lda') });
    assert.deepEqual(body.knowledge.invoicing.map((n) => n.vendor?.name ?? null), [null, 'Fixa Lda']);
  });

  test('a finished request does not list itself, and no property means no knowledge', async () => {
    const r = await marta();
    const { body } = await close(r.id);
    assert.ok(!body.knowledge.fixedBefore.some((j) => j.id === r.id));
    const [latest, oldest] = body.knowledge.fixedBefore;
    assert.deepEqual([latest, oldest].map((j) => j.resolutionNote.slice(0, 8)), ['Replaced', 'Bled rad']);
    assert.deepEqual((await app.detail(oldest.id)).knowledge.fixedBefore, [], 'the first job has nothing before it');
    const unknown = (await app.queue()).items.find((i) => !i.property);
    assert.equal((await app.detail(unknown.id)).knowledge, null);
  });

  test('choosing a vendor attaches it once, and removing it does not detach', async () => {
    const r = await marta(), sol = vendorId('Cerrajería Sol');
    assert.ok((await patch(r.id, { contractorId: sol })).body.knowledge.vendorIds.includes(sol));
    await patch(r.id, { contractorId: null });
    await patch(r.id, { contractorId: sol });
    const p = await property('LIS-014');
    assert.ok(p.vendors.some((v) => v.id === sol));
    assert.equal(p.log.filter((e) => e.type === 'vendor_attached' && e.toValue === 'Cerrajería Sol').length, 1);
  });

  test('linking a property to a request that has a vendor attaches the vendor there', async () => {
    const unknown = (await app.queue()).items.find((i) => !i.property), sol = vendorId('Cerrajería Sol');
    await patch(unknown.id, { contractorId: sol });
    await patch(unknown.id, { propertyId: app.propertyId('LIS-003') });
    assert.ok((await property('LIS-003')).vendors.some((v) => v.id === sol));
  });

  test('finishing with something learned saves a note linked to the request', async () => {
    const r = await marta();
    assert.equal((await close(r.id, { type: 'property', body: 'Valve must be replaced next time' })).status, 200);
    const p = await property('LIS-014');
    assert.ok(p.notes.some((n) => n.body === 'Valve must be replaced next time'));
    const entry = p.log.find((e) => e.note?.body === 'Valve must be replaced next time');
    assert.equal(entry.request.id, r.id);
  });

  test("a vendor note goes to the vendor and shows in this property's log", async () => {
    const r = await marta(), fixa = vendorId('Fixa Lda');
    await patch(r.id, { contractorId: fixa });
    await close(r.id, { type: 'vendor', body: 'Now has a second van' });
    assert.ok((await get(`/api/vendors/${fixa}`)).notes.some((n) => n.body === 'Now has a second van'));
    assert.ok((await property('LIS-014')).log.some((e) => e.note?.body === 'Now has a second van' && e.note.about === 'Fixa Lda'));
  });

  test('something learned about nobody is refused, and the request stays open', async () => {
    const r = await marta();
    const no = await close(r.id, { type: 'vendor', body: 'Never late' });
    assert.deepEqual([no.status, no.body.error.message], [400, 'Choose a vendor on the request first']);
    const unknown = (await app.queue()).items.find((i) => !i.property);
    const none = await close(unknown.id, { type: 'property', body: 'Lift is old' });
    assert.deepEqual([none.status, none.body.error.message], [400, 'Link a property to the request first']);
    assert.equal((await close(r.id, { type: 'property', body: 'x' })).status, 400);
    assert.equal((await marta()).status, 'new');
    assert.equal((await app.detail(unknown.id)).status, 'new');
  });
});

describe('handover', () => {
  const handover = (body, staff = CARMEN) => send('POST', '/api/handover', { fromId: ANA, toId: JAVIER, requests: false, properties: false, ...body }, staff);
  const roles = () => app.db.prepare('SELECT id, ref, main_staff_id AS main, backup_staff_id AS backup FROM properties ORDER BY id').all().map((p) => ({ ...p }));
  const assignees = () => app.db.prepare('SELECT id, status, assignee_id AS who FROM requests ORDER BY id').all().map((r) => ({ ...r }));

  test('requests only: open work moves, finished work and properties stay', async () => {
    const before = assignees(), places = roles();
    const mine = before.filter((r) => r.who === ANA && r.status !== 'closed');
    const r = await handover({ requests: true });
    assert.deepEqual([r.status, r.body], [200, { requests: mine.length, properties: 0, noBackup: 0 }]);
    assert.deepEqual(assignees(), before.map((x) => (mine.includes(x) ? { ...x, who: JAVIER } : x)));
    assert.deepEqual(roles(), places);
    const [last] = (await app.detail(mine[0].id)).activity.slice(-1);
    assert.deepEqual([last.type, last.fromValue, last.toValue, last.actor.name], ['assigned', 'Ana Costa', 'Javier Ruiz', 'Carmen López']);
  });

  test('properties: the new person takes each place, and is never both', async () => {
    const before = roles();
    const r = await handover({ properties: true });
    const expected = before.map((p) => {
      if (p.main === ANA) return { ...p, main: JAVIER, backup: p.backup === JAVIER ? null : p.backup };
      if (p.backup === ANA) return { ...p, backup: p.main === JAVIER ? null : JAVIER };
      return p;
    });
    assert.deepEqual(roles(), expected);
    const moved = before.filter((p) => p.main === ANA || p.backup === ANA).map((p) => p.id);
    assert.deepEqual(r.body, { requests: 0, properties: moved.length, noBackup: expected.filter((p) => moved.includes(p.id) && !p.backup).length });
    const { main, backup, log } = await property('LIS-014');
    assert.deepEqual([main.name, backup], ['Javier Ruiz', null]);
    assert.deepEqual(log.slice(0, 2).map((e) => [e.reason, e.fromValue, e.toValue]).sort(), [['Backup', 'Javier Ruiz', null], ['Main person', 'Ana Costa', 'Javier Ruiz']]);
  });

  test('only the person or a lead can hand over', async () => {
    const r = await handover({ requests: true }, JAVIER);
    assert.deepEqual([r.status, r.body.error.message], [403, "Only Ana Costa or a team lead can hand over Ana Costa's work"]);
    // Ana may hand over her properties, but giving her requests to someone is the lead's to do.
    assert.equal((await handover({ requests: true }, ANA)).status, 403);
    assert.equal((await handover({ properties: true }, ANA)).status, 200);
    assert.equal((await handover({ requests: true }, CARMEN)).status, 200);
  });

  test('a failed handover changes nothing', async () => {
    const before = [roles(), assignees()];
    assert.equal(before[0].find((p) => p.ref === 'OPO-034').main, ANA);
    app.db.exec("CREATE TRIGGER boom BEFORE UPDATE OF main_staff_id ON properties WHEN OLD.ref = 'OPO-034' BEGIN SELECT RAISE(ABORT, 'boom'); END");
    const quiet = console.error;
    console.error = () => {};
    const r = await handover({ requests: true, properties: true }).finally(() => { console.error = quiet; });
    assert.equal(r.status, 500);
    assert.deepEqual([roles(), assignees()], before);
  });

  test('the same person, an unknown person, or nothing ticked is refused', async () => {
    for (const bad of [{ requests: true, toId: ANA }, { requests: true, toId: 99 }, { requests: true, fromId: 99 }, { requests: true, toId: null }, {}, { requests: 'yes' }]) {
      assert.equal((await handover(bad)).status, 400, JSON.stringify(bad));
    }
  });
});

describe('adding a property', () => {
  const add = (body, staff = ANA) => app.call('POST', '/api/properties', { body: {
    ref: 'lis-050', address: 'Rua Nova 1, 2º', city: 'Lisboa', country: 'PT', mainStaffId: ANA, backupStaffId: JAVIER,
    accessInfo: 'Key box by the door, code 4411', shutoffInfo: '', heatingInfo: 'Gas boiler in the kitchen',
    tenants: [{ fullName: 'Rui Neves', phone: '912 000 111', language: 'pt', priority: true, priorityReason: 'Wheelchair user' },
      { fullName: 'Ana Neves', email: 'Ana.Neves@Example.com', language: 'en' }],
    vendorIds: [1, 1], note: 'The lift is small', invoicing: 'Owner pays the boiler service', ...body,
  }, staff });

  test('saves everything the property page shows, and logs who added it', async () => {
    const r = await add({});
    assert.equal(r.status, 201);
    const p = r.body;
    assert.equal(p.ref, 'LIS-050');
    assert.deepEqual([p.main.id, p.backup.id], [ANA, JAVIER]);
    assert.equal(p.accessInfo, 'Key box by the door, code 4411');
    assert.equal(p.shutoffInfo, null);
    assert.deepEqual(p.tenants.map((t) => [t.fullName, t.phone, t.email, t.flag]), [['Rui Neves', '+351912000111', null, 'Wheelchair user'], ['Ana Neves', null, 'ana.neves@example.com', null]]);
    assert.equal(p.vendors.length, 1);
    assert.deepEqual(p.notes.map((n) => n.body), ['The lift is small']);
    assert.equal(p.invoicing[0].body, 'Owner pays the boiler service'); // then the attached vendor's own
    assert.ok(p.log.some((e) => e.type === 'property_added' && e.toValue === 'LIS-050' && e.actor.id === ANA));
  });

  test("a message from the new tenant's phone finds the property", async () => {
    const p = (await add({})).body;
    const r = await app.inbound({ from: '+351912000111', text: 'The tap in the kitchen is dripping' });
    assert.equal((await app.detail(r.body.requestId)).property.id, p.id);
  });

  test('refuses what would break matching or the people rules', async () => {
    const field = async (body) => (await add(body)).body.error?.field ?? (await add(body)).body.field;
    for (const [body, want] of [
      [{ ref: 'LIS-014' }, 'ref'],
      [{ backupStaffId: ANA }, 'backupStaffId'],
      [{ tenants: [{ fullName: 'No Contact', language: 'pt' }] }, 'tenants.0.phone'],
      [{ tenants: [{ fullName: 'Short', phone: '123', language: 'pt' }] }, 'tenants.0.phone'],
      [{ tenants: [{ fullName: 'Bad', email: 'nope', language: 'pt' }] }, 'tenants.0.email'],
      [{ vendorIds: [999] }, 'vendorIds'],
      [{ country: 'FR' }, 'country'],
    ]) {
      const r = await add(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(JSON.stringify(r.body).includes(want), true, `${JSON.stringify(body)} -> ${JSON.stringify(r.body)}`);
    }
    assert.equal(count("SELECT COUNT(*) n FROM properties WHERE ref = 'LIS-050'"), 0);
  });
});
