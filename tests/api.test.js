import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, NOW, ANA, JAVIER, CARMEN } from './helpers.js';
import { makeMockLlm } from '../server/providers/llm/mock.js';
import { SAMPLE_MESSAGES } from '../server/providers/messaging/sample-messages.js';
import { RULES_ONLY_NOTE } from '../server/services/triage.js';

const sample = (id) => SAMPLE_MESSAGES.find((m) => m.id === id);
const DAY = 86400_000;

describe('seed check', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('the seeded queue is in the order the demo needs', async () => {
    const { items, counts } = await app.queue();
    assert.deepEqual(items.map((i) => i.property?.ref ?? 'unknown'), [
      'LIS-014', 'MAD-019', 'OPO-031', // Urgent
      'VAL-004', 'OPO-012', 'LIS-007', 'LIS-011', 'MAD-007', // Normal
      'LIS-030', 'MAD-002', 'MAD-024', 'LIS-033', 'VAL-011', 'unknown', 'OPO-019', // Low
    ]);
    assert.deepEqual(counts, { open: 15, overdue: 2, emergency: 0 });
  });

  test('the repeat heating request at LIS-014 scores 80 with its reasons', async () => {
    const r = await app.find('LIS-014');
    assert.equal(r.baseScore, 80);
    assert.equal(r.level, 'urgent');
    assert.deepEqual(r.reasons.map((x) => x.text).slice(0, 4), [
      'Heating or hot water', 'No heating reported', 'Tenant flagged: infant at home', 'Same issue at this property 23 days ago',
    ]);
  });

  test('the later leak sits above the earlier noise complaint', async () => {
    const refs = (await app.queue()).items.map((i) => i.property?.ref);
    assert.ok(refs.indexOf('LIS-007') < refs.indexOf('OPO-019'));
  });

  test('the staff override is in the log', async () => {
    const shower = await app.find('LIS-030');
    assert.equal(shower.levelSource, 'staff');
    const detail = (await app.call('GET', `/api/requests/${shower.id}`)).body;
    const entry = detail.activity.find((a) => a.type === 'level_changed');
    assert.deepEqual([entry.fromValue, entry.toValue, entry.reason, entry.actor.name], ['normal', 'low', 'Tenant away until Friday', 'Ana Costa']);
  });

  test('the unknown sender has no property, and overdue rows are marked', async () => {
    const { items } = await app.queue();
    const lift = items.find((i) => !i.property);
    assert.equal(lift.sender, '+34 611 204 877');
    assert.deepEqual(items.filter((i) => i.overdue).map((i) => i.property.ref), ['OPO-031', 'MAD-002']);
  });

  test('filters: unassigned, mine, overdue, closed', async () => {
    assert.equal((await app.queue('?assignee=none')).items.length, 8);
    assert.ok((await app.queue(`?assignee=${JAVIER}`)).items.every((i) => i.assignee.id === JAVIER));
    assert.equal((await app.queue('?overdue=1')).items.length, 2);
    const closed = (await app.queue('?status=closed')).items;
    assert.equal(closed.length, 40);
    assert.ok(closed.every((i) => i.status === 'closed' && !i.overdue));
    assert.equal((await app.call('GET', '/api/requests?status=bogus')).status, 400);
  });
});

