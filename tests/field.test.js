import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { travel, dayLoad, placingOrder, propose, activeOn, zoneDay, windowClash, holdFor, estimate } from '../server/domain/plan.js';
import { finishDueAt } from '../server/domain/targets.js';
import { startApp, ANA, CARMEN, JAVIER } from './helpers.js';

// A Lisbon day. Nuno and Marco do maintenance, Inês cleans.
const DAY = '2026-12-15';
const NUNO = { id: 11, name: 'Nuno Pires', skill: 'maintenance', homeZone: 'lis-centre', hoursPerDay: 8 };
const MARCO = { id: 12, name: 'Marco Dias', skill: 'maintenance', homeZone: 'lis-east', hoursPerDay: 8 };
const INES = { id: 13, name: 'Inês Rocha', skill: 'cleaning', homeZone: 'lis-west', hoursPerDay: 7 };

let next = 1;
const visit = (v) => ({ id: next++, zone: 'lis-centre', minutes: 60, skill: 'maintenance', fixed: false, locked: false, level: null, dueAt: null,
  importance: 'standard', country: 'PT', assigneeId: null, label: `Visit ${next}`, ...v });

describe('field: travel and a day\'s load', () => {
  test('travel is short inside a zone, longer between zones, and impossible between cities', () => {
    assert.equal(travel('lis-centre', 'lis-centre'), 15);
    assert.equal(travel('lis-centre', 'lis-east'), 45);
    assert.equal(travel('lis-centre', 'opo-centre'), null);
  });

  test('the first and last trips of the day count, as well as those between visits', () => {
    const load = dayLoad(NUNO, [visit({ zone: 'lis-east' }), visit({ zone: 'lis-east' })]);
    assert.equal(load.travel, 45 + 15 + 45); // home to east, east to east, east back home
    assert.equal(load.work, 120);
    assert.equal(load.total, 225);
    assert.equal(load.capacity, 480);
    assert.equal(load.over, false);
  });

  test('a day with more work and travel than hours is flagged', () => {
    const load = dayLoad(NUNO, [visit({ minutes: 240 }), visit({ minutes: 200 })]); // 440 of work and 45 of travel
    assert.equal(load.total, 485);
    assert.equal(load.over, true);
  });

  test('visits in one zone are done together', () => {
    const load = dayLoad(NUNO, [visit({ zone: 'lis-east', label: 'a' }), visit({ zone: 'lis-west', label: 'b' }), visit({ zone: 'lis-east', label: 'c' })]);
    assert.deepEqual(load.stops.map((s) => s.label), ['a', 'c', 'b']);
  });

  test('a seasonal person works only between their first and last day', () => {
    const rui = { ...MARCO, startsOn: '2026-12-01', endsOn: '2026-12-20' };
    assert.equal(activeOn(rui, '2026-11-30'), false);
    assert.equal(activeOn(rui, '2026-12-20'), true);
    assert.equal(activeOn(rui, '2026-12-21'), false);
    assert.equal(activeOn(NUNO, '2030-01-01'), true);
  });
});

describe('field: placing order', () => {
  const sorted = (...vs) => vs.sort(placingOrder).map((v) => v.label);

  test('emergencies first, then fixed visits, then the rest', () => {
    assert.deepEqual(sorted(visit({ label: 'flexible' }), visit({ label: 'fixed', fixed: true }), visit({ label: 'emergency', level: 'emergency' })),
      ['emergency', 'fixed', 'flexible']);
  });

  test('reactive visits go by deadline, then priority, then importance', () => {
    assert.deepEqual(sorted(
      visit({ label: 'normal, later', level: 'normal', dueAt: '2026-12-18T10:00:00Z' }),
      visit({ label: 'low, sooner', level: 'low', dueAt: '2026-12-16T10:00:00Z' }),
      visit({ label: 'no deadline' }),
    ), ['low, sooner', 'normal, later', 'no deadline']);
  });

  test('importance never outranks a higher priority level', () => {
    const due = '2026-12-17T10:00:00Z';
    assert.deepEqual(sorted(visit({ label: 'low, key', level: 'low', dueAt: due, importance: 'key' }), visit({ label: 'normal', level: 'normal', dueAt: due })),
      ['normal', 'low, key']);
    assert.deepEqual(sorted(visit({ label: 'low', level: 'low', dueAt: due }), visit({ label: 'low, key', level: 'low', dueAt: due, importance: 'key' })),
      ['low, key', 'low']);
  });
});

describe('field: competing claims', () => {
  const sorted = (...v) => v.sort(placingOrder).map((x) => x.label);
  const at = (h) => `2026-12-18T${h}:00:00Z`;

  test('due the same day with the same priority, a key property goes first whatever the hour', () => {
    const plain = (x) => visit({ label: 'standard', level: 'normal', dueAt: at('09'), ...x });
    const key = (x) => visit({ label: 'key', level: 'normal', dueAt: at('16'), importance: 'key', ...x });
    assert.deepEqual(sorted(plain(), key()), ['key', 'standard']);
    assert.deepEqual(sorted(key({ level: 'low' }), plain()), ['standard', 'key']); // never above a higher priority
    assert.deepEqual(sorted(key({ dueAt: '2026-12-19T09:00:00Z' }), plain()), ['standard', 'key']); // nor above an earlier day
    assert.deepEqual(sorted(plain({ label: 'later', dueAt: at('15') }), plain()), ['standard', 'later']); // both standard: the hour decides
  });

  test('among emergencies, danger to life goes first, then the oldest; importance never decides', () => {
    const flood = visit({ label: 'flood', level: 'emergency', safetyHazard: 'flooding', dueAt: at('09'), importance: 'key' });
    const gas = visit({ label: 'gas', level: 'emergency', safetyHazard: 'gas', dueAt: at('12') });
    const old = visit({ label: 'older flood', level: 'emergency', safetyHazard: 'flooding', dueAt: at('08') });
    assert.deepEqual(sorted(flood, gas, old), ['gas', 'older flood', 'flood']);
  });

  const cleaning = (label, windowFrom, windowTo, minutes = 120, x = {}) => visit({ label, skill: 'cleaning', zone: 'lis-west', fixed: true, windowFrom, windowTo, minutes, ...x });

  test('fixed visits must fit in their windows, with the drive between them', () => {
    const a = cleaning('A', '10:00', '13:00');
    assert.equal(windowClash(INES, [a, cleaning('B', '12:00', '16:00')]), null); // 10:00–12:00, then 12:15–14:15
    assert.deepEqual(windowClash(INES, [a, cleaning('B', '10:00', '13:00')]).map((v) => v.label), ['A', 'B']);
    assert.equal(windowClash(INES, [cleaning('B', '10:00', '12:15', 60), cleaning('A', '10:00', '13:00', 60)]), null);
    // 10:00–11:00, a 45 minute drive to another zone, and no time left before 12:30.
    assert.equal(windowClash(INES, [cleaning('A', '10:00', '11:00', 60), cleaning('B', '10:00', '12:30', 60, { zone: 'lis-east' })]).length, 2);
    // Each pair fits, all three don't.
    assert.equal(windowClash(INES, [a, cleaning('B', '10:00', '14:30'), cleaning('C', '10:00', '14:30')]).length, 3);
    assert.equal(windowClash(INES, [a, visit({ zone: 'lis-west', minutes: 300 })]), null); // flexible work has no window
  });

  test('a fixed visit goes to whoever can make its window, and says why the other can\'t', () => {
    const PAULA = { ...INES, id: 14, name: 'Paula Gomes', homeZone: 'lis-centre' };
    const visits = [cleaning('Changeover at LIS-016', '10:00', '13:00', 120, { assigneeId: INES.id })];
    const waiting = cleaning('Changeover at LIS-038', '10:00', '13:00');
    const p = propose({ day: DAY, people: [INES, PAULA], visits, visit: waiting });
    assert.equal(p.to.id, PAULA.id);
    assert.match(p.fails[0].why, /10:00–13:00.*Changeover at LIS-016/);
    const alone = propose({ day: DAY, people: [INES], visits, visit: waiting });
    assert.equal(alone.to, null);
    assert.match(alone.reason, /No plan works/);
  });
});

