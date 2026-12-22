// The flows a reviewer walks through: retries, duplicates, hold, alerts, done.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ANA, JAVIER, CARMEN } from './helpers.js';
import { SAMPLE_MESSAGES } from '../server/providers/messaging/sample-messages.js';

const sample = (key) => {
  const { channel, from, text } = SAMPLE_MESSAGES.find((m) => m.id === key);
  return { channel, from, text };
};
const post = (app, path, body, staff = ANA) => app.call('POST', path, { body, staff });
const patch = (app, id, body, staff = ANA) => app.call('PATCH', `/api/requests/${id}`, { body, staff });
const alerts = async (app) => (await app.call('GET', '/api/alerts')).body;
const outbox = async (app) => (await app.call('GET', '/api/outbox')).body;
const skipDay = (app) => post(app, '/api/demo/skip', { hours: 24 });

let app;
afterEach(() => app.close());

describe('the same message delivered twice', () => {
  beforeEach(async () => { app = await startApp(); });

  test('creates one request, and the repeat still gets a 200', async () => {
    const gas = { ...sample('gas'), id: 'wamid.1' };
    const first = await app.inbound(gas);
    const second = await app.inbound(gas);
    assert.deepEqual([first.body.repeated, second.status, second.body.repeated], [false, 200, true]);
    assert.equal(second.body.requestId, first.body.requestId);
    assert.equal((await app.queue()).counts.open, 17);
  });

  test('the same ID on another channel is another message', async () => {
    await app.inbound({ channel: 'email', from: 'a@example.com', text: 'Broken window', id: 'same' });
    assert.equal((await app.inbound({ from: '+351 900 000 001', text: 'Ants', id: 'same' })).body.repeated, false);
  });
});

test('two copies arriving while AI is still thinking create one request', async () => {
  const llm = { name: 'slow', analyse: () => new Promise((r) => setTimeout(() => r({ level: 'low', category: 'noise', confidence: 95 }), 30)) };
  app = await startApp({ llm });
  const m = { ...sample('noise'), id: 'wamid.race' };
  const both = await Promise.all([app.inbound(m), app.inbound(m)]);
  assert.equal(both[0].body.requestId, both[1].body.requestId);
  assert.deepEqual(both.map((r) => r.body.repeated).sort(), [false, true]);
  assert.equal((await app.queue()).counts.open, 17);
});