describe('intake', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('writes need an acting staff member', async () => {
    const r = await app.call('POST', '/api/requests', { body: { text: 'Leak', channel: 'phone' } });
    assert.equal(r.status, 401);
    assert.equal((await app.call('POST', '/api/requests', { body: { text: 'Leak', channel: 'phone' }, staff: 99 })).status, 401);
  });

  test('input is validated with plain messages', async () => {
    const r = await app.call('POST', '/api/requests', { body: { text: '  ', channel: 'phone' }, staff: ANA });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body.error, { code: 'validation', message: 'A description of the problem is required', field: 'text' });
    assert.equal((await app.call('POST', '/api/requests', { body: { text: 'x', channel: 'fax' }, staff: ANA })).body.error.field, 'channel');
    assert.equal((await app.call('POST', '/api/requests', { raw: '{not json', staff: ANA })).status, 400);
    const mismatch = await app.call('POST', '/api/requests', {
      body: { text: 'Leak', channel: 'phone', propertyId: app.propertyId('VAL-001'), tenantId: 1 }, staff: ANA,
    });
    assert.equal(mismatch.body.error.field, 'tenantId');
  });

  test('a manual request is ranked and placed in the queue', async () => {
    const r = await app.call('POST', '/api/requests', {
      body: { text: 'Water leaking from the washing machine hose', channel: 'phone', propertyId: app.propertyId('VAL-001') }, staff: ANA,
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.level, 'normal');
    assert.equal(r.body.baseScore, 40);
    assert.deepEqual(r.body.activity.map((a) => a.type), ['created', 'classified']);
    assert.equal(r.body.activity[0].actor.name, 'Ana Costa');
    const refs = (await app.queue()).items.map((i) => i.property?.ref);
    // Same score as the LIS-007 leak, but newer, so just below it.
    assert.equal(refs.indexOf('VAL-001'), refs.indexOf('LIS-007') + 1);
  });

  test('a tenant brings their property', async () => {
    const r = await app.call('POST', '/api/requests', { body: { text: 'Kitchen tap loose', channel: 'phone', tenantId: 1 }, staff: ANA });
    assert.equal(r.body.property.ref, 'LIS-014');
    assert.equal(r.body.tenant.fullName, 'Marta Silva');
  });

  test('the simulated gas message lands alone at the top as an Emergency', async () => {
    const gas = sample('gas');
    const r = await app.call('POST', '/api/inbound/mock', { body: { channel: gas.channel, from: gas.from, text: gas.text } });
    assert.equal(r.status, 201);
    const { items, counts } = await app.queue();
    const top = items[0];
    assert.equal(top.id, r.body.requestId);
    assert.equal(top.level, 'emergency');
    assert.equal(top.levelSource, 'safety_rule');
    assert.equal(top.reasons[0].text, 'Gas smell reported');
    assert.equal(top.tenant.fullName, 'Inês Moreira');
    assert.equal(top.property.ref, 'LIS-022');
    assert.equal(counts.emergency, 1);
  });

  test('negation in a message is not an Emergency', async () => {
    const m = sample('negation');
    const r = await app.call('POST', '/api/inbound/mock', { body: { from: m.from, text: m.text } });
    const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
    assert.equal(d.level, 'normal');
    assert.equal(d.category, 'heating');
  });

  test('an email sender is matched by address', async () => {
    const m = sample('hot-water');
    const r = await app.call('POST', '/api/inbound/mock', { body: { channel: 'email', from: m.from, text: m.text } });
    const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
    assert.deepEqual([d.tenant.fullName, d.property.ref, d.level, d.baseScore], ['Diego Herrera', 'MAD-011', 'urgent', 50]);
  });

  test('the only-toilet message from a flagged tenant scores 60', async () => {
    const m = sample('toilet');
    const r = await app.call('POST', '/api/inbound/mock', { body: { from: m.from, text: m.text } });
    const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
    assert.deepEqual([d.property.ref, d.level, d.baseScore], ['OPO-005', 'urgent', 60]);
  });

  test('an invalid inbound payload is refused and nothing is saved', async () => {
    const before = (await app.queue()).counts.open;
    const r = await app.call('POST', '/api/inbound/mock', { body: { from: '+351 900' } });
    assert.equal(r.status, 400);
    assert.equal((await app.queue()).counts.open, before);
    assert.equal((await app.call('POST', '/api/inbound/whatsapp', { body: {} })).status, 404);
  });
});

