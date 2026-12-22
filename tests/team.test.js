import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ANA, CARMEN } from './helpers.js';

describe('Team page: the team lead adds people and sets first and last days', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());
  const add = (body, staff = CARMEN) => app.call('POST', '/api/team', { body, staff });
  const login = (email) => fetch(`${app.base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'demo' }) });

  test('only the team lead sees the team, field staff and seasonal dates included', async () => {
    assert.equal((await app.call('GET', '/api/team', { staff: ANA })).status, 403);
    const { people: team, zones } = (await app.call('GET', '/api/team')).body;
    assert.ok(zones.some((z) => z.key === 'lis-east'));
    const marco = team.find((s) => s.name === 'Marco Dias');
    assert.equal(marco.role, 'field');
    assert.ok(marco.endsOn && marco.startsOn && marco.zoneLabel && marco.hoursPerDay);
    assert.ok(team.find((s) => s.name === 'Rui Santos').endsOn);
  });

  test('a seasonal field person added for tomorrow is planned from tomorrow, and can sign in', async () => {
    const r = await add({ name: 'Sofia Reis', email: 'Sofia@field.test', role: 'field', skill: 'maintenance', homeZone: 'lis-east', hoursPerDay: 8, startsOn: '2026-12-16', endsOn: '2027-02-28' });
    assert.equal(r.status, 200);
    assert.equal(r.body.email, 'sofia@field.test');
    const on = async (day) => (await app.call('GET', `/api/field?day=${day}`)).body.people.some((p) => p.name === 'Sofia Reis');
    assert.equal(await on('2026-12-15'), false);
    assert.equal(await on('2026-12-16'), true);
    assert.equal((await login('sofia@field.test')).status, 200);
  });

  test('a new coordinator can be given work at once; the same email twice and bad input are refused', async () => {
    assert.equal((await add({ name: 'Lara Pinto', email: 'lara@desk.test', role: 'coordinator', endsOn: '2027-01-31' })).status, 200);
    assert.ok((await app.call('GET', '/api/staff')).body.some((s) => s.name === 'Lara Pinto'));
    assert.equal((await add({ name: 'Lara Two', email: 'LARA@desk.test', role: 'coordinator' })).status, 409);
    assert.equal((await add({ name: 'X Y', email: 'xy@desk.test', role: 'lead' })).status, 400);
    assert.equal((await add({ name: 'Old', email: 'old@desk.test', role: 'coordinator', endsOn: '2026-12-01' })).status, 400);
    assert.equal((await add({ name: 'No Area', email: 'na@field.test', role: 'field', skill: 'cleaning', homeZone: 'mars', hoursPerDay: 8 })).status, 400);
    assert.equal((await add({ name: 'Not Lead', email: 'nl@desk.test', role: 'coordinator' }, ANA)).status, 403);
  });

  test("a field person's last day can't leave planned visits behind: the office moves them first", async () => {
    const marco = (await app.call('GET', '/api/team')).body.people.find((s) => s.name === 'Marco Dias');
    const r = await app.call('PATCH', `/api/staff/${marco.id}`, { body: { endsOn: '2026-12-15' }, staff: CARMEN });
    assert.equal(r.status, 409);
    assert.match(r.body.error.message, /Marco Dias has \d+ visits? planned after that day/);
    assert.equal((await app.call('PATCH', `/api/staff/${marco.id}`, { body: { endsOn: '2027-03-31' }, staff: CARMEN })).status, 200);
  });
});