describe('what a webhook can receive', () => {
  beforeEach(async () => { app = await startApp(); });

  test('a malformed body is refused, an unknown channel is 404, and nothing is saved', async () => {
    assert.equal((await app.call('POST', '/api/inbound/whatsapp', { body: {} })).status, 400);
    assert.equal((await app.call('POST', '/api/inbound/email', { body: { from: 'x' } })).status, 400);
    assert.equal((await app.call('POST', '/api/inbound/fax', { body: {} })).status, 404);
    assert.equal((await app.call('POST', '/api/inbound/constructor', { body: {} })).status, 404);
    assert.equal((await app.queue()).counts.open, 16);
  });

  test('a very long message is kept, shortened', async () => {
    const r = await app.inbound({ from: '+351 900 000 002', text: `Water leak ${'a'.repeat(30_000)}` });
    const d = await app.detail(r.body.requestId);
    assert.ok(d.rawText.length <= 20_000 && d.rawText.endsWith('[message shortened]'));
    assert.equal(d.category, 'water_leak');
  });

  test('a danger at the end of a long email is still found', async () => {
    const r = await app.inbound({ channel: 'email', from: 'a@example.com', text: `${'Hello, I hope you are well. '.repeat(300)} There is a smell of gas` });
    assert.equal((await app.detail(r.body.requestId)).level, 'emergency');
  });

  test('a usual message is kept whole as the summary, not cut with …', async () => {
    const text = 'No heating since last night, and we have a baby at home. The living room radiator is completely cold and the boiler shows a flame error again.';
    const r = await app.inbound({ from: '+34 611 110 777', text });
    assert.equal((await app.detail(r.body.requestId)).summary, text);
  });

  test('a photo without text becomes a request that someone must check, next to what the person already reported', async () => {
    const from = '+34 611 110 298';
    const first = await app.inbound({ from, text: 'The oven is broken' });
    const photo = await app.detail((await app.inbound({ from, type: 'image', text: '' })).body.requestId);
    assert.match(photo.summary, /^Photo without text/);
    assert.ok(photo.needsCheck);
    assert.equal(photo.duplicateOf, first.body.requestId);
  });

  test('the words with a photo are ranked', async () => {
    const d = await app.detail((await app.inbound({ from: '+351 900 000 003', type: 'image', text: 'Smell of gas here' })).body.requestId);
    assert.deepEqual([d.level, d.needsCheck], ['emergency', null]);
  });

  test('an email sender with a name is still matched to the tenant', async () => {
    const d = await app.detail((await app.inbound({ channel: 'email', from: 'Elena <elena.gomez@example.com>', text: 'The oven does not work' })).body.requestId);
    assert.equal(d.tenant.fullName, 'Elena Gómez');
  });

  test('"still not fixed" points to the request that was just finished', async () => {
    const from = '+34 655 080 412';
    const first = (await app.inbound({ from, text: 'The washing machine is broken' })).body.requestId;
    await post(app, `/api/requests/${first}/close`, { note: 'New hose' });
    const again = await app.detail((await app.inbound({ from, text: 'It is still not fixed' })).body.requestId);
    assert.equal(again.closedBefore.id, first);
    const other = await app.detail((await app.inbound({ from, text: 'There are ants in the kitchen' })).body.requestId);
    assert.equal(other.closedBefore, null);
  });
});

describe('AI and danger words', () => {
  const low = { name: 'low', analyse: async () => ({ level: 'low', category: 'billing', confidence: 90 }) };
  beforeEach(async () => { app = await startApp({ llm: low }); });

  test('AI cannot lower a gas smell', async () => {
    const d = await app.detail((await app.inbound(sample('gas'))).body.requestId);
    assert.deepEqual([d.level, d.levelSource, d.levelReason], ['emergency', 'safety_rule', null]);
    assert.equal(d.needsCheck, 'AI says Low, the keywords say Emergency');
    assert.ok(!(await alerts(app)).open.some((a) => a.request.id === d.id)); // it already has to start within the hour
  });

  test('AI two levels below the keywords: the higher priority stays, and someone must check', async () => {
    const d = await app.detail((await app.inbound(sample('hot-water'))).body.requestId);
    assert.deepEqual([d.level, d.levelSource, d.needsCheck], ['urgent', 'score', 'AI says Low, the keywords say Urgent']);
  });

  test('AI decides everything else, and staff can still change it', async () => {
    const { requestId } = (await app.inbound({ channel: 'email', from: 'diego.herrera@example.com', text: 'El radiador hace ruido' })).body;
    let d = await app.detail(requestId);
    assert.deepEqual([d.level, d.levelSource, d.aiConfidence, d.checkedBy, d.summary], ['low', 'model', 90, null, 'El radiador hace ruido']);
    assert.equal(d.needsCheck, null);
    d = (await patch(app, requestId, { category: 'heating' })).body;
    assert.deepEqual([d.level, d.levelSource], ['low', 'model']); // a re-rank does not undo AI
    d = (await post(app, `/api/requests/${requestId}/level`, { level: 'urgent', reason: 'No hot water in winter' })).body;
    assert.deepEqual([d.level, d.levelSource, d.levelReason], ['urgent', 'staff', 'No hot water in winter']);
    assert.equal(d.checkedBy.name, 'Ana Costa');
  });
});