describe('sender matching and linking later', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('an unknown number creates a request with no property; linking one re-ranks it', async () => {
    const r = await app.call('POST', '/api/inbound/mock', { body: { from: '+34 699 000 111', text: 'The radiator in the bedroom is cold' } });
    let d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
    assert.equal(d.property, null);
    assert.equal(d.level, 'normal');
    assert.equal(d.baseScore, 30);

    // LIS-014 had a heating request 3 hours ago: linking adds the repeat and lifts it to Urgent.
    d = (await app.call('PATCH', `/api/requests/${d.id}`, { body: { propertyId: app.propertyId('LIS-014') }, staff: ANA })).body;
    assert.equal(d.property.ref, 'LIS-014');
    assert.equal(d.baseScore, 45);
    assert.equal(d.level, 'urgent');
    assert.equal(d.reasons.at(-1).text, 'Same issue at this property earlier today');
    const types = d.activity.map((a) => a.type);
    assert.ok(types.includes('linked') && types.includes('level_changed'));
  });
});

describe('repeat detection', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  function pastHeating(ref, daysAgo) {
    app.db.prepare(`INSERT INTO requests (property_id, channel, raw_text, summary, category, category_source, level,
      level_source, base_score, status, received_at, closed_at, resolution_note)
      VALUES (?, 'phone', 'Boiler fault', 'Boiler fault', 'heating', 'rules', 'normal', 'score', 30, 'closed', ?, ?, 'Fixed')`)
      .run(app.propertyId(ref), new Date(NOW - daysAgo * DAY).toISOString(), new Date(NOW - daysAgo * DAY).toISOString());
  }

  test('a heating request within 30 days gets +15; one at 31 days does not', async () => {
    pastHeating('VAL-001', 30);
    pastHeating('VAL-003', 31);
    const make = (ref) => app.call('POST', '/api/requests', { body: { text: 'Radiator not warming up', channel: 'phone', propertyId: app.propertyId(ref) }, staff: ANA });
    const at30 = (await make('VAL-001')).body;
    const at31 = (await make('VAL-003')).body;
    assert.equal(at30.baseScore, 45);
    assert.equal(at30.reasons.at(-1).text, 'Same issue at this property 30 days ago');
    assert.equal(at31.baseScore, 30);
  });
});

describe('changing the level by hand', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('a reason is required', async () => {
    const radiator = await app.find('MAD-007');
    const path = `/api/requests/${radiator.id}/level`;
    assert.equal((await app.call('POST', path, { body: { level: 'low' }, staff: ANA })).body.error.field, 'reason');
    assert.equal((await app.call('POST', path, { body: { level: 'low', reason: 'meh' }, staff: ANA })).status, 400);
    assert.equal((await app.call('POST', path, { body: { level: 'lowest', reason: 'No rush at all' }, staff: ANA })).body.error.field, 'level');
    assert.equal((await app.call('POST', path, { body: { level: 'normal', reason: 'No rush at all' }, staff: ANA })).status, 400);
  });

  test('with a reason it is stored, logged, and survives a re-rank', async () => {
    const radiator = await app.find('MAD-007');
    let d = (await app.call('POST', `/api/requests/${radiator.id}/level`, {
      body: { level: 'low', reason: "Tenant says no rush, room isn't used" }, staff: JAVIER,
    })).body;
    assert.deepEqual([d.level, d.levelSource], ['low', 'staff']);
    const entry = d.activity.at(-1);
    assert.deepEqual([entry.type, entry.fromValue, entry.toValue, entry.actor.name], ['level_changed', 'normal', 'low', 'Javier Ruiz']);

    d = (await app.call('PATCH', `/api/requests/${radiator.id}`, { body: { category: 'water_leak' }, staff: JAVIER })).body;
    assert.equal(d.baseScore, 40);
    assert.deepEqual([d.level, d.levelSource, d.categorySource], ['low', 'staff', 'staff']);
  });

  test('a safety-rule level survives a re-rank, and staff can still lower it', async () => {
    const gas = sample('gas');
    const { requestId } = (await app.call('POST', '/api/inbound/mock', { body: { from: gas.from, text: gas.text } })).body;
    let d = (await app.call('PATCH', `/api/requests/${requestId}`, { body: { category: 'appliances' }, staff: ANA })).body;
    assert.deepEqual([d.level, d.levelSource], ['emergency', 'safety_rule']);
    d = (await app.call('POST', `/api/requests/${requestId}/level`, { body: { level: 'urgent', reason: 'Gas company already on site' }, staff: ANA })).body;
    assert.deepEqual([d.level, d.levelSource, d.safetyHazard], ['urgent', 'staff', 'gas']);
    assert.equal(d.reasons[0].text, 'Gas smell reported'); // the matched hazard stays visible
  });
});

