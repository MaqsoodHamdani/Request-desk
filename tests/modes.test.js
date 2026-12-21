import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { dueAt, finishDueAt, limits, modeAt } from '../server/domain/targets.js';
import { startApp, ANA, JAVIER, CARMEN } from './helpers.js';

const PEAK = [{ mode: 'peak', startsOn: '2027-06-01', endsOn: '2027-08-31' }];

describe('operating modes: settings', () => {
  test('with no mode, the standard targets apply', () => {
    assert.equal(dueAt('normal', '2026-12-15T10:00:00Z', 'PT'), dueAt('normal', '2026-12-15T10:00:00Z', 'PT', 'standard'));
    assert.equal(modeAt([], '2027-07-01T10:00:00Z', 'PT'), 'standard');
  });

  test('staff scale with the work, so Normal is promised the same in every mode; at Peak, Low may wait', () => {
    // Tuesday 15 Dec 2026, 10:00 in Lisbon.
    const at = '2026-12-15T10:00:00Z';
    for (const mode of ['standard', 'peak', 'quiet']) {
      assert.equal(dueAt('normal', at, 'PT', mode), '2026-12-17T10:00:00.000Z');
      assert.equal(finishDueAt('normal', at, mode), '2026-12-22T10:00:00.000Z');
    }
    assert.equal(dueAt('low', at, 'PT', 'standard'), '2026-12-22T10:00:00.000Z'); // 5 working days
    assert.equal(dueAt('low', at, 'PT', 'quiet'), '2026-12-22T10:00:00.000Z');
    assert.equal(dueAt('low', at, 'PT', 'peak'), '2026-12-29T10:00:00.000Z'); // 10 working days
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

  test('a request arriving in Peak keeps Peak: the same promise for Normal, more time for Low', async () => {
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' })).status, 201);
    const r = await newRequest();
    assert.equal(r.level, 'normal');
    assert.equal(r.mode, 'peak');
    assert.equal(r.dueAt, dueAt('normal', r.receivedAt, 'PT', 'standard')); // staff scale with the work
    await app.call('POST', `/api/requests/${r.id}/level`, { body: { level: 'low', reason: 'Cosmetic only' }, staff: CARMEN });
    const low = await app.detail(r.id);
    assert.equal(low.dueAt, dueAt('low', r.receivedAt, 'PT', 'peak')); // 10 working days, not 5
    assert.notEqual(low.dueAt, dueAt('low', r.receivedAt, 'PT', 'standard'));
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
    assert.equal((await addPeriod({ mode: 'peak', startsOn: '2026-12-20', endsOn: '2027-01-04' })).status, 201);
    const m = await modes();
    assert.equal(m.current.mode, 'standard');
    assert.deepEqual(m.switches.map((s) => [s.on, s.from, s.to]), [['2026-12-20', 'standard', 'peak'], ['2027-01-05', 'peak', 'quiet'], ['2027-02-02', 'quiet', 'standard']]);
    const [toPeak, , toStandard] = m.switches;
    assert.deepEqual(toPeak.changes.find((c) => c.setting === 'Low: start within'), { setting: 'Low: start within', before: '5 working days', after: '10 working days' });
    assert.ok(!toPeak.changes.some((c) => /^Normal/.test(c.setting))); // the promise for Normal never changes
    assert.ok(!toPeak.changes.some((c) => /Emergency|Urgent/.test(c.setting)));
    assert.deepEqual(toStandard.changes, []); // Quiet changes the rules that apply, not the deadlines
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

describe('operating modes: seasonal staff', () => {
  // Rui Santos (4) is a seasonal coordinator in the sample data. NOW is Tuesday 15 Dec 2026.
  const RUI = 4;
  let app;
  beforeEach(async () => { app = await startApp(); });
  afterEach(() => app.close());

  const lastDay = (who, endsOn, staff = CARMEN) => app.call('PATCH', `/api/staff/${who}`, { body: { endsOn }, staff });
  const handOver = (fromId, toId, what = { properties: true }) => app.call('POST', '/api/handover', { body: { fromId, toId, ...what }, staff: CARMEN });
  const skipDays = async (n) => { for (let i = 0; i < n; i++) await app.call('POST', '/api/demo/skip', { body: { hours: 24 }, staff: CARMEN }); };
  const people = () => app.db.prepare('SELECT id, ref, main_staff_id AS main, backup_staff_id AS backup FROM properties ORDER BY id').all();
  const peopleOf = (who) => people().filter((p) => p.main === who || p.backup === who);
  const changesAt = (ids) => app.db.prepare(`SELECT COUNT(*) AS n FROM activity WHERE type = 'people_changed' AND property_id IN (${ids.join(',')})`).get().n;

  test('properties handed to a seasonal person go back the day after their last day', async () => {
    assert.equal((await lastDay(RUI, '2026-12-16')).status, 200);
    const javiers = peopleOf(JAVIER);
    assert.equal((await handOver(JAVIER, RUI)).status, 200);
    assert.equal(peopleOf(JAVIER).length, 0);

    await skipDays(1); // 16 Dec: Rui's last day, still his
    assert.equal(peopleOf(RUI).length, javiers.length);
    await skipDays(1); // 17 Dec: back with Javier, in the same places
    assert.deepEqual(peopleOf(JAVIER), javiers);
    assert.equal(peopleOf(RUI).length, 0);
  });

  test('running the return again changes nothing more', async () => {
    await lastDay(RUI, '2026-12-15');
    const ids = peopleOf(JAVIER).map((p) => p.id);
    await handOver(JAVIER, RUI);
    await skipDays(1);
    const after = changesAt(ids);
    await skipDays(1);
    await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN });
    assert.equal(changesAt(ids), after);
  });

  test('a property moved by hand in the meantime is left alone', async () => {
    await lastDay(RUI, '2026-12-15');
    const [p] = peopleOf(JAVIER).filter((x) => x.main === JAVIER);
    await handOver(JAVIER, RUI);
    assert.equal((await app.call('PATCH', `/api/properties/${p.id}`, { body: { mainStaffId: ANA }, staff: CARMEN })).status, 200);
    await skipDays(1);
    assert.equal(people().find((x) => x.id === p.id).main, ANA);
  });

  test('when the person it returns to has left too, the property goes to the team lead and says so', async () => {
    await lastDay(JAVIER, '2026-12-15');
    await lastDay(RUI, '2026-12-16');
    const mains = peopleOf(JAVIER).filter((x) => x.main === JAVIER).map((x) => x.id);
    await handOver(JAVIER, RUI);
    await skipDays(2);
    for (const id of mains) assert.equal(people().find((x) => x.id === id).main, CARMEN);
    assert.equal(peopleOf(RUI).length + peopleOf(JAVIER).length, 0);
    const why = app.db.prepare("SELECT reason FROM activity WHERE type = 'people_changed' AND property_id = ? ORDER BY id DESC LIMIT 1").get(mains[0]).reason;
    assert.match(why, /team lead/);
  });

  test('open requests go back with the properties', async () => {
    await lastDay(RUI, '2026-12-15');
    const open = app.db.prepare("SELECT id FROM requests WHERE assignee_id = ? AND status <> 'closed'").all(JAVIER).map((r) => r.id);
    assert.ok(open.length);
    await handOver(JAVIER, RUI, { properties: true, requests: true });
    await skipDays(1);
    for (const id of open) assert.equal((await app.detail(id)).assignee?.id, JAVIER);
  });

  test('a seasonal person cannot sign in after their last day', async () => {
    await lastDay(RUI, '2026-12-15');
    const login = () => fetch(`${app.base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'rui@desk.test', password: 'demo' }) });
    const res = await login();
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    await skipDays(1);
    assert.equal((await login()).status, 401);
    assert.equal((await fetch(`${app.base}/api/me`, { headers: { cookie } })).status, 401);
  });

  test('only the team lead sets a last day, not for a team lead and not in the past', async () => {
    assert.equal((await lastDay(RUI, '2026-12-20', ANA)).status, 403);
    assert.equal((await lastDay(CARMEN, '2026-12-20')).status, 400);
    assert.equal((await lastDay(RUI, '2026-12-14')).status, 400);
    assert.equal((await lastDay(RUI, null)).status, 200); // stays on
  });

  test('the Modes page lists who leaves and where each property goes back', async () => {
    await lastDay(RUI, '2026-12-20');
    await handOver(JAVIER, RUI);
    const { staffEnding } = (await app.call('GET', '/api/modes')).body;
    const rui = staffEnding.find((s) => s.name === 'Rui Santos');
    assert.equal(rui.endsOn, '2026-12-20');
    assert.equal(rui.returns.length, peopleOf(RUI).length);
    assert.ok(rui.returns.every((r) => r.to === 'Javier Ruiz'));
  });
});

describe('operating modes: rules by mode', () => {
  let app;
  beforeEach(async () => { app = await startApp(); });
  afterEach(() => app.close());

  const ask = async () => {
    const r = (await app.call('POST', '/api/requests', { body: { text: 'The bathroom extractor fan is noisy', channel: 'phone', propertyId: app.propertyId('LIS-007') }, staff: CARMEN })).body;
    return (await app.call('POST', `/api/requests/${r.id}/decisions`, { body: { type: 'spending', question: 'Replace the fan', costCents: 70000 }, staff: CARMEN })).body;
  };

  test('a rule limited to Peak applies only while Peak is in force', async () => {
    const rule = await app.call('POST', '/api/rules', { body: { type: 'spending', upToCents: 100000, action: 'approve', mode: 'peak' }, staff: CARMEN });
    assert.equal(rule.status, 201);
    assert.match(rule.body.text, /Peak only/);
    assert.equal((await ask()).status, 'waiting');
    await app.call('POST', '/api/modes/periods', { body: { mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' }, staff: CARMEN });
    assert.equal((await ask()).status, 'approved');
  });

  test('a rule for one mode does not replace the same rule for every mode', async () => {
    const always = (await app.call('POST', '/api/rules', { body: { type: 'spending', upToCents: 100000, action: 'approve' }, staff: CARMEN })).body;
    const quiet = (await app.call('POST', '/api/rules', { body: { type: 'spending', upToCents: 100000, action: 'approve', mode: 'quiet' }, staff: CARMEN })).body;
    const live = (await app.call('GET', '/api/rules')).body.rules.map((r) => r.id);
    assert.ok(live.includes(always.id) && live.includes(quiet.id));
  });

  test('a rule for one mode wins over a newer rule for every mode', async () => {
    await app.call('POST', '/api/rules', { body: { type: 'spending', overCents: 10000, action: 'lead', mode: 'peak' }, staff: CARMEN });
    await app.call('POST', '/api/rules', { body: { type: 'spending', upToCents: 100000, action: 'approve' }, staff: CARMEN });
    assert.equal((await ask()).status, 'approved');
    await app.call('POST', '/api/modes/periods', { body: { mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' }, staff: CARMEN });
    assert.equal((await ask()).status, 'waiting');
  });

  test('the sample rules approve more at Peak and less when it is Quiet', async () => {
    const answer = async (costCents) => {
      const r = (await app.call('POST', '/api/requests', { body: { text: 'The bathroom extractor fan is noisy', channel: 'phone', propertyId: app.propertyId('LIS-007') }, staff: CARMEN })).body;
      return (await app.call('POST', `/api/requests/${r.id}/decisions`, { body: { type: 'spending', question: 'Replace the fan', costCents }, staff: CARMEN })).body.status;
    };
    const all = async () => [await answer(8000), await answer(15000), await answer(35000), await answer(45000)];
    assert.deepEqual(await all(), ['approved', 'approved', 'waiting', 'waiting']);
    const { body: period } = await app.call('POST', '/api/modes/periods', { body: { mode: 'peak', startsOn: '2026-12-15', endsOn: '2026-12-31' }, staff: CARMEN });
    assert.deepEqual(await all(), ['approved', 'approved', 'approved', 'waiting']);
    await app.call('DELETE', `/api/modes/periods/${period.id}`, { staff: CARMEN });
    await app.call('POST', '/api/modes/periods', { body: { mode: 'quiet', startsOn: '2026-12-15', endsOn: '2026-12-31' }, staff: CARMEN });
    assert.deepEqual(await all(), ['approved', 'waiting', 'waiting', 'waiting']);
  });

  test('each switch lists the rules it turns on and off', async () => {
    const { body: rule } = await app.call('POST', '/api/rules', { body: { type: 'spending', upToCents: 100000, action: 'approve', mode: 'quiet' }, staff: CARMEN });
    const [toQuiet, back] = (await app.call('GET', '/api/modes')).body.switches;
    assert.deepEqual(toQuiet.rulesOn, [rule.text]);
    assert.deepEqual(back.rulesOff, [rule.text]);
  });
});

describe('operating modes: a property\'s current use', () => {
  let app, propertyId, main;
  beforeEach(async () => {
    app = await startApp();
    ({ id: propertyId, main_staff_id: main } = app.db.prepare("SELECT id, main_staff_id FROM properties WHERE ref = 'LIS-007'").get());
  });
  afterEach(() => app.close());

  const setUse = (body, staff = CARMEN) => app.call('POST', `/api/properties/${propertyId}/uses`, { body, staff });
  const property = async () => (await app.call('GET', `/api/properties/${propertyId}`)).body;
  const skipDays = async (n) => { for (let i = 0; i < n; i++) await app.call('POST', '/api/demo/skip', { body: { hours: 24 }, staff: CARMEN }); };

  test('a use shows while it is current, and stays in the history after it ends', async () => {
    assert.equal((await setUse({ use: 'holiday_let', startsOn: '2026-12-01', endsOn: '2026-12-16' })).status, 201);
    assert.deepEqual((await property()).currentUse, { use: 'holiday_let', label: 'Holiday let', startsOn: '2026-12-01', endsOn: '2026-12-16' });
    await skipDays(2);
    const p = await property();
    assert.equal(p.currentUse, null);
    assert.deepEqual(p.uses.map((u) => u.use), ['holiday_let']);
  });

  test('a use with no last day carries on', async () => {
    await setUse({ use: 'monthly_let', startsOn: '2026-12-15', endsOn: null });
    await skipDays(3);
    assert.equal((await property()).currentUse.use, 'monthly_let');
  });

  test('only the main person or the team lead sets it', async () => {
    const other = main === ANA ? JAVIER : ANA;
    assert.equal((await setUse({ use: 'holiday_let', startsOn: '2026-12-15', endsOn: '2026-12-31' }, other)).status, 403);
    assert.equal((await setUse({ use: 'holiday_let', startsOn: '2026-12-15', endsOn: '2026-12-31' }, main)).status, 201);
  });

  test('uses may not overlap, and each one is in the property log', async () => {
    await setUse({ use: 'holiday_let', startsOn: '2026-12-15', endsOn: '2026-12-31' });
    assert.equal((await setUse({ use: 'monthly_let', startsOn: '2026-12-31', endsOn: '2027-03-31' })).status, 400);
    assert.equal((await setUse({ use: 'monthly_let', startsOn: '2027-01-01', endsOn: null })).status, 201);
    assert.equal((await setUse({ use: 'storage', startsOn: '2027-06-01', endsOn: null })).status, 400);
    const logged = app.db.prepare("SELECT COUNT(*) AS n FROM activity WHERE type = 'use_changed' AND property_id = ?").get(propertyId).n;
    assert.equal(logged, 2);
  });

  test('the request page shows the property\'s current use', async () => {
    await setUse({ use: 'holiday_let', startsOn: '2026-12-01', endsOn: '2026-12-31' });
    const r = (await app.call('POST', '/api/requests', { body: { text: 'The bathroom extractor fan is noisy', channel: 'phone', propertyId }, staff: CARMEN })).body;
    assert.equal((await app.detail(r.id)).knowledge.use.label, 'Holiday let');
  });

  test('the Modes page lists the uses that end', async () => {
    await setUse({ use: 'holiday_let', startsOn: '2026-12-01', endsOn: '2026-12-31' });
    const { usesEnding } = (await app.call('GET', '/api/modes')).body;
    assert.deepEqual(usesEnding, [{ ref: 'LIS-007', label: 'Holiday let', endsOn: '2026-12-31' }]);
  });
});