describe('a priority that needs a check', () => {
  const vague = sample('vague');
  const unclear = async () => (await app.inbound(vague)).body.requestId;

  test('no keyword matched: ranked anyway, flagged, and one click confirms it', async () => {
    app = await startApp();
    const id = await unclear();
    let d = await app.detail(id);
    assert.deepEqual([d.level, d.needsCheck, d.dueType], ['normal', 'No keyword matched this message', 'check']);
    assert.equal((await app.call('POST', `/api/requests/${id}/checked`)).status, 401);
    d = (await post(app, `/api/requests/${id}/checked`)).body;
    assert.deepEqual([d.level, d.needsCheck, d.checkedBy.name, d.dueType], ['normal', null, 'Ana Costa', 'not_started']);
    assert.deepEqual([d.activity.at(-1).type, d.activity.at(-1).actor.name].sort(), ['Ana Costa', 'level_checked']);
    assert.equal((await post(app, `/api/requests/${id}/checked`)).status, 409);
  });

  test('not checked within the hour: an alert, which a new priority clears', async () => {
    app = await startApp({ config: { reviewerEmail: 'lead@example.com' } });
    const id = await unclear();
    const mine = async () => (await alerts(app)).open.filter((a) => a.request.id === id).map((a) => a.type);
    assert.deepEqual(await mine(), []);
    await post(app, '/api/demo/skip', { hours: 1 });
    assert.deepEqual(await mine(), []); // exactly on the limit is not late
    await post(app, '/api/demo/skip', { hours: 1 });
    assert.deepEqual(await mine(), ['check']);
    const mail = (await outbox(app)).find((m) => m.requestId === id);
    assert.match(mail.subject, /needs someone to check its priority/);
    assert.match(mail.body, /Priority: Normal\. No keyword matched this message\./);
    await post(app, `/api/requests/${id}/level`, { level: 'urgent', reason: 'The door does not lock' });
    assert.deepEqual([await mine(), (await app.detail(id)).needsCheck], [[], null]);
  });

  test('starting work or choosing a category counts as a check, assigning does not', async () => {
    app = await startApp();
    const a = await unclear(), b = await unclear();
    assert.ok((await patch(app, a, { assigneeId: ANA })).body.needsCheck);
    assert.equal((await patch(app, a, { status: 'in_progress' })).body.needsCheck, null);
    assert.equal((await patch(app, b, { category: 'locks' })).body.needsCheck, null);
  });

  test('AI that is not sure never ranks below the keywords', async () => {
    const llm = { name: 'x', analyse: async () => ({ level: 'normal', category: 'heating', confidence: 55 }) };
    app = await startApp({ llm });
    const d = await app.detail((await app.inbound(sample('hot-water'))).body.requestId);
    assert.deepEqual([d.level, d.levelSource, d.needsCheck], ['urgent', 'score', 'AI is only 55% sure']);
  });

  test('a danger word needs no check, however unsure AI is', async () => {
    app = await startApp({ llm: { name: 'x', analyse: async () => ({ level: 'emergency', category: 'general', confidence: 10 }) } });
    const d = await app.detail((await app.inbound(sample('gas'))).body.requestId);
    assert.deepEqual([d.level, d.levelSource, d.needsCheck], ['emergency', 'safety_rule', null]);
  });

  test('AI that is not sure about a message no keyword matched stays at Normal or higher', async () => {
    const llm = { name: 'x', analyse: async () => ({ level: 'low', category: 'noise', confidence: 55 }) };
    app = await startApp({ llm });
    const d = await app.detail(await unclear());
    assert.deepEqual([d.level, d.category, d.needsCheck], ['normal', 'general', 'AI is only 55% sure']);
  });

  test('the sample data has nothing to check', async () => {
    app = await startApp();
    assert.ok((await app.queue('?status=all')).items.every((i) => !i.needsCheck));
  });
});