describe('acting on a request', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test('only a lead can reassign someone else\'s request (T6)', async () => {
    const toilet = await app.find('MAD-019'); // Javier's
    const asAna = await app.call('PATCH', `/api/requests/${toilet.id}`, { body: { assigneeId: ANA }, staff: ANA });
    assert.equal(asAna.status, 403);
    assert.match(asAna.body.error.message, /Only a lead/);
    const asCarmen = await app.call('PATCH', `/api/requests/${toilet.id}`, { body: { assigneeId: ANA }, staff: CARMEN });
    assert.equal(asCarmen.status, 200);
    const entry = asCarmen.body.activity.at(-1);
    assert.deepEqual([entry.type, entry.fromValue, entry.toValue, entry.actor.name], ['assigned', 'Javier Ruiz', 'Ana Costa', 'Carmen López']);
    // Javier can no longer move it back; Ana can hand her own request on.
    assert.equal((await app.call('PATCH', `/api/requests/${toilet.id}`, { body: { assigneeId: JAVIER }, staff: JAVIER })).status, 403);
    assert.equal((await app.call('PATCH', `/api/requests/${toilet.id}`, { body: { assigneeId: JAVIER }, staff: ANA })).status, 200);
  });

  test('anyone can take unassigned work, which stops the overdue clock (T1)', async () => {
    const hotWater = await app.find('OPO-031');
    assert.equal(hotWater.overdue, true);
    const d = (await app.call('PATCH', `/api/requests/${hotWater.id}`, { body: { assigneeId: ANA }, staff: ANA })).body;
    assert.equal(d.respondedAt, NOW.toISOString());
    assert.equal(d.overdue, false);
    assert.equal((await app.queue()).counts.overdue, 1);
  });

  test('moving out of New also counts as a response', async () => {
    const leak = await app.find('LIS-007');
    const d = (await app.call('PATCH', `/api/requests/${leak.id}`, { body: { status: 'waiting' }, staff: JAVIER })).body;
    assert.equal(d.respondedAt, NOW.toISOString());
    assert.equal(d.assignee, null);
  });

  test('every change writes an activity entry', async () => {
    const noise = await app.find('OPO-019');
    const d = (await app.call('PATCH', `/api/requests/${noise.id}`, {
      body: { status: 'in_progress', assigneeId: ANA, contractorId: 6 }, staff: ANA,
    })).body;
    const added = d.activity.slice(2).map((a) => [a.type, a.toValue]);
    assert.deepEqual(added, [['status_changed', 'in_progress'], ['assigned', 'Ana Costa'], ['contractor_set', 'Faz-Tudo Lda']]);
  });

  test('a patch that changes nothing writes nothing', async () => {
    const noise = await app.find('OPO-019');
    const before = (await app.call('GET', `/api/requests/${noise.id}`)).body.activity.length;
    const d = (await app.call('PATCH', `/api/requests/${noise.id}`, { body: { status: 'in_progress' }, staff: ANA })).body;
    assert.equal(d.activity.length, before);
  });

  test('closing goes through Close, and closed requests cannot change', async () => {
    const leak = await app.find('LIS-007');
    assert.equal((await app.call('PATCH', `/api/requests/${leak.id}`, { body: { status: 'closed' }, staff: ANA })).body.error.field, 'status');
    const closed = (await app.queue('?status=closed')).items[0];
    assert.equal((await app.call('PATCH', `/api/requests/${closed.id}`, { body: { status: 'new' }, staff: ANA })).status, 409);
    assert.equal((await app.call('POST', `/api/requests/${closed.id}/level`, { body: { level: 'urgent', reason: 'Reopen it' }, staff: ANA })).status, 409);
  });

  test('bad ids and unknown fields', async () => {
    assert.equal((await app.call('GET', '/api/requests/9999')).status, 404);
    assert.equal((await app.call('GET', '/api/requests/abc')).status, 400);
    assert.equal((await app.call('PATCH', '/api/requests/1', { body: { colour: 'red' }, staff: ANA })).status, 400);
    assert.equal((await app.call('PATCH', '/api/requests/1', { body: { category: 'spaceships' }, staff: ANA })).body.error.field, 'category');
    assert.equal((await app.call('GET', '/api/nothing')).status, 404);
  });

  test('staff list for the acting-as switch', async () => {
    const r = await app.call('GET', '/api/staff');
    assert.deepEqual(r.body.map((s) => [s.name, s.role]), [['Ana Costa', 'coordinator'], ['Javier Ruiz', 'coordinator'], ['Carmen López', 'lead']]);
  });
});

