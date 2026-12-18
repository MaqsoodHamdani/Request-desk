import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { dueAt, finishDueAt, limits, modeAt } from '../server/domain/targets.js';
import { startApp, ANA, CARMEN } from './helpers.js';

const PEAK = [{ mode: 'peak', startsOn: '2027-06-01', endsOn: '2027-08-31' }];

describe('operating modes: settings', () => {
  test('with no mode, the standard targets apply', () => {
    assert.equal(dueAt('normal', '2026-12-15T10:00:00Z', 'PT'), dueAt('normal', '2026-12-15T10:00:00Z', 'PT', 'standard'));
    assert.equal(modeAt([], '2027-07-01T10:00:00Z', 'PT'), 'standard');
  });

  test('Normal and Low follow the mode', () => {
    // Tuesday 15 Dec 2026, 10:00 in Lisbon.
    const at = '2026-12-15T10:00:00Z';
    assert.equal(dueAt('normal', at, 'PT', 'standard'), '2026-12-17T10:00:00.000Z');
    assert.equal(dueAt('normal', at, 'PT', 'peak'), '2026-12-18T10:00:00.000Z');
    assert.equal(dueAt('normal', at, 'PT', 'quiet'), '2026-12-16T10:00:00.000Z');
    assert.equal(finishDueAt('low', at, 'peak'), '2027-01-05T10:00:00.000Z');
  });

  test('Emergency and Urgent are the same in every mode', () => {
    const at = '2026-12-15T10:00:00Z';
    for (const mode of ['standard', 'peak', 'quiet']) {
      assert.equal(dueAt('emergency', at, 'PT', mode), '2026-12-15T11:00:00.000Z');
      assert.equal(dueAt('urgent', at, 'PT', mode), '2026-12-15T14:00:00.000Z');
      assert.equal(finishDueAt('emergency', at, mode), '2026-12-16T10:00:00.000Z');
    }
  });

  test('holding and waiting for a decision follow the mode', () => {
    const r = { status: 'waiting', level: 'normal', receivedAt: '2026-12-15T10:00:00Z', heldAt: '2026-12-15T12:00:00Z', country: 'PT',
      decisionAskedAt: '2026-12-15T12:00:00Z' };
    const due = (mode) => Object.fromEntries(limits({ ...r, mode }).map((l) => [l.type, l.dueAt]));
    assert.equal(due('standard').on_hold, '2026-12-16T12:00:00.000Z');
    assert.equal(due('peak').on_hold, '2026-12-17T12:00:00.000Z');
    assert.equal(due('peak').decision, '2026-12-17T12:00:00.000Z');
    assert.equal(due(undefined).on_hold, due('standard').on_hold);
  });
});

describe('operating modes: which mode a request arrives in', () => {
  test('a period counts from 00:00 on its first day to 24:00 on its last, in the property\'s timezone', () => {
    // Lisbon is UTC+1 in summer.
    assert.equal(modeAt(PEAK, '2027-05-31T22:59:59Z', 'PT'), 'standard');
    assert.equal(modeAt(PEAK, '2027-05-31T23:00:00Z', 'PT'), 'peak');
    assert.equal(modeAt(PEAK, '2027-08-31T22:59:59Z', 'PT'), 'peak');
    assert.equal(modeAt(PEAK, '2027-08-31T23:00:00Z', 'PT'), 'standard');
  });

  test('Lisbon and Madrid each switch at their own midnight', () => {
    // 22:30 UTC on 31 Aug: 23:30 in Lisbon (last day of Peak), 00:30 on 1 Sep in Madrid.
    assert.equal(modeAt(PEAK, '2027-08-31T22:30:00Z', 'PT'), 'peak');
    assert.equal(modeAt(PEAK, '2027-08-31T22:30:00Z', 'ES'), 'standard');
  });

  test('the boundary holds across the change to summer time', () => {
    // Clocks go forward on Sunday 28 Mar 2027; that evening Lisbon is UTC+1.
    const quiet = [{ mode: 'quiet', startsOn: '2027-01-04', endsOn: '2027-03-28' }];
    assert.equal(modeAt(quiet, '2027-03-28T22:30:00Z', 'PT'), 'quiet'); // 23:30 on the 28th
    assert.equal(modeAt(quiet, '2027-03-28T23:30:00Z', 'PT'), 'standard'); // 00:30 on the 29th
  });

  test('a request with no property uses Lisbon', () => {
    assert.equal(modeAt(PEAK, '2027-08-31T22:30:00Z', null), 'peak');
  });
});