describe('possible duplicates', () => {
  let original, dup;
  beforeEach(async () => {
    app = await startApp();
    original = await app.find('LIS-014');
    dup = (await app.inbound(sample('again'))).body.requestId;
  });

  test('a second report is flagged, not hidden', async () => {
    assert.equal((await app.detail(dup)).duplicateOf, original.id);
    assert.equal((await app.queue()).counts.open, 17);
  });

  test('merge closes it, keeps both messages and counts the reports', async () => {
    const r = await post(app, `/api/requests/${dup}/merge`);
    assert.deepEqual([r.body.id, r.body.reportCount, r.body.reports[0].text], [original.id, 2, sample('again').text]);
    assert.equal((await app.queue()).counts.open, 16);
    const merged = await app.detail(dup);
    assert.deepEqual([merged.status, merged.mergedInto], ['closed', original.id]);
    assert.equal((await post(app, `/api/requests/${dup}/merge`)).status, 409);
  });

  test('the original takes the higher priority, and never a lower one', async () => {
    await post(app, `/api/requests/${original.id}/level`, { level: 'low', reason: 'Tenant has a heater' });
    const r = await post(app, `/api/requests/${dup}/merge`);
    assert.equal(r.body.level, 'urgent');
    assert.match(r.body.levelReason, /second report/);
    const third = (await app.inbound({ from: sample('again').from, text: 'radiator still cold' })).body.requestId;
    await post(app, `/api/requests/${third}/level`, { level: 'low', reason: 'Same problem' });
    assert.equal((await post(app, `/api/requests/${third}/merge`)).body.level, 'urgent');
  });

  test('not a duplicate removes the flag and is logged', async () => {
    const d = (await post(app, `/api/requests/${dup}/not-duplicate`)).body;
    assert.equal(d.duplicateOf, null);
    assert.equal(d.activity.at(-1).type, 'duplicate_dismissed');
    assert.equal((await post(app, `/api/requests/${dup}/merge`)).status, 400);
  });

  test('when the original is already done, the duplicate stays open on its own', async () => {
    await post(app, `/api/requests/${original.id}/close`, { note: 'Boiler replaced' });
    assert.equal((await post(app, `/api/requests/${dup}/merge`)).status, 409);
    const d = await app.detail(dup);
    assert.deepEqual([d.status, d.duplicateOf], ['new', null]);
  });

  test('another problem, or another property, is not flagged', async () => {
    const leak = await app.inbound({ from: sample('again').from, text: 'The kitchen tap is dripping' });
    const other = await app.inbound(sample('hot-water'));
    assert.equal((await app.detail(leak.body.requestId)).duplicateOf, null);
    assert.equal((await app.detail(other.body.requestId)).duplicateOf, null);
  });

  test('an unknown sender is matched by number', async () => {
    const from = '+34 600 111 222';
    const a = (await app.inbound({ from, text: 'Cockroaches in the kitchen' })).body.requestId;
    const b = (await app.inbound({ from, text: 'More cockroaches' })).body.requestId;
    const c = (await app.inbound({ from: '+34 600 999 999', text: 'cockroaches here' })).body.requestId;
    assert.deepEqual([(await app.detail(b)).duplicateOf, (await app.detail(c)).duplicateOf], [a, null]);
  });
});

describe('status', () => {
  beforeEach(async () => { app = await startApp(); });

  test('on hold needs a reason, and leaving hold clears it', async () => {
    const { id } = await app.find('LIS-007');
    await patch(app, id, { assigneeId: ANA });
    assert.equal((await patch(app, id, { status: 'waiting' })).body.error.field, 'holdReason');
    assert.equal((await patch(app, id, { status: 'waiting', holdReason: 'weather' })).status, 400);
    let d = (await patch(app, id, { status: 'waiting', holdReason: 'contractor' })).body;
    assert.deepEqual([d.status, d.holdReason, Boolean(d.heldAt)], ['waiting', 'contractor', true]);
    const { heldAt } = d;
    d = (await patch(app, id, { holdReason: 'tenant' })).body;
    assert.deepEqual([d.holdReason, d.heldAt], ['tenant', heldAt]); // a new reason does not restart the clock
    d = (await patch(app, id, { status: 'in_progress' })).body;
    assert.deepEqual([d.holdReason, d.heldAt], [null, null]);
    assert.equal((await patch(app, id, { status: 'new' })).status, 400);
  });
});