describe('model fallback', () => {
  const vague = sample('vague');

  for (const mode of ['error', 'junk', 'slow']) {
    test(`mock model in "${mode}" mode: still saved, ranked by rules, noted`, async () => {
      const app = await startApp({ llm: makeMockLlm({ mode, delayMs: 200 }), config: { llmTimeoutMs: 50 } });
      try {
        const r = await app.call('POST', '/api/inbound/mock', { body: { channel: 'email', from: vague.from, text: vague.text } });
        assert.equal(r.status, 201);
        const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
        assert.deepEqual([d.category, d.categorySource, d.level, d.baseScore], ['general', 'rules', 'normal', 20]);
        assert.equal(d.triageNote, RULES_ONLY_NOTE);
        assert.match(d.activity.find((a) => a.type === 'classified').reason, /Suggestion service unavailable/);
      } finally {
        await app.close();
      }
    });
  }

  test('mock model in "ok" mode fills the category the rules could not', async () => {
    const app = await startApp({ llm: makeMockLlm({ mode: 'ok' }) });
    try {
      const r = await app.call('POST', '/api/inbound/mock', { body: { channel: 'email', from: vague.from, text: vague.text } });
      const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
      assert.deepEqual([d.category, d.categorySource, d.baseScore, d.triageNote], ['locks', 'model', 25, null]);
      assert.equal(d.summary, 'Something by the front door needs looking at');
    } finally {
      await app.close();
    }
  });

  test('requests the rules can categorise never call the model', async () => {
    let calls = 0;
    const spy = { name: 'spy', async suggestCategory() { calls++; return { category: 'pests', summary: 'x' }; } };
    const app = await startApp({ llm: spy });
    try {
      const m = sample('noise');
      const r = await app.call('POST', '/api/inbound/mock', { body: { from: m.from, text: m.text } });
      const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
      assert.equal(d.category, 'noise');
      assert.equal(calls, 0);
    } finally {
      await app.close();
    }
  });

  test('without a model there is no note', async () => {
    const app = await startApp();
    try {
      const r = await app.call('POST', '/api/inbound/mock', { body: { channel: 'email', from: vague.from, text: vague.text } });
      const d = (await app.call('GET', `/api/requests/${r.body.requestId}`)).body;
      assert.deepEqual([d.category, d.triageNote], ['general', null]);
    } finally {
      await app.close();
    }
  });
});

describe('demo routes', () => {
  test('samples and reset', async () => {
    const app = await startApp();
    try {
      assert.equal((await app.call('GET', '/api/demo/messages')).body.length, 8);
      await app.call('POST', '/api/inbound/mock', { body: { from: sample('gas').from, text: sample('gas').text } });
      assert.equal((await app.queue()).counts.open, 16);
      assert.equal((await app.call('POST', '/api/demo/reset')).status, 401);
      assert.equal((await app.call('POST', '/api/demo/reset', { staff: CARMEN })).status, 204);
      assert.deepEqual((await app.queue()).counts, { open: 15, overdue: 2, emergency: 0 });
    } finally {
      await app.close();
    }
  });

  test('are not mounted when demo mode is off', async () => {
    const app = await startApp({ config: { demoMode: false } });
    try {
      assert.equal((await app.call('GET', '/api/demo/messages')).status, 404);
    } finally {
      await app.close();
    }
  });
});