describe('field: placing an emergency', () => {
  const emergency = () => visit({ label: 'Flood at LIS-019', level: 'emergency', minutes: 90, dueAt: '2026-12-16T10:00:00Z' });

  test('it goes to someone with room, and nothing else moves', () => {
    const visits = [visit({ assigneeId: NUNO.id, minutes: 300 }), visit({ assigneeId: MARCO.id, minutes: 60 })];
    const p = propose({ day: DAY, people: [NUNO, MARCO, INES], visits, visit: emergency() });
    assert.equal(p.to.id, MARCO.id);
    assert.deepEqual(p.moves, []);
  });

  test('a full day makes room by moving a flexible inspection, never a fixed changeover', () => {
    const changeover = visit({ label: 'Changeover', fixed: true, minutes: 240, assigneeId: NUNO.id });
    const inspection = visit({ label: 'Inspection', minutes: 150, assigneeId: NUNO.id });
    const marcoFull = visit({ label: 'Marco\'s day', fixed: true, minutes: 400, zone: 'lis-east', assigneeId: MARCO.id });
    const p = propose({ day: DAY, people: [NUNO, MARCO], visits: [changeover, inspection, marcoFull], visit: emergency() });
    assert.equal(p.to.id, NUNO.id);
    assert.deepEqual(p.moves.map((m) => [m.visitId, m.day]), [[inspection.id, '2026-12-16']]);
    assert.match(p.moves[0].reason, /flexible/i);
  });

  test('a moved visit goes to a colleague with room today before it waits for tomorrow', () => {
    const nuno = [visit({ fixed: true, minutes: 240, assigneeId: NUNO.id }), visit({ label: 'Inspection', minutes: 150, assigneeId: NUNO.id })];
    const marco = [visit({ fixed: true, minutes: 210, zone: 'lis-east', assigneeId: MARCO.id })]; // room for the inspection, not the emergency
    const p = propose({ day: DAY, people: [NUNO, MARCO], visits: [...nuno, ...marco], visit: { ...emergency(), minutes: 180 } });
    assert.equal(p.to.id, NUNO.id);
    assert.deepEqual(p.moves.map((m) => [m.toId, m.day]), [[MARCO.id, DAY]]);
  });

  test('the least urgent flexible visit moves first, and one due today never waits for tomorrow', () => {
    const fixed = visit({ fixed: true, minutes: 240, assigneeId: NUNO.id });
    const dueToday = visit({ label: 'due today', minutes: 120, level: 'normal', dueAt: '2026-12-15T17:00:00Z', assigneeId: NUNO.id });
    const noDeadline = visit({ label: 'no deadline', minutes: 30, assigneeId: NUNO.id });
    const p = propose({ day: DAY, people: [NUNO], visits: [fixed, dueToday, noDeadline], visit: emergency() });
    assert.equal(p.to, null); // moving 'no deadline' frees too little, and 'due today' can't wait
    assert.match(p.fails[0].why, /due today/);
  });

  test('when only fixed work fills the day, no plan works and it says who is full with what', () => {
    const visits = [visit({ label: 'Changeover at LIS-014', fixed: true, minutes: 420, assigneeId: NUNO.id }),
      visit({ label: 'Boiler service at LIS-022', fixed: true, minutes: 420, zone: 'lis-east', assigneeId: MARCO.id })];
    const p = propose({ day: DAY, people: [NUNO, MARCO, INES], visits, visit: emergency() });
    assert.equal(p.to, null);
    assert.deepEqual(p.moves, []);
    assert.deepEqual(p.fails.map((f) => f.name), ['Nuno Pires', 'Marco Dias']); // Inês cleans: not asked
    assert.match(p.fails[0].why, /Changeover at LIS-014/);
  });

  test('nobody who does the work, or nobody in that city, is said plainly', () => {
    const p = propose({ day: DAY, people: [INES], visits: [], visit: emergency() });
    assert.equal(p.to, null);
    assert.match(p.reason, /nobody/i);
  });

  test('someone not working that day is not used', () => {
    const p = propose({ day: DAY, people: [{ ...MARCO, endsOn: '2026-12-14' }], visits: [], visit: emergency() });
    assert.equal(p.to, null);
  });
});