describe('alerts', () => {
  beforeEach(async () => { app = await startApp({ config: { reviewerEmail: 'reviewer@example.com' } }); });

  test('the sample data starts with alerts but sends no email for them', async () => {
    const { open } = await alerts(app);
    assert.deepEqual(open.map((a) => `${a.request.property.ref} ${a.type}`).sort(),
      ['LIS-030 on_hold', 'MAD-002 not_started', 'MAD-024 on_hold', 'OPO-031 not_started', 'VAL-004 decision', 'VAL-004 on_hold']);
    assert.deepEqual(await outbox(app), []);
  });

  test('alerts cleared by hand stay cleared, until another limit passes', async () => {
    const { open } = await alerts(app);
    const r = await post(app, '/api/alerts/clear', { ids: open.map((a) => a.id) }, CARMEN); // the lead: one is Ana's
    assert.equal(r.body.cleared, open.length);
    await post(app, '/api/demo/skip', { hours: 1 }); // checks the limits again
    const after = await alerts(app);
    assert.deepEqual(after.open.filter((a) => open.some((o) => o.request.id === a.request.id && o.type === a.type)), []);
    assert.equal(after.cleared[0].clearedBy, 'Carmen López');
    const late = open.find((a) => a.type === 'not_started').request;
    assert.ok((await app.queue('?overdue=1')).items.some((i) => i.id === late.id)); // the request itself is still late
    await post(app, `/api/requests/${late.id}/level`, { level: 'emergency', reason: 'Getting worse' });
    assert.ok((await alerts(app)).open.some((a) => a.request.id === late.id && a.type === 'not_started'));
  });

  test('only the alerts that were sent are cleared', async () => {
    const { open } = await alerts(app);
    await post(app, '/api/alerts/clear', { ids: [open[0].id, 9999] });
    assert.equal((await alerts(app)).open.length, open.length - 1);
    assert.equal((await post(app, '/api/alerts/clear', {})).status, 400);
    assert.equal((await post(app, '/api/alerts/clear', { ids: [] }, null)).status, 401);
  });

  test('an emergency nobody starts raises one alert and one email, however often we check', async () => {
    const { requestId } = (await app.inbound(sample('gas'))).body;
    const mine = async () => (await alerts(app)).open.filter((a) => a.request.id === requestId);
    await post(app, '/api/demo/skip', { hours: 1 });
    assert.equal((await mine()).length, 0); // exactly at the limit is not late yet
    await post(app, '/api/demo/skip', { hours: 1 });
    await app.handle.tick();
    await app.handle.tick();
    assert.deepEqual((await mine()).map((a) => a.type), ['not_started']);
    const mails = (await outbox(app)).filter((m) => m.requestId === requestId);
    assert.deepEqual(mails.map((m) => [m.kind, m.recipient, m.status]), [['alert', 'reviewer@example.com', 'simulated']]);
    assert.match(mails[0].subject, /has not been started/);
  });

  test('starting work clears the alert; a hold over 24 hours raises another', async () => {
    const { id } = await app.find('OPO-031');
    const types = async () => (await alerts(app)).open.filter((a) => a.request.id === id).map((a) => a.type);
    assert.deepEqual(await types(), ['not_started']);
    await patch(app, id, { assigneeId: ANA, status: 'waiting', holdReason: 'contractor' });
    assert.deepEqual(await types(), []);
    await skipDay(app);
    await skipDay(app);
    assert.deepEqual(await types(), ['on_hold']);
    await skipDay(app);
    assert.deepEqual((await types()).sort(), ['not_finished', 'on_hold']); // hold does not pause the finish limit
    await post(app, `/api/requests/${id}/close`, { note: 'Boiler fixed' });
    assert.deepEqual(await types(), []);
  });

  test('reset puts the clock and the alerts back', async () => {
    await skipDay(app);
    assert.equal((await app.call('GET', '/api/status')).body.skippedMs, 86400_000);
    await post(app, '/api/demo/reset', {});
    assert.equal((await app.call('GET', '/api/status')).body.skippedMs, 0);
    assert.equal((await alerts(app)).open.length, 6);
    assert.deepEqual(await outbox(app), []);
    assert.equal((await post(app, '/api/demo/skip', { hours: 500 })).status, 400);
  });
});