describe('operating modes: through the app', () => {
  // NOW is Tuesday 15 Dec 2026. The seed plans Quiet from 5 Jan to 1 Feb 2027.
  let app;
  beforeEach(async () => { app = await startApp(); });
  afterEach(() => app.close());

  const addPeriod = (body, staff = CARMEN) => app.call('POST', '/api/modes/periods', { body, staff });
  const newRequest = async (text = 'The bathroom extractor fan is noisy') =>
    (await app.call('POST', '/api/requests', { body: { text, channel: 'phone', propertyId: app.propertyId('LIS-007') }, staff: CARMEN })).body;
  const modes = async (staff = CARMEN) => (await app.call('GET', '/api/modes', { staff })).body;

  test('a Normal request arriving in Peak gets the Peak target', async () => {
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' })).status, 201);
    const r = await newRequest();
    assert.equal(r.level, 'normal');
    assert.equal(r.mode, 'peak');
    assert.equal(r.dueAt, dueAt('normal', r.receivedAt, 'PT', 'peak')); // 3 working days, not 2
    assert.notEqual(r.dueAt, dueAt('normal', r.receivedAt, 'PT', 'standard'));
  });

  test('adding or removing a period does not move a request already open', async () => {
    const before = await newRequest();
    assert.equal(before.mode, 'standard');
    const { body: period } = await addPeriod({ mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' });
    const inPeak = await newRequest();
    assert.equal((await app.detail(before.id)).dueAt, before.dueAt);

    assert.equal((await app.call('DELETE', `/api/modes/periods/${period.id}`, { staff: CARMEN })).status, 200);
    const after = await app.detail(inPeak.id);
    assert.equal(after.mode, 'peak');
    assert.equal(after.dueAt, inPeak.dueAt);
  });

  test('a priority change works out the deadline with the mode the request arrived in', async () => {
    await addPeriod({ mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' });
    const r = await newRequest();
    const changed = await app.call('POST', `/api/requests/${r.id}/level`, { body: { level: 'low', reason: 'Cosmetic only' }, staff: CARMEN });
    assert.equal(changed.status, 200);
    assert.equal((await app.detail(r.id)).dueAt, dueAt('low', r.receivedAt, 'PT', 'peak'));
  });

  test('employees can see the modes but not change them', async () => {
    assert.equal((await app.call('GET', '/api/modes', { staff: ANA })).status, 200);
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' }, ANA)).status, 403);
    const [quiet] = (await modes()).periods;
    assert.equal((await app.call('DELETE', `/api/modes/periods/${quiet.id}`, { staff: ANA })).status, 403);
  });

  test('periods that overlap, run backwards, have already ended or name no mode are refused', async () => {
    // Quiet starts on 5 Jan: a period ending that day overlaps it, as the last day counts.
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-20', endsOn: '2027-01-05' })).status, 400);
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-31', endsOn: '2026-12-20' })).status, 400);
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-01', endsOn: '2026-12-14' })).status, 400);
    assert.equal((await addPeriod({ mode: 'party', startsOn: '2026-12-20', endsOn: '2026-12-31' })).status, 400);
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-02-30', endsOn: '2026-12-31' })).status, 400);
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-20', endsOn: '2027-01-04' })).status, 201);
  });

  test('the summary lists what changes at each switch, and only that', async () => {
    const m = await modes();
    assert.equal(m.current.mode, 'standard');
    assert.deepEqual(m.switches.map((s) => [s.on, s.from, s.to]), [['2027-01-05', 'standard', 'quiet'], ['2027-02-02', 'quiet', 'standard']]);
    const [toQuiet] = m.switches;
    assert.deepEqual(toQuiet.changes.find((c) => c.setting === 'Normal: start within'), { setting: 'Normal: start within', before: '2 working days', after: '1 working day' });
    assert.ok(!toQuiet.changes.some((c) => c.setting === 'On hold before an alert')); // 24 hours in both
    assert.ok(!toQuiet.changes.some((c) => /Emergency|Urgent/.test(c.setting)));
  });

  test('the status says which mode is in force', async () => {
    assert.equal((await app.call('GET', '/api/status')).body.mode.mode, 'standard');
    await addPeriod({ mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' });
    assert.deepEqual((await app.call('GET', '/api/status')).body.mode, { mode: 'peak', label: 'Peak', until: '2026-12-31' });
  });
});

describe('operating modes: the team lead\'s share compares like with like', () => {
  // NOW is 15 Dec 2026, 10:00 UTC, which is 10:00 in Lisbon.
  let app;
  beforeEach(async () => { app = await startApp(); });
  afterEach(() => app.close());

  const pastPeriod = (mode, startsOn, endsOn) => app.db.prepare('INSERT INTO mode_periods (mode, starts_on, ends_on, created_at) VALUES (?, ?, ?, ?)').run(mode, startsOn, endsOn, '2026-01-01T00:00:00Z');
  const counted = (from, to) => app.db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE answered_as IS NOT NULL AND answered_at > ? AND answered_at <= ?').get(from, to).n;
  const decisions = async () => (await app.call('GET', '/api/decisions', { staff: CARMEN })).body;

  test('on the standard settings: the last 30 days against the 30 days before', async () => {
    const d = await decisions();
    assert.deepEqual(d.periods, { now: 'Last 30 days', before: 'the 30 days before' });
  });

  test('in Peak: since Peak started, against the last Peak', async () => {
    pastPeriod('peak', '2026-10-01', '2026-12-05');
    await app.call('POST', '/api/modes/periods', { body: { mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' }, staff: CARMEN });
    const d = await decisions();
    assert.deepEqual(d.periods, { now: 'Since Peak started on 15 Dec 2026', before: 'the last Peak, 1 Oct 2026 to 5 Dec 2026' });
    // Lisbon is UTC+1 on 1 Oct and UTC+0 in December.
    const before = counted('2026-09-30T23:00:00.000Z', '2026-12-06T00:00:00.000Z');
    assert.ok(before > 0);
    assert.equal(d.numbers.before.total, before);
    assert.equal(d.numbers.now.total, counted('2026-12-15T00:00:00.000Z', '2026-12-15T10:00:00.000Z'));
  });

  test('in Peak with no earlier Peak: against the 30 days before it started', async () => {
    pastPeriod('quiet', '2026-10-01', '2026-12-05'); // a different mode does not count
    await app.call('POST', '/api/modes/periods', { body: { mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' }, staff: CARMEN });
    const d = await decisions();
    assert.equal(d.periods.before, 'the 30 days before Peak started');
    assert.equal(d.numbers.before.total, counted('2026-11-15T00:00:00.000Z', '2026-12-15T00:00:00.000Z'));
  });
});