describe('field: visits through the app', () => {
  // NOW is Tuesday 15 Dec 2026, 10:00 in Lisbon. The seed plans the day nearly full.
  let app;
  beforeEach(async () => { app = await startApp(); });
  afterEach(() => app.close());

  const board = async (day = '2026-12-15', staff = CARMEN) => (await app.call('GET', `/api/field?day=${day}`, { staff })).body;
  const person = (b, name) => b.people.find((p) => p.name === name);
  const requestAt = async (ref) => (await app.find(ref)).id;
  const send = async (requestId, body = {}, staff = CARMEN) => { await app.own(requestId, staff); return app.call('POST', `/api/requests/${requestId}/visits`, { body, staff }); };
  const flood = async () => {
    const { body } = await app.inbound({ from: '+351 916 220 419', text: 'Water is pouring through the bathroom ceiling' });
    return body.requestId;
  };
  /** Confirms a choice from the scheduler's list: the recommended one unless another is given. */
  const confirm = (visitId, p, staff = CARMEN) => app.call('POST', '/api/field/confirm', { body: { visitId, toId: p.to?.id ?? 1, day: p.day, expect: p.expect ?? 'none' }, staff });

  test('one request can have two visits, done by different people', async () => {
    const id = await requestAt('LIS-011'); // Ana's, and Marco goes today
    assert.deepEqual((await app.detail(id)).visits.map((v) => v.assignee?.name), ['Marco Dias']);
    const { status, body: added } = await send(id, { minutes: 60 });
    assert.equal(status, 201);
    assert.equal(added.assignee, null);
    const nuno = person(await board(), 'Nuno Pires');
    assert.equal((await app.call('PATCH', `/api/visits/${added.id}`, { body: { assigneeId: nuno.id }, staff: CARMEN })).status, 400); // his day is full
    assert.equal((await app.call('PATCH', `/api/visits/${added.id}`, { body: { assigneeId: nuno.id, day: '2026-12-16' }, staff: CARMEN })).status, 200);
    assert.deepEqual((await app.detail(id)).visits.map((v) => v.assignee?.name), ['Marco Dias', 'Nuno Pires']);
  });

  test('a request\'s visit is due when the request must be finished, also after its priority changes', async () => {
    const id = await requestAt('LIS-011');
    const r = await app.detail(id);
    assert.equal(r.visits[0].dueAt, finishDueAt(r.level, r.receivedAt, r.mode));
    await app.call('POST', `/api/requests/${id}/level`, { body: { level: 'urgent', reason: 'Water reaching the floor below' }, staff: CARMEN });
    assert.equal((await app.detail(id)).visits[0].dueAt, finishDueAt('urgent', r.receivedAt, r.mode));
  });

  test('a deadline the team lead sets wins, until it is taken off', async () => {
    const id = await requestAt('LIS-011');
    const [v] = (await app.detail(id)).visits;
    const set = (dueAt, staff = CARMEN) => app.call('PATCH', `/api/visits/${v.id}`, { body: { dueAt }, staff });
    assert.equal((await set('2026-12-20T18:00:00.000Z', ANA)).status, 403);
    assert.equal((await set('2026-12-20T18:00:00.000Z')).status, 200);
    assert.deepEqual([(await app.detail(id)).visits[0].dueAt, (await app.detail(id)).visits[0].dueSet], ['2026-12-20T18:00:00.000Z', true]);
    await set(null);
    assert.equal((await app.detail(id)).visits[0].dueAt, v.dueAt);
  });

  test('the board shows each person\'s hours, travel included, and why each visit is where it is', async () => {
    const b = await board();
    const marco = person(b, 'Marco Dias');
    assert.equal(marco.load.capacity, 480);
    assert.equal(marco.load.over, false);
    assert.ok(marco.load.travel > 0);
    assert.ok(marco.stops.every((s) => s.why));
    assert.match(marco.stops.find((s) => s.fixed).why, /Fixed/);
    assert.equal((await app.call('GET', '/api/field?day=2026-12-15', { staff: ANA })).status, 200); // coordinators see who is busy too
  });

  test('an emergency gets a draft that moves a flexible visit, and nothing changes until the request\'s owner confirms', async () => {
    const id = await flood();
    const { body: v } = await send(id, { minutes: 90 }, ANA);
    const before = await board();
    const waiting = before.waiting.find((w) => w.visit.id === v.id);
    assert.equal(waiting.proposal.to.name, 'Marco Dias');
    assert.equal(waiting.proposal.moves.length, 1);
    const [move] = waiting.proposal.moves;
    assert.match(move.label, /Yearly safety inspection/);
    assert.equal(move.toName, 'Nuno Pires');
    const fixedBefore = before.people.flatMap((p) => p.stops.filter((s) => s.fixed).map((s) => [s.id, p.id, s.windowFrom]));

    // Looking twice changes nothing.
    assert.deepEqual((await board()).people, before.people);
    assert.equal((await app.detail(id)).visits[0].assignee, null);

    assert.equal((await confirm(v.id, { ...waiting.proposal, expect: 'stale' }, ANA)).status, 409);
    assert.equal((await confirm(v.id, waiting.proposal, JAVIER)).status, 404); // not his request: he doesn't even see it
    assert.equal((await confirm(v.id, waiting.proposal, ANA)).status, 200); // hers: no team lead needed
    const after = await board();
    assert.equal((await app.detail(id)).visits[0].assignee.name, 'Marco Dias');
    assert.ok(person(after, 'Nuno Pires').stops.some((s) => s.id === move.visitId));
    assert.deepEqual(after.waiting, []);
    assert.deepEqual(after.people.flatMap((p) => p.stops.filter((s) => s.fixed).map((s) => [s.id, p.id, s.windowFrom])), fixedBefore);
    const log = (await app.call('GET', `/api/properties/${app.propertyId('LIS-003')}`)).body.log;
    const moved = log.find((a) => a.type === 'visit_assigned' && /Rescheduled by the scheduler to make room for/.test(a.reason));
    assert.match(moved.reason, /room.*Confirmed by Ana Costa/);
    assert.equal(moved.actor ?? moved.actorName ?? null, null); // the scheduler's doing, not a colleague's
    assert.ok((await app.detail(id)).activity.some((a) => a.type === 'visit_assigned' && /^.*Planned by the scheduler: Marco Dias has room once 1 visit moves/.test(a.reason)));
  });

  test('a flexible visit can change until 18:00 the evening before, and never once someone is on site', async () => {
    const id = await requestAt('LIS-011');
    const [v] = (await app.detail(id)).visits; // Marco's, today
    assert.match((await app.call('PATCH', `/api/visits/${v.id}`, { body: { day: '2026-12-16', reason: 'Tenant is out today' }, staff: ANA })).body.error.message, /until 18:00 the evening before/);
    const v2 = (await send(id, { minutes: 30, day: '2026-12-16' }, ANA)).body;
    const nuno = person(await board(), 'Nuno Pires').id, marco = person(await board(), 'Marco Dias').id;
    assert.equal((await app.call('PATCH', `/api/visits/${v2.id}`, { body: { assigneeId: nuno }, staff: ANA })).status, 200); // placing: no reason needed
    assert.ok((await app.detail(id)).visits.find((x) => x.id === v2.id).changeBy.startsWith('2026-12-15T18:00'));
    assert.equal((await app.call('PATCH', `/api/visits/${v2.id}`, { body: { assigneeId: marco }, staff: ANA })).status, 400); // changing: say why
    assert.equal((await app.call('PATCH', `/api/visits/${v2.id}`, { body: { assigneeId: marco, reason: 'Marco knows this boiler' }, staff: ANA })).status, 200);
    await app.call('POST', `/api/visits/${v2.id}/arrived`, { staff: ANA });
    assert.equal((await app.call('PATCH', `/api/visits/${v2.id}`, { body: { assigneeId: nuno, reason: 'Swap after all' }, staff: CARMEN })).status, 409);
  });

  test('a visit\'s length is learned from how long the last ones of its kind took', async () => {
    assert.deepEqual(estimate('normal', [50, 70]), { minutes: 60, from: 0 }); // too few: the set length
    assert.deepEqual(estimate('emergency', []), { minutes: 90, from: 0 });
    assert.deepEqual(estimate('normal', [40, 200, 70]), { minutes: 75, from: 3 }); // the middle one, so one long job doesn't skew it
    assert.deepEqual(estimate('normal', [40, 50, 70, 80]), { minutes: 60, from: 4 }); // two middles: their average, to 15 minutes
    assert.deepEqual(estimate('normal', [1, 2, 3]), { minutes: 15, from: 3 });

    const id = await flood(); // heating has history in the sample data; a new kind of job starts from the set length
    app.db.prepare("UPDATE requests SET category = 'heating', level = 'urgent' WHERE id = ?").run(id);
    const r = await app.detail(id);
    assert.deepEqual(r.estimate, { minutes: 90, from: 7 });
    const { body: v } = await send(id, {}, ANA);
    assert.equal(v.minutes, 90);
    await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN });
    app.db.prepare("UPDATE visits SET assignee_id = (SELECT id FROM staff WHERE name = 'Nuno Pires'), day = '2026-12-15', arrived_at = '2026-12-15T10:00:00.000Z', finished_at = '2026-12-15T11:10:00.000Z' WHERE id = ?").run(v.id);
    assert.equal((await app.detail(id)).visits.find((x) => x.id === v.id).took, 70);
    assert.deepEqual((await app.detail(id)).estimate, { minutes: 90, from: 8 });
  });

  test('the scheduler lists everyone who could go, recommended first, with what each would change', async () => {
    const id = await flood();
    const { body: v } = await send(id, { minutes: 90 }, ANA);
    assert.equal((await app.call('GET', `/api/visits/${v.id}/choices`, { staff: JAVIER })).status, 404);
    const { status, body } = await app.call('GET', `/api/visits/${v.id}/choices`, { staff: ANA });
    assert.equal(status, 200);
    const [best] = body.choices;
    assert.equal(best.to.name, 'Marco Dias');
    assert.equal(best.moves.length, 1);
    assert.match(best.reason, /has room once 1 visit moves/);
    for (const k of ['visits', 'free', 'freeAfter', 'drive', 'zones', 'expect']) assert.ok(k in best, k);
    assert.equal(best.visits, 5); // his day before this one
    // Nothing was placed by looking.
    assert.equal((await app.detail(id)).visits[0].assignee, null);
  });

  test('assign someone in one step: the scheduler answers before a visit exists, and confirming makes and places it', async () => {
    const id = await flood();
    await app.own(id, ANA); const { status, body: p } = await app.call('GET', `/api/requests/${id}/field-choices?minutes=90`, { staff: ANA });
    assert.equal(status, 200);
    assert.equal(p.minutes, 90);
    assert.ok(p.estimate.minutes >= 15);
    const [best] = p.choices;
    assert.equal(best.to.name, 'Marco Dias');
    assert.equal(best.moves.length, 1);
    assert.equal((await app.detail(id)).visits.length, 0); // nothing made by looking
    // A stale choice makes nothing at all.
    assert.equal((await send(id, { minutes: 90, choice: { toId: best.to.id, day: best.day, expect: 'stale' } }, ANA)).status, 409);
    assert.equal((await app.detail(id)).visits.length, 0);
    const { status: made, body: v } = await send(id, { minutes: 90, choice: { toId: best.to.id, day: best.day, expect: best.expect } }, ANA);
    assert.equal(made, 201);
    assert.equal(v.assignee.name, 'Marco Dias');
    const log = (await app.detail(id)).activity.map((a) => a.reason ?? '').join('\n');
    assert.match(log, /Planned by the scheduler: .*Confirmed by Ana/);
  });

  test('when no plan fits, the board says why and the team lead is alerted', async () => {
    app.db.prepare("UPDATE visits SET fixed = 1, window_from = '09:00', window_to = '18:00' WHERE skill = 'maintenance'").run();
    const id = await flood();
    const { body: v } = await send(id, { minutes: 90 });
    const { proposal } = (await board()).waiting.find((w) => w.visit.id === v.id);
    assert.equal(proposal.to, null);
    assert.match(proposal.reason, /No plan works/);
    assert.deepEqual(proposal.fails.map((f) => f.name).sort(), ['Marco Dias', 'Nuno Pires']);
    assert.equal((await confirm(v.id, proposal)).status, 409);
    await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN }); // the test clock stands still: let a moment pass
    const alerts = (await app.call('GET', '/api/alerts')).body.open;
    assert.ok(alerts.some((a) => a.type === 'no_field' && a.request.id === id));
  });

  test('nobody on site within the limit raises an alert, and arriving clears it', async () => {
    const id = await flood();
    const { body: v } = await send(id, { minutes: 90 });
    const { proposal } = (await board()).waiting.find((w) => w.visit.id === v.id);
    await confirm(v.id, proposal);
    const late = async () => (await app.call('GET', '/api/alerts')).body.open.some((a) => a.type === 'not_on_site' && a.request.id === id);
    for (let h = 0; h < 2; h++) await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN });
    assert.equal(await late(), false); // exactly 2 hours: not yet
    await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN });
    assert.equal(await late(), true);
    assert.equal((await app.call('POST', `/api/visits/${v.id}/arrived`, { staff: CARMEN })).status, 200);
    assert.equal(await late(), false);
    assert.ok((await app.detail(id)).visits[0].arrivedAt);
  });

  test('field staff aren\'t offered for requests, and only take work they do', async () => {
    assert.ok(!(await app.call('GET', '/api/staff')).body.some((s) => s.name === 'Nuno Pires'));
    const nuno = person(await board(), 'Nuno Pires');
    assert.notEqual((await app.call('PATCH', `/api/requests/${await requestAt('LIS-007')}`, { body: { assigneeId: nuno.id }, staff: CARMEN })).status, 200);
    const clean = person(await board(), 'Paula Gomes').stops[0];
    assert.equal((await app.call('PATCH', `/api/visits/${clean.id}`, { body: { assigneeId: nuno.id }, staff: CARMEN })).status, 400);
  });

  test('field staff sign in to their own visits only, and what they do reaches the office', async () => {
    const login = await fetch(`${app.base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'marco@field.test', password: 'demo' }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const as = (method, path, body) => fetch(app.base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) })
      .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
    for (const path of ['/api/requests', '/api/field', '/api/properties', '/api/alerts', '/api/status']) assert.equal((await as('GET', path)).status, 403, path);
    assert.equal((await as('GET', '/api/me')).body.role, 'field');

    const mine = (await as('GET', '/api/my-visits')).body;
    assert.equal(mine.name, 'Marco Dias');
    assert.equal(mine.days[0].day, '2026-12-15');
    const todays = mine.days[0].visits;
    assert.deepEqual(todays.map((v) => v.i), todays.map((_, i) => i)); // in the order he drives them
    const heating = todays.find((v) => v.problem); // Ana's request at LIS-011
    assert.match(heating.problem.message, /A luz da casa de banho/);
    assert.ok(heating.problem.tenant.phone && heating.place.access);
    assert.ok(!JSON.stringify(mine).includes('costCents')); // no money on his page

    const nunos = person(await board(), 'Nuno Pires').stops[0];
    assert.equal((await as('POST', `/api/visits/${nunos.id}/arrived`, {})).status, 404); // not his

    // On site, the office sees it; then Done with a note.
    assert.equal((await as('POST', `/api/visits/${heating.id}/arrived`, {})).status, 200);
    assert.ok((await app.detail(heating.requestId)).visits.find((v) => v.id === heating.id).arrivedAt);
    assert.equal((await as('POST', `/api/visits/${heating.id}/finished`, { note: 'Bled the radiators' })).status, 200);
    let r = await app.detail(heating.requestId);
    assert.ok(r.activity.some((a) => a.type === 'visit_finished' && /Bled the radiators/.test(a.reason)));

    // Can't make it, even after going there: the visit waits for someone again, as if nobody had gone, and it shows on his page as taken off.
    const id = heating.requestId;
    const marco = person(await board(), 'Marco Dias').id;
    const later = Number(app.db.prepare(`INSERT INTO visits (property_id, request_id, title, skill, day, minutes, assignee_id, created_at)
      VALUES (?, ?, 'Bathroom light', 'maintenance', '2026-12-16', 60, ?, '2026-12-01T00:00:00Z')`).run(app.propertyId('LIS-011'), id, marco).lastInsertRowid);
    assert.equal((await as('POST', `/api/visits/${later}/arrived`, {})).status, 200);
    assert.equal((await as('POST', `/api/visits/${later}/back`, { reason: 'Van is at the garage' })).status, 200);
    r = await app.detail(id);
    const backAlert = async () => (await app.call('GET', '/api/alerts', { staff: r.assignee?.id ?? CARMEN })).body.open.some((a) => a.type === 'field_back' && a.request.id === id);
    assert.equal(await backAlert(), true); // the request's owner is alerted
    assert.equal(r.visits.find((v) => v.id === later).assignee, null);
    assert.equal(r.visits.find((v) => v.id === later).arrivedAt, null);
    assert.match(r.visits.find((v) => v.id === later).back.reason, /Can't make it: Van is at the garage/);
    const changes = (await as('GET', '/api/my-visits')).body.changes;
    assert.ok(changes.some((c) => c.what === 'Taken off your day' && /Sent back by Marco Dias after going there: Van is at the garage/.test(c.reason)));
    await send(id, { minutes: 60 }, r.assignee?.id ?? CARMEN); // the office sends someone again
    assert.equal(await backAlert(), false);
  });

  test('a property with no field team can\'t have a visit', async () => {
    const id = await requestAt('MAD-019');
    assert.equal((await send(id)).status, 400);
  });
});

describe('field: waiting for the zone to fill', () => {
  const north = (v) => visit({ zone: 'lis-north', level: 'normal', label: 'Noisy fan at LIS-044', ...v });
  const marcoNorth = (day) => ({ day, visits: [visit({ zone: 'lis-north', assigneeId: MARCO.id, day, minutes: 60 })] });

  test('a Normal visit nobody can take in its zone today waits for a day someone works there, with room', () => {
    const w = zoneDay({ day: DAY, people: [NUNO, MARCO], visits: [], visit: north({ dueAt: '2026-12-22T10:00:00Z' }),
      ahead: [{ day: '2026-12-16', visits: [] }, marcoNorth('2026-12-17')] });
    assert.deepEqual([w.to.name, w.day], ['Marco Dias', '2026-12-17']);
    assert.match(w.reason, /Lisbon north/);
  });

  test('a Low visit that waited is still placed by its deadline', () => {
    const w = zoneDay({ day: DAY, people: [NUNO, MARCO], visits: [], visit: north({ level: 'low', dueAt: '2026-12-16T10:00:00Z' }),
      ahead: [{ day: '2026-12-16', visits: [] }, marcoNorth('2026-12-17')] });
    assert.equal(w, null); // the zone fills only after it is due: placed today instead
  });

  test('no waiting when someone already works in the zone today, nor for Urgent or Emergency', () => {
    const today = [visit({ zone: 'lis-north', assigneeId: NUNO.id })];
    const ahead = [marcoNorth('2026-12-17')];
    assert.equal(zoneDay({ day: DAY, people: [NUNO, MARCO], visits: today, visit: north({ dueAt: '2026-12-22T10:00:00Z' }), ahead }), null);
    assert.equal(zoneDay({ day: DAY, people: [NUNO, MARCO], visits: [], visit: north({ level: 'urgent', dueAt: '2026-12-22T10:00:00Z' }), ahead }), null);
  });

  test('a day with no room is passed over', () => {
    const full = { day: '2026-12-16', visits: [visit({ zone: 'lis-north', assigneeId: MARCO.id, minutes: 450 })] };
    const w = zoneDay({ day: DAY, people: [MARCO], visits: [], visit: north({ dueAt: '2026-12-22T10:00:00Z' }), ahead: [full, marcoNorth('2026-12-17')] });
    assert.equal(w.day, '2026-12-17');
  });
});

describe('field: less driving, and small jobs that wait for more work', () => {
  const west = (v) => visit({ zone: 'lis-west', level: 'low', dueAt: '2026-12-29T10:00:00Z', ...v });
  const hold = (v, { visits = [], lastVisits = [], people = [NUNO, MARCO] } = {}) => holdFor({ day: DAY, people, visits, visit: v, lastVisits });

  test('someone already in the area goes, not a colleague with a freer day', () => {
    const there = visit({ zone: 'lis-west', assigneeId: NUNO.id, minutes: 120 });
    const p = propose({ day: DAY, people: [NUNO, MARCO], visits: [there], visit: west() });
    assert.equal(p.to.name, 'Nuno Pires'); // 15 minutes more driving; Marco would need 90
    assert.match(p.reason, /Lisbon west/);
  });

  test('a moved visit goes to the colleague already near it', () => {
    const third = { ...MARCO, id: 14, name: 'Third' };
    const flexible = visit({ zone: 'lis-north', assigneeId: NUNO.id, minutes: 60 });
    const p = propose({ day: DAY, people: [NUNO, third, MARCO], visit: visit({ level: 'emergency', minutes: 240 }), visits: [
      visit({ assigneeId: NUNO.id, fixed: true, windowFrom: '09:00', windowTo: '18:00', minutes: 180 }), flexible,
      visit({ zone: 'lis-east', assigneeId: third.id, fixed: true, windowFrom: '09:00', windowTo: '18:00', minutes: 300 }),
      visit({ zone: 'lis-north', assigneeId: MARCO.id, fixed: true, windowFrom: '09:00', windowTo: '18:00', minutes: 300 }),
    ] });
    assert.deepEqual([p.to.name, p.moves.map((m) => m.toName)], ['Nuno Pires', ['Marco Dias']]);
  });

  test('a small Low job alone in its area waits, two days before it is due at the latest', () => {
    const h = hold(west());
    assert.equal(h.until, '2026-12-27');
    assert.match(h.reason, /1h of work waits in Lisbon west.*1h 30m.*27 Dec/);
  });

  test('enough waiting work there makes the trip worth it', () => {
    assert.equal(hold(west({ minutes: 60 }), { visits: [west({ minutes: 30 })] }), null);
    assert.ok(hold(west({ minutes: 30 }), { visits: [west({ minutes: 30 })] }));
    assert.ok(hold(west(), { visits: [west({ skill: 'cleaning' }), west({ zone: 'lis-north' })] })); // other work doesn't count
  });

  test('it goes when someone is there today, and where someone lives', () => {
    assert.equal(hold(west(), { visits: [visit({ zone: 'lis-west', assigneeId: NUNO.id })] }), null);
    assert.equal(hold(west({ zone: 'lis-east' })), null);
  });

  test('only Low waits, and never a fixed visit', () => {
    for (const level of ['emergency', 'urgent', 'normal']) assert.equal(hold(west({ level })), null);
    assert.equal(hold(west({ fixed: true, windowFrom: '10:00', windowTo: '12:00' })), null);
  });

  test('it goes on the last safe day, and before a request still New must be started', () => {
    assert.equal(hold(west({ dueAt: '2026-12-17T10:00:00Z' })), null);
    assert.equal(hold(west({ startDueAt: '2026-12-22T10:00:00Z' })).until, '2026-12-21');
    assert.equal(hold(west({ startDueAt: '2026-12-16T10:00:00Z' })), null);
  });

  test('it goes now when nobody has room for it on the last safe day', () => {
    const full = (p) => visit({ assigneeId: p.id, minutes: 440 });
    assert.equal(hold(west(), { lastVisits: [full(NUNO), full(MARCO)] }), null);
    assert.ok(hold(west(), { lastVisits: [full(NUNO)] }));
    assert.equal(hold(west(), { people: [{ ...NUNO, endsOn: '2026-12-20' }] }), null); // gone by then
  });
});

describe('field: out of capacity', () => {
  let app;
  beforeEach(async () => { app = await startApp(); });
  afterEach(() => app.close());

  const board = async (day = '2026-12-15') => (await app.call('GET', `/api/field?day=${day}`)).body;
  const fillEveryone = () => app.db.prepare("UPDATE visits SET fixed = 1, window_from = '09:00', window_to = '18:00' WHERE skill = 'maintenance'").run();
  const floodVisit = async () => {
    const { body } = await app.inbound({ from: '+351 916 220 419', text: 'Water is pouring through the bathroom ceiling' });
    await app.own(body.requestId, CARMEN); const v = (await app.call('POST', `/api/requests/${body.requestId}/visits`, { body: { minutes: 90 }, staff: CARMEN })).body;
    return { requestId: body.requestId, visit: v };
  };
  const vendor = (name) => app.db.prepare('SELECT id FROM contractors WHERE name = ?').get(name).id;
  const toVendor = (visitId, body, staff = CARMEN) => app.call('POST', `/api/visits/${visitId}/vendor`, { body, staff });

  test('a vendor is a spending decision: a rule may approve it, and the visit no longer waits', async () => {
    fillEveryone();
    const { requestId, visit: v } = await floodVisit();
    const res = await toVendor(v.id, { vendorId: vendor('Fixa Lda'), costCents: 12000 });
    assert.equal(res.status, 200);
    assert.equal(res.body.decision.type, 'spending');
    assert.equal(res.body.decision.status, 'approved'); // the sample rule approves up to €200 anywhere
    const r = await app.detail(requestId);
    assert.equal(r.contractor.name, 'Fixa Lda');
    assert.equal(r.visits[0].vendor.name, 'Fixa Lda');
    assert.ok(!(await board()).waiting.some((w) => w.visit.id === v.id));
    await app.call('POST', '/api/demo/skip', { body: { hours: 1 }, staff: CARMEN });
    assert.ok(!(await app.call('GET', '/api/alerts')).body.open.some((a) => a.type === 'no_field' && a.request.id === requestId));
  });

  test('above what the rules allow, the vendor waits for the team lead', async () => {
    const { visit: v } = await floodVisit();
    const res = await toVendor(v.id, { vendorId: vendor('Fixa Lda'), costCents: 90000 });
    assert.equal(res.body.decision.status, 'waiting');
  });

  test('a scheduled visit has no request to decide on, so it can\'t go to a vendor', async () => {
    const [stop] = (await board()).people.find((p) => p.name === 'Nuno Pires').stops.filter((s) => !s.requestId);
    assert.equal((await toVendor(stop.id, { vendorId: vendor('Fixa Lda'), costCents: 12000 })).status, 400);
  });

  test('a fixed visit changes only with a reason, a day before its window at the latest, by whoever plans it', async () => {
    const today = (await board()).people.find((p) => p.name === 'Nuno Pires').stops.find((s) => s.fixed);
    const move = (v, body, staff = CARMEN) => app.call('PATCH', `/api/visits/${v}`, { body, staff });
    const late = await move(today.id, { day: '2026-12-17', reason: 'Tenant asked to move the boiler service' });
    assert.equal(late.status, 409);
    assert.match(late.body.error.message, /Too late to change: a fixed visit can change until 24 hours before its window opens/);

    const ref = 'LIS-022';
    const { main, backup } = app.db.prepare('SELECT main_staff_id AS main, backup_staff_id AS backup FROM properties WHERE ref = ?').get(ref);
    const stranger = [ANA, JAVIER].find((x) => x !== main && x !== backup);
    const nuno = app.db.prepare("SELECT id FROM staff WHERE name = 'Nuno Pires'").get().id;
    const ahead = Number(app.db.prepare(`INSERT INTO visits (property_id, title, skill, fixed, day, window_from, window_to, minutes, assignee_id, created_at)
      VALUES (?, 'Boiler service', 'maintenance', 1, '2026-12-17', '10:00', '11:00', 60, ?, '2026-12-01T00:00:00Z')`).run(app.propertyId(ref), nuno).lastInsertRowid);
    if (stranger) assert.equal((await move(ahead, { day: '2026-12-18', reason: 'Tenant asked to move the boiler service' }, stranger)).status, 403);
    assert.equal((await move(ahead, { day: '2026-12-18' }, main ?? CARMEN)).status, 400); // no reason
    assert.equal((await move(ahead, { day: '2026-12-18', reason: 'Tenant asked to move the boiler service' }, main ?? CARMEN)).status, 200);
    const moved = (await board('2026-12-18')).people.find((p) => p.name === 'Nuno Pires').stops.find((s) => s.id === ahead);
    assert.equal(moved.windowFrom, '10:00');
    const log = (await app.call('GET', `/api/properties/${app.propertyId(ref)}`)).body.log;
    assert.ok(log.some((a) => a.type === 'visit_assigned' && /Plan changed by .*: Tenant asked to move/.test(a.reason)));
  });

  const confirm = (visitId, c) => app.call('POST', '/api/field/confirm', { body: { visitId, toId: c.to.id, day: c.day, expect: c.expect }, staff: CARMEN });

  test('a Normal visit in a zone nobody works in today is recommended for the day someone is there', async () => {
    const id = (await app.call('POST', '/api/requests', { body: { text: 'The bathroom extractor fan is noisy', channel: 'phone', propertyId: app.propertyId('LIS-044') }, staff: CARMEN })).body.id;
    await app.own(id, CARMEN); const { body: v } = await app.call('POST', `/api/requests/${id}/visits`, { body: {}, staff: CARMEN });
    assert.equal(v.assignee, null); // nobody goes before someone chooses
    const { body } = await app.call('GET', `/api/visits/${v.id}/choices`, { staff: CARMEN });
    assert.deepEqual([body.choices[0].to.name, body.choices[0].day], ['Marco Dias', '2026-12-16']);
    assert.ok(body.choices.slice(1).every((c) => c.day === '2026-12-15')); // the rest: who could go today instead
    assert.equal((await confirm(v.id, body.choices[0])).status, 200);
    assert.deepEqual([(await app.detail(id)).visits[0].day, (await app.detail(id)).visits[0].assignee.name], ['2026-12-16', 'Marco Dias']);
  });

  test('choosing someone other than the recommended one goes on the record with their reason', async () => {
    const id = (await app.call('POST', '/api/requests', { body: { text: 'The bathroom extractor fan is noisy', channel: 'phone', propertyId: app.propertyId('LIS-044') }, staff: CARMEN })).body.id;
    await app.own(id, CARMEN); const { body: v } = await app.call('POST', `/api/requests/${id}/visits`, { body: {}, staff: CARMEN });
    const { body } = await app.call('GET', `/api/visits/${v.id}/choices`, { staff: CARMEN });
    const other = body.choices.find((c) => c.day === '2026-12-15');
    assert.equal((await confirm(v.id, other)).status, 200);
    const r = await app.detail(id);
    assert.deepEqual([r.visits[0].assignee.name, r.visits[0].day], [other.to.name, '2026-12-15']);
    assert.ok(r.activity.some((a) => a.type === 'visit_assigned' && a.reason.includes(other.reason)));
  });
});

describe('field: a visit stays in step with its request', () => {
  let app;
  beforeEach(async () => { app = await startApp(); app.db.exec("DELETE FROM visits WHERE skill = 'maintenance'"); });
  afterEach(() => app.close());

  const TODAY = '2026-12-15', TOMORROW = '2026-12-16';
  const post = (path, body = {}) => app.call('POST', path, { body, staff: CARMEN });
  const board = async (day = TODAY) => (await app.call('GET', `/api/field?day=${day}`, { staff: CARMEN })).body;
  const stops = async (name, day) => (await board(day)).people.find((p) => p.name === name).stops;
  const personId = (name) => app.db.prepare('SELECT id FROM staff WHERE name = ?').get(name).id;
  const planned = (ref, name, day, minutes, fixed = 1) => app.db.prepare(`INSERT INTO visits (property_id, title, skill, fixed, day, window_from, window_to, minutes, assignee_id, created_at)
    VALUES (?, 'Work', 'maintenance', ?, ?, '09:00', '18:00', ?, ?, '2026-12-01T00:00:00Z')`).run(app.propertyId(ref), fixed, day, minutes, personId(name)).lastInsertRowid;
  const request = async (ref, text = 'The bathroom extractor fan is noisy') => (await post('/api/requests', { text, channel: 'phone', propertyId: app.propertyId(ref) })).body.id;
  /** A request with a visit nobody has been given yet. */
  const sent = async (ref, text) => { const id = await request(ref, text); await app.own(id, CARMEN); return { id, visit: (await post(`/api/requests/${id}/visits`)).body }; };

  const lowIn = async (ref) => {
    const id = await request(ref);
    app.db.prepare("UPDATE requests SET level = 'low' WHERE id = ?").run(id);
    await app.own(id, CARMEN); return { id, visit: (await post(`/api/requests/${id}/visits`)).body };
  };
  /** Confirms the scheduler's recommendation. */
  const confirm = async (visitId) => {
    const { proposal: p } = (await board()).waiting.find((x) => x.visit.id === visitId);
    return post('/api/field/confirm', { visitId, toId: p.to.id, day: p.day, expect: p.expect });
  };
  const draftOf = async (visitId, day) => (await board(day)).waiting.find((w) => w.visit.id === visitId)?.proposal;

  test('a small Low job is held, day after day, and goes with the next one there', async () => {
    const a = await lowIn('LIS-044');
    const held = (await draftOf(a.visit.id)).hold;
    assert.match(held.reason, /1h of work waits in Lisbon north/);
    assert.equal(held.until, '2026-12-21'); // it is still New, and must be started by the 22nd
    app.db.prepare("UPDATE visits SET day = '2026-12-14' WHERE id = ?").run(a.visit.id);
    assert.ok((await draftOf(a.visit.id)).hold); // left from yesterday: still on the list, still waiting

    const b = await lowIn('LIS-044');
    const [first, second] = [await draftOf(a.visit.id), await draftOf(b.visit.id)];
    assert.deepEqual([first.hold, second.hold], [null, null]); // enough work there now
    assert.equal((await confirm(a.visit.id)).status, 200);
    const then = await draftOf(b.visit.id);
    assert.equal(then.hold, null);
    assert.equal(then.to.name, first.to.name); // one person, one trip
  });

  test('the team lead can send a held job now, and the log says so', async () => {
    const { id, visit: v } = await lowIn('LIS-044');
    const p = await draftOf(v.id);
    assert.ok(p.hold && p.to);
    assert.equal((await confirm(v.id)).status, 200);
    const r = await app.detail(id);
    assert.equal(r.visits[0].assignee.name, p.to.name);
    assert.ok(r.activity.some((x) => x.type === 'visit_assigned' && /sent now instead of waiting/i.test(x.reason)));
  });

  test('nobody sends the field team to a request nobody owns; once someone takes it, they can', async () => {
    const id = await request('LIS-007');
    assert.equal((await app.detail(id)).assignee, null);
    const refused = await app.call('POST', `/api/requests/${id}/visits`, { body: {}, staff: ANA });
    assert.deepEqual([refused.status, refused.body.error.message], [400, 'Assign this request to someone first']);
    assert.equal((await app.call('GET', `/api/requests/${id}/field-choices`, { staff: ANA })).status, 400);
    await app.own(id, ANA); const v = (await app.call('POST', `/api/requests/${id}/visits`, { body: {}, staff: ANA })).body;
    let r = await app.detail(id);
    assert.deepEqual([r.assignee.name, r.status], ['Ana Costa', 'new']); // hers, and started once someone goes
    await confirm(v.id);
    r = await app.detail(id);
    assert.deepEqual([r.assignee.name, r.status], ['Ana Costa', 'in_progress']);
  });

  test('giving the visit to someone starts the request', async () => {
    const id = await request('LIS-007');
    assert.equal((await app.detail(id)).status, 'new');
    await app.own(id, CARMEN); const v = (await post(`/api/requests/${id}/visits`)).body;
    assert.equal((await app.detail(id)).status, 'new');
    assert.equal((await confirm(v.id)).status, 200);
    const r = await app.detail(id);
    assert.equal(r.status, 'in_progress');
    assert.ok(r.activity.some((a) => a.type === 'status_changed' && a.toValue === 'in_progress'));
  });

  test('a visit that makes way waits for a day with room, never one already full', async () => {
    planned('LIS-027', 'Marco Dias', TODAY, 300);
    const inspection = planned('LIS-007', 'Marco Dias', TODAY, 120, 0);
    planned('LIS-022', 'Nuno Pires', TODAY, 440);
    planned('LIS-011', 'Marco Dias', TOMORROW, 440);
    planned('LIS-022', 'Nuno Pires', TOMORROW, 440);
    const { visit: v } = await sent('LIS-019', 'Water is pouring through the bathroom ceiling');
    const { proposal } = (await board()).waiting.find((w) => w.visit.id === v.id);
    assert.deepEqual(proposal.moves.map((m) => [m.visitId, m.day]), [[Number(inspection), '2026-12-17']]);
    assert.match(proposal.moves[0].reason, /waits until Thu 17 Dec/);
  });

  test('when no day before its deadline has room either, that visit does not move', async () => {
    planned('LIS-027', 'Marco Dias', TODAY, 300);
    const due = planned('LIS-007', 'Marco Dias', TODAY, 120, 0);
    app.db.prepare("UPDATE visits SET due_at = '2026-12-16T18:00:00.000Z' WHERE id = ?").run(due);
    for (const day of [TODAY, TOMORROW]) planned('LIS-022', 'Nuno Pires', day, 440);
    planned('LIS-011', 'Marco Dias', TOMORROW, 440);
    const { visit: v } = await sent('LIS-019', 'Water is pouring through the bathroom ceiling');
    const { proposal } = (await board()).waiting.find((w) => w.visit.id === v.id);
    assert.equal(proposal.to, null);
    assert.match(proposal.fails.find((f) => f.name === 'Marco Dias').why, /no room before it is due/);
  });

  test('a vendor waits for the approval; declined, the visit waits for someone again', async () => {
    const { id, visit: v } = await sent('LIS-019');
    const vendorId = app.db.prepare("SELECT id FROM contractors WHERE name = 'Fixa Lda'").get().id;
    const { decision } = (await post(`/api/visits/${v.id}/vendor`, { vendorId, costCents: 35000 })).body;
    let r = await app.detail(id);
    assert.deepEqual([decision.status, r.visits[0].vendor.name, r.visits[0].vendor.waiting, r.contractor], ['waiting', 'Fixa Lda', true, null]);

    assert.equal((await post(`/api/decisions/${decision.id}/answer`, { answer: 'declined', reason: 'Use our own team' })).status, 200);
    r = await app.detail(id);
    assert.deepEqual([r.visits[0].vendor, r.contractor], [null, null]);
    assert.ok((await board()).waiting.some((w) => w.visit.id === v.id));

    // Asked again and approved this time: the request, its visit and the property all know the vendor.
    const again = (await post(`/api/visits/${v.id}/vendor`, { vendorId, costCents: 30000 })).body.decision;
    await post(`/api/decisions/${again.id}/answer`, { answer: 'approved', reason: 'Fine' });
    r = await app.detail(id);
    assert.deepEqual([r.visits[0].vendor.name, r.visits[0].vendor.waiting, r.contractor.name], ['Fixa Lda', false, 'Fixa Lda']);
    assert.ok(!(await board()).waiting.some((w) => w.visit.id === v.id));
  });

  test('a visit nobody was given yesterday waits today, and is placed today', async () => {
    const { id, visit: v } = await sent('LIS-007');
    await post('/api/demo/skip', { hours: 24 });
    const w = (await board(TOMORROW)).waiting.find((x) => x.visit.id === v.id);
    assert.match(w.visit.why, /Planned for Tue 15 Dec/);
    assert.equal((await board(TODAY)).waiting.length, 0); // not on two days at once
    assert.equal((await post('/api/field/confirm', { visitId: v.id, toId: w.proposal.to.id, day: w.proposal.day, expect: w.proposal.expect })).status, 200);
    assert.ok((await app.detail(id)).visits[0].day >= TOMORROW);

    const second = await sent('LIS-011');
    await post('/api/demo/skip', { hours: 24 });
    assert.equal((await app.call('PATCH', `/api/visits/${second.visit.id}`, { body: { assigneeId: personId('Marco Dias') }, staff: CARMEN })).status, 200);
    assert.equal((await app.detail(second.id)).visits[0].day, '2026-12-17');
  });

  test('a finished request sends nobody, and its visit can no longer be confirmed', async () => {
    const { id, visit: v } = await sent('LIS-007');
    await confirm(v.id);
    const { id: other, visit: open } = await sent('LIS-011');
    const { proposal } = (await board()).waiting.find((w) => w.visit.id === open.id);
    for (const x of [id, other]) assert.equal((await post(`/api/requests/${x}/close`, { note: 'The tenant fixed it' })).status, 200);
    const after = await board();
    assert.equal(after.waiting.length, 0);
    assert.ok(after.people.every((p) => p.stops.every((s) => s.requestId !== id)));
    assert.equal((await post('/api/field/confirm', { visitId: open.id, toId: proposal.to.id, day: proposal.day, expect: proposal.expect })).status, 409);
  });

  test('a visit follows its request to another property, and waits for someone again', async () => {
    const { id, visit: v } = await sent('LIS-007');
    await confirm(v.id);
    assert.equal((await app.call('PATCH', `/api/requests/${id}`, { body: { propertyId: app.propertyId('LIS-011') }, staff: CARMEN })).status, 200);
    const [moved] = (await app.detail(id)).visits;
    assert.deepEqual([moved.property.ref, moved.assignee], ['LIS-011', null]);
    assert.ok((await app.detail(id)).activity.some((a) => a.type === 'visit_assigned' && /LIS-011/.test(a.reason)));
  });

  test('a merged report brings its visit to the request it joins', async () => {
    const first = await request('LIS-007');
    const second = await sent('LIS-007');
    app.db.prepare('UPDATE requests SET duplicate_of = ? WHERE id = ?').run(first, second.id);
    assert.equal((await post(`/api/requests/${second.id}/merge`)).status, 200);
    assert.deepEqual((await app.detail(first)).visits.map((v) => v.id), [second.visit.id]);
    assert.ok((await stops('Marco Dias')).length + (await board()).waiting.length === 1);
  });

  test('only the team lead marks a key property, and it goes in the log', async () => {
    const id = app.propertyId('LIS-007');
    const mark = (importance, staff = CARMEN) => app.call('PATCH', `/api/properties/${id}`, { body: { importance }, staff });
    assert.equal((await mark('key', ANA)).status, 403);
    assert.equal((await mark('vip')).status, 400);
    const { status, body } = await mark('key');
    assert.deepEqual([status, body.importance], [200, 'key']);
    assert.ok(body.log.some((e) => e.reason === 'Importance' && e.toValue === 'Key property'));
    const { visit: v } = await sent('LIS-007');
    assert.match((await board()).waiting.find((w) => w.visit.id === v.id).visit.why, /key property/);
  });

  test('the board warns about windows that clash, and nobody can be given one more by hand', async () => {
    const ines = personId('Inês Rocha'), paula = personId('Paula Gomes');
    app.db.exec("DELETE FROM visits");
    const clean = (ref, who) => Number(app.db.prepare(`INSERT INTO visits (property_id, title, skill, fixed, day, window_from, window_to, minutes, assignee_id, created_at)
      VALUES (?, 'Changeover', 'cleaning', 1, ?, '10:00', '13:00', 120, ?, '2026-12-01T00:00:00Z')`).run(app.propertyId(ref), TODAY, who).lastInsertRowid);
    clean('LIS-016', ines);
    const other = clean('LIS-038', paula);
    const move = await app.call('PATCH', `/api/visits/${other}`, { body: { assigneeId: ines, reason: 'Paula is ill today' }, staff: CARMEN });
    assert.equal(move.status, 400);
    assert.match(move.body.error.message, /LIS-016/);
    assert.equal((await board()).people.find((p) => p.id === ines).load.clash, null);
    app.db.prepare('UPDATE visits SET assignee_id = ? WHERE id = ?').run(ines, other); // from before this check
    assert.deepEqual((await board()).people.find((p) => p.id === ines).load.clash.length, 2);
  });

  test('a gas leak goes before an older flood on the board', async () => {
    const flood = await sent('LIS-007', 'Water is pouring through the bathroom ceiling');
    await post('/api/demo/skip', { hours: 1 });
    const gas = await sent('LIS-011', 'There is a strong smell of gas in the kitchen');
    const w = (await board()).waiting;
    assert.deepEqual(w.map((x) => x.visit.id), [gas.visit.id, flood.visit.id]);
    assert.match(w[0].visit.why, /danger to life/i);
  });
});