describe('done', () => {
  test("replies on the same channel in the tenant's language and emails the reviewer", async () => {
    app = await startApp({ config: { reviewerEmail: 'reviewer@example.com' } });
    const { requestId } = (await app.inbound(sample('hot-water'))).body;
    const [draft] = (await app.detail(requestId)).replies;
    assert.deepEqual([draft.channel, draft.to, draft.language], ['email', 'diego.herrera@example.com', 'es']);

    assert.equal((await post(app, `/api/requests/${requestId}/close`, { note: '' })).body.error.field, 'note');
    const d = (await post(app, `/api/requests/${requestId}/close`, { note: 'SECRET: reset the boiler' }, JAVIER)).body;
    assert.deepEqual([d.status, d.resolutionNote], ['closed', 'SECRET: reset the boiler']);

    const [done, reply] = await outbox(app);
    assert.deepEqual([reply.kind, reply.channel, reply.recipient, reply.status], ['reply', 'email', 'diego.herrera@example.com', 'simulated']);
    assert.match(reply.body, /^Hola Diego/);
    assert.ok(!reply.body.includes('SECRET')); // the internal note never reaches the tenant
    assert.deepEqual([done.kind, done.recipient, done.subject], ['done', 'reviewer@example.com', `Request #${requestId} is done`]);
    assert.match(done.body, /Javier Ruiz[\s\S]*Hola Diego/);
    assert.equal((await post(app, `/api/requests/${requestId}/close`, { note: 'again' })).status, 409);
  });

  test('an edited reply is sent as edited; after a merge each person gets one reply', async () => {
    app = await startApp();
    const { id } = await app.find('LIS-014');
    const same = (await app.inbound(sample('again'))).body.requestId; // Marta again, same channel
    await post(app, `/api/requests/${same}/merge`);
    const byPhone = (await app.call('POST', '/api/requests', {
      body: { text: 'No heating in the flat', channel: 'phone', propertyId: app.propertyId('LIS-014') }, staff: ANA,
    })).body;
    await post(app, `/api/requests/${byPhone.id}/merge`);
    assert.equal((await app.detail(id)).reportCount, 3);
    assert.equal((await app.detail(id)).replies.length, 1);
    await post(app, `/api/requests/${id}/close`, { note: 'Valve replaced', replies: { [id]: 'All warm again!' } });
    const sent = (await outbox(app)).filter((m) => m.kind === 'reply');
    assert.deepEqual(sent.map((m) => [m.recipient, m.body]), [['+351912345678', 'All warm again!']]);
  });

  test('a mail server that is down leaves the request done and shows the failure', async () => {
    const mail = { name: 'smtp', send: async () => { throw new Error('connect ECONNREFUSED'); } };
    app = await startApp({ mail, config: { reviewerEmail: 'reviewer@example.com' } });
    const { id } = await app.find('LIS-007');
    const r = await post(app, `/api/requests/${id}/close`, { note: 'Pipe resealed' });
    assert.deepEqual([r.status, r.body.status], [200, 'closed']);
    await app.handle.tick();
    const [done, reply] = await outbox(app);
    assert.deepEqual([done.status, done.error, reply.status], ['failed', 'connect ECONNREFUSED', 'simulated']);
  });

  test('a phone request gets no automatic reply', async () => {
    app = await startApp();
    const { id } = await app.find('LIS-030');
    assert.deepEqual((await app.detail(id)).replies, []);
    await post(app, `/api/requests/${id}/close`, { note: 'Drain cleaned' });
    assert.deepEqual((await outbox(app)).map((m) => m.kind), ['done']);
  });
});
