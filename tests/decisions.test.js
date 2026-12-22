import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { answerers, euros, goingFirst, pickRule, replacedBy, ruleProblem, ruleText } from '../server/domain/decisions.js';
import { limits } from '../server/domain/targets.js';
import { ANA, CARMEN, JAVIER, startApp } from './helpers.js';

const ids = (rules) => rules.map((r) => r.id);

describe('choosing a rule', () => {
  const rule = (o) => ({ id: 1, type: 'spending', propertyId: null, category: null, overCents: null, upToCents: null, action: 'approve', ...o });
  const SMALL = rule({ upToCents: 20000 });
  const MIDDLE = rule({ id: 2, overCents: 20000, upToCents: 50000, action: 'lead' });
  const pick = (rules, o) => pickRule(rules, { type: 'spending', propertyId: 14, category: 'heating', costCents: 20000, declinedBefore: false, ...o })?.id ?? null;

  test('"up to" includes the amount, "over" does not', () => {
    assert.deepEqual([20000, 20001, 50000, 50001].map((costCents) => pick([SMALL, MIDDLE], { costCents })), [1, 2, 2, null]);
  });

  test('type, property and category must fit', () => {
    const r = rule({ upToCents: 99999, propertyId: 14, category: 'heating' });
    assert.deepEqual([pick([r]), pick([r], { type: 'exception' }), pick([r], { propertyId: 15 }), pick([r], { propertyId: null }), pick([r], { category: 'locks' })], [1, null, null, null, null]);
  });

  test('the most specific rule wins, property before category', () => {
    const rules = [rule({ id: 1 }), rule({ id: 2, category: 'heating' }), rule({ id: 3, propertyId: 14 }), rule({ id: 4, propertyId: 14, category: 'heating' })];
    assert.deepEqual([4, 3, 2, 1].map((n) => pick(rules.slice(0, n))), [4, 3, 2, 1]);
  });

  test('an owner rule goes first, even before a more specific one', () => {
    const owner = rule({ id: 1, propertyId: 14, overCents: 10000, action: 'owner' });
    const narrow = rule({ id: 2, propertyId: 14, category: 'heating', upToCents: 90000 });
    assert.deepEqual([pick([owner, narrow]), pick([owner, narrow], { costCents: 9000 })], [1, 2]);
  });

  test('above an owner rule\'s limit the team lead answers, whatever broader rules say', () => {
    const owner = rule({ id: 1, propertyId: 14, overCents: 20000, upToCents: 100000, action: 'owner' });
    const wide = rule({ id: 2, upToCents: 200000 });
    assert.deepEqual([20000, 20001, 100000, 100001].map((costCents) => pick([owner, wide], { costCents })), [2, 1, 1, null]);
    assert.equal(pick([owner, wide], { costCents: 120000, propertyId: 15 }), 2);
    assert.deepEqual(ids(goingFirst([owner], rule({ overCents: 100000, upToCents: 200000 }))), [1]); // the form says so
  });

  test('after a decline only the owner is still asked; the rest goes to the team lead', () => {
    const owner = rule({ id: 3, propertyId: 14, action: 'owner' });
    const after = (rules, costCents) => pick(rules, { costCents, declinedBefore: true });
    assert.deepEqual([after([SMALL, MIDDLE], 12000), after([SMALL, MIDDLE], 30000), after([SMALL, owner], 12000)], [null, null, 3]);
  });

  test('a new rule replaces overlapping ones with the same scope, never an owner rule', () => {
    const others = [SMALL, MIDDLE, rule({ id: 3, category: 'heating', upToCents: 30000 }), rule({ id: 4, overCents: 5000, action: 'owner' }), rule({ id: 5, type: 'exception', action: 'owner' })];
    const at = (o) => ids(replacedBy(others, rule({ id: undefined, ...o })));
    assert.deepEqual(at({ upToCents: 60000 }), [1, 2]);
    assert.deepEqual(at({ overCents: 50000, upToCents: 60000 }), []); // they only touch
    assert.deepEqual(at({ upToCents: 10000, category: 'heating' }), [3]);
    assert.deepEqual(at({ overCents: 20000, action: 'owner' }), [4]);
    assert.deepEqual(at({ type: 'exception', action: 'owner' }), [5]);
  });

  test('rules that still go first are named: narrower ones and the owner', () => {
    const others = [SMALL, rule({ id: 2, propertyId: 14, upToCents: 5000, action: 'lead' }), rule({ id: 3, propertyId: 14, overCents: 20000, action: 'owner' }), rule({ id: 4, category: 'locks', upToCents: 5000 })];
    const at = (o) => ids(goingFirst(others, rule({ id: undefined, ...o })));
    assert.deepEqual(at({ category: 'heating', upToCents: 60000 }), [2, 3]);
    assert.deepEqual(at({ category: 'heating', upToCents: 20000 }), [2]); // the owner rule starts above that
    assert.deepEqual(at({ propertyId: 15, upToCents: 60000 }), []);
    assert.deepEqual(at({ upToCents: 60000 }), [2, 3, 4]);
  });

  test('who answers besides the team lead: only the property\'s people, to record what the owner said', () => {
    const p = { mainStaffId: 1, backupStaffId: 2 };
    assert.deepEqual([answerers('owner', p), answerers('lead', p), answerers('approve', p)], [[1, 2], [], []]);
    assert.deepEqual([answerers('owner', { mainStaffId: 1, backupStaffId: null }), answerers('owner', null)], [[1], []]); // no property: the team lead
  });

  test('rules that could surprise the leader are refused', () => {
    const bad = (o) => Boolean(ruleProblem(rule(o)));
    assert.deepEqual([bad({ upToCents: 100 }), bad({}), bad({ type: 'exception', upToCents: 100 }), bad({ type: 'exception', action: 'owner' }), bad({ type: 'exception', action: 'owner', overCents: 5 }), bad({ overCents: 100, upToCents: 100 })],
      [false, true, true, false, true, true]);
  });

  test('a rule reads as a sentence', () => {
    assert.equal(ruleText(SMALL, {}), 'Spending up to €200 at any property: approve automatically');
    assert.equal(ruleText(MIDDLE, { categoryLabel: 'Heating or hot water' }), 'Spending (Heating or hot water) over €200 up to €500 at any property: team lead decides');
    assert.equal(ruleText(rule({ type: 'tenant_dispute', action: 'lead' }), { propertyRef: 'LIS-014' }), 'Tenant disputes at LIS-014: team lead decides');
    assert.deepEqual([5, 12050, 100000, 100000000].map(euros), ['€0.05', '€120.50', '€1,000', '€1,000,000']);
  });
});

test('a waiting decision has its own limit, by priority', () => {
  const at = (level) => limits({ status: 'in_progress', level, receivedAt: '2026-12-15T06:00:00Z', heldAt: null, country: 'PT', decisionAskedAt: '2026-12-15T08:00:00.000Z' })
    .find((l) => l.type === 'decision').dueAt;
  assert.deepEqual(['emergency', 'urgent', 'normal', 'low'].map(at), ['2026-12-15T09:00:00.000Z', '2026-12-15T12:00:00.000Z', '2026-12-16T08:00:00.000Z', '2026-12-16T08:00:00.000Z']);
});

describe('asking and answering', () => {
  let app;
  // Without the sample decisions and rules, so each test sets up only what it needs.
  beforeEach(async () => { app = await startApp(); app.db.exec('DELETE FROM decisions; DELETE FROM rules; DELETE FROM alerts'); });
  afterEach(() => app.close());

  const post = (path, body, staff) => app.call('POST', path, { body, staff });
  const ask = async (requestId, o, staff = ANA) => { await app.own(requestId, staff); return post(`/api/requests/${requestId}/decisions`, { type: 'spending', question: 'Replace the valve?', ...o }, staff); };
  const answer = (id, o, staff = CARMEN) => post(`/api/decisions/${id}/answer`, { answer: 'approved', reason: 'Good price', ...o }, staff);
  const rule = async (o) => (await post('/api/rules', { type: 'spending', action: 'approve', ...o }, CARMEN)).body;
  const list = async () => (await app.call('GET', '/api/decisions')).body;
  const names = (d) => d.sentTo.map((s) => s.name.split(' ')[0]);
  const idAt = async (ref) => (await app.find(ref)).id;

  test('only whoever has the request asks for a decision on it', async () => {
    const id = await idAt('LIS-007'); // New and nobody's
    const raw = (staff) => post(`/api/requests/${id}/decisions`, { type: 'spending', question: 'Replace the valve?', costCents: 12000 }, staff);
    assert.deepEqual([(await raw(ANA)).status, (await raw(ANA)).body.error.message], [400, 'Assign this request to someone first']);
    await app.own(id, ANA);
    assert.equal((await raw(JAVIER)).status, 404); // not his: he can't even see it
    const lead = await raw(CARMEN); // the team lead answers decisions, she doesn't ask on someone else's request
    assert.deepEqual([lead.status, lead.body.error.message], [403, 'Only Ana Costa, who has this request, can ask for a decision on it']);
    assert.equal((await raw(ANA)).status, 201);
  });

  test('a rule approves at once, and the log names it', async () => {
    const small = await rule({ upToCents: 20000 });
    const id = await idAt('LIS-007');
    const r = await ask(id, { costCents: 12000 });
    assert.deepEqual([r.status, r.body.status, r.body.answeredAs, r.body.answeredBy, r.body.rule.text], [201, 'approved', 'rule', null, small.text]);
    const d = await app.detail(id);
    assert.deepEqual([d.approvedCents, d.waitingDecision, d.decisions.length], [12000, false, 1]);
    const last = d.activity.at(-1);
    assert.deepEqual([last.type, last.fromValue, last.toValue, last.actor, last.reason], ['decision_answered', 'Spending, €120', 'approved', null, `Rule: ${small.text}`]);
    const log = (await app.call('GET', `/api/properties/${app.propertyId('LIS-007')}`)).body.log;
    assert.deepEqual(log.slice(0, 2).map((e) => [e.kind, e.type]), [['request', 'decision_answered'], ['request', 'decision_asked']]);
    assert.equal((await app.call('GET', '/api/rules')).body.rules[0].handled, 1);
  });

  test('without a rule it goes to the team lead; asking starts the work', async () => {
    const id = await idAt('OPO-031'); // new, nobody's
    const r = await ask(id, { costCents: 60000 });
    assert.deepEqual([r.body.status, names(r.body), r.body.rule], ['waiting', ['Carmen'], null]);
    const d = await app.detail(id);
    assert.deepEqual([d.status, d.assignee.name, d.waitingDecision], ['in_progress', 'Ana Costa', true]);
    const forMe = async (staff) => (await app.call('GET', '/api/status', { staff })).body.decisionsForMe;
    assert.deepEqual([await forMe(ANA), await forMe(CARMEN)], [0, 1]);
    assert.equal((await app.call('GET', '/api/status', { staff: null })).status, 401); // signed out: nothing to count
    assert.equal((await answer(r.body.id, {}, ANA)).status, 403);
    const done = (await answer(r.body.id)).body;
    assert.deepEqual([done.status, done.answeredBy.name, done.answeredAs, done.reason], ['approved', 'Carmen López', 'lead', 'Good price']);
  });

  test('bad input is refused', async () => {
    const id = await idAt('LIS-007');
    for (const bad of [{}, { costCents: 0 }, { costCents: 1.5 }, { costCents: 100_000_001 }, { costCents: 5, question: 'a' }, { costCents: 5, type: 'lunch' }]) {
      assert.equal((await ask(id, bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await ask(99999, { costCents: 5 })).status, 404);
    assert.equal((await ask(id, { costCents: 5 }, undefined)).status, 201);
    assert.equal((await post(`/api/requests/${id}/decisions`, { type: 'spending' })).status, 401);
    const waiting = (await list()).waiting[0];
    for (const bad of [{ answer: 'maybe' }, { reason: ' ' }, { rule: 7 }]) assert.equal((await answer(waiting.id, bad)).status, 400);
    const closed = (await app.queue('?status=closed')).items[0];
    assert.equal((await ask(closed.id, { costCents: 5 })).status, 409);
  });

  test('only the team lead answers, even where the one who asked is the main person', async () => {
    const id = await idAt('LIS-014'); // Ana, backup Javier
    const d = (await ask(id, { costCents: 30000 })).body;
    assert.deepEqual(names(d), ['Carmen']);
    for (const who of [ANA, JAVIER]) assert.match((await answer(d.id, {}, who)).body.error.message, /Only a team lead can answer this/);
    assert.equal((await answer(d.id, {}, CARMEN)).body.answeredAs, 'lead');
  });

  test('the owner must agree: the main person asks and records the answer', async () => {
    await rule({ propertyId: app.propertyId('LIS-014'), overCents: 20000, action: 'owner' });
    const d = (await ask(await idAt('LIS-014'), { costCents: 25000 })).body;
    assert.deepEqual([names(d), d.ownerMustAgree, d.invoicing[0].body], [['Ana', 'Javier'], true, 'Owner approves any work over €200 before it starts.']);
    assert.equal((await answer(d.id, { rule: { type: 'spending', action: 'approve', upToCents: 25000 } })).status, 400);
    const done = (await answer(d.id, { reason: 'Owner said yes by phone' }, ANA)).body;
    assert.deepEqual([done.status, done.byOwner, done.answeredBy.name], ['approved', true, 'Ana Costa']);
    assert.equal((await app.detail(d.request.id)).activity.at(-1).toValue, 'owner_approved');
  });

  test('the cost is the total, so a job cannot be split to stay under a limit', async () => {
    await rule({ upToCents: 20000 });
    const id = await idAt('LIS-007');
    await ask(id, { costCents: 15000 });
    const again = await ask(id, { costCents: 15000 });
    assert.deepEqual([again.status, again.body.error.field], [400, 'costCents']);
    assert.match(again.body.error.message, /€150 is already approved/);
    const more = (await ask(id, { costCents: 30000 })).body;
    assert.deepEqual([more.status, more.approvedCents], ['waiting', 15000]);
    await answer(more.id);
    assert.equal((await app.detail(id)).approvedCents, 30000); // replaced, not added
  });

  test('what was approved on a merged report counts, until a new total is approved', async () => {
    await rule({ upToCents: 20000 });
    const id = await idAt('LIS-014');
    const dup = (await app.inbound({ from: '+351 912 345 678', text: 'Still no heating!! The flat is freezing' })).body.requestId;
    await ask(id, { costCents: 10000 });
    await ask(dup, { costCents: 15000 });
    await post('/api/demo/skip', { hours: 1 }, ANA);
    await post(`/api/requests/${dup}/merge`, {}, ANA);
    assert.equal((await app.detail(id)).approvedCents, 25000);
    await post('/api/demo/skip', { hours: 1 }, ANA);
    const d = (await ask(id, { costCents: 26000 })).body;
    await answer(d.id);
    assert.equal((await app.detail(id)).approvedCents, 26000);
  });

  test('a report merged in while a decision waits is part of the total that is answered', async () => {
    await rule({ upToCents: 20000 });
    const id = await idAt('LIS-014');
    const dup = (await app.inbound({ from: '+351 912 345 678', text: 'Still no heating!! The flat is freezing' })).body.requestId;
    const d = (await ask(id, { costCents: 45000 })).body;
    await ask(dup, { costCents: 18000 });
    await post('/api/demo/skip', { hours: 1 }, ANA);
    await post(`/api/requests/${dup}/merge`, {}, ANA);
    assert.equal((await list()).waiting[0].approvedCents, 18000);
    await post('/api/demo/skip', { hours: 1 }, ANA);
    await answer(d.id);
    assert.equal((await app.detail(id)).approvedCents, 45000);
  });

  test('a chain of merges keeps every approved amount', async () => {
    await rule({ upToCents: 20000 });
    const [a, b, c] = [await idAt('LIS-014'), await idAt('LIS-007'), await idAt('OPO-031')];
    const merge = async (from, to) => {
      app.db.prepare('UPDATE requests SET duplicate_of = ? WHERE id = ?').run(to, from);
      assert.equal((await post(`/api/requests/${from}/merge`, {}, ANA)).status, 200);
      await post('/api/demo/skip', { hours: 1 }, ANA);
    };
    await ask(a, { costCents: 18000 });
    await merge(a, b);
    await ask(c, { costCents: 10000 });
    await merge(b, c);
    assert.equal((await app.detail(c)).approvedCents, 28000);
    assert.equal((await ask(c, { costCents: 19000 })).status, 400);
  });

  test('after the property changes, the same total can be asked again and meets its rules', async () => {
    const { id } = (await app.queue()).items.find((i) => !i.property);
    await rule({ propertyId: app.propertyId('LIS-014'), overCents: 20000, action: 'owner' });
    await answer((await ask(id, { costCents: 60000 })).body.id);
    assert.deepEqual([(await app.detail(id)).askAgain, (await ask(id, { costCents: 60000 })).status], [false, 400]);
    await app.call('PATCH', `/api/requests/${id}`, { body: { propertyId: app.propertyId('LIS-014') }, staff: ANA });
    const d = await app.detail(id);
    assert.deepEqual([d.askAgain, d.approvedCents], [true, 60000]);
    assert.equal((await ask(id, { costCents: 15000 })).status, 400); // a smaller total can't slip through
    await post('/api/demo/skip', { hours: 1 }, ANA);
    const again = (await ask(id, { costCents: 60000 })).body;
    assert.equal(again.ownerMustAgree, true);
    await answer(again.id);
    assert.deepEqual([(await app.detail(id)).askAgain, (await app.detail(id)).approvedCents], [false, 60000]);
  });

  test('a vendor\'s invoicing exceptions are shown without a property too', async () => {
    const { id } = (await app.queue()).items.find((i) => !i.property);
    const note = app.db.prepare('SELECT contractor_id, body FROM notes WHERE invoicing = 1 AND contractor_id IS NOT NULL AND removed_at IS NULL').get();
    app.db.prepare('UPDATE requests SET contractor_id = ? WHERE id = ?').run(note.contractor_id, id);
    assert.ok((await ask(id, { costCents: 60000 })).body.invoicing.some((n) => n.body === note.body));
    assert.ok(JSON.parse(app.db.prepare('SELECT facts FROM decisions').get().facts).invoicing.includes(note.body));
  });

  test('after a decline, a smaller amount is not approved by a rule', async () => {
    await rule({ upToCents: 20000 });
    const id = await idAt('LIS-007');
    const big = (await ask(id, { costCents: 60000 })).body;
    await answer(big.id, { answer: 'declined', reason: 'Too expensive' });
    const small = (await ask(id, { costCents: 19000 })).body;
    assert.deepEqual([small.status, small.rule, small.declinedBefore, names(small)], ['waiting', null, true, ['Carmen']]);
  });

  test('while one waits, nothing can leave the question behind', async () => {
    const id = await idAt('LIS-014');
    const dup = (await app.inbound({ from: '+351 912 345 678', text: 'Still no heating!! The flat is freezing' })).body.requestId;
    const d = (await ask(dup, { type: 'exception', question: 'May we visit on Sunday?' })).body;
    const patch = (body) => app.call('PATCH', `/api/requests/${dup}`, { body, staff: ANA });
    const blocked = [
      await ask(dup, { costCents: 100 }), await post(`/api/requests/${dup}/close`, { note: 'All fixed' }, ANA), await post(`/api/requests/${dup}/merge`, {}, ANA),
      await patch({ category: 'locks' }), await patch({ propertyId: app.propertyId('LIS-007') }),
    ];
    assert.deepEqual(blocked.map((r) => r.status), [409, 409, 409, 409, 409]);
    assert.equal((await patch({ status: 'waiting', holdReason: 'tenant' })).status, 200);
    assert.equal((await post(`/api/decisions/${d.id}/withdraw`, {}, JAVIER)).status, 403);
    assert.equal((await post(`/api/decisions/${d.id}/withdraw`, {}, ANA)).body.status, 'withdrawn');
    assert.equal((await post(`/api/requests/${dup}/merge`, {}, ANA)).body.id, id);
  });

  test('the second answer is refused and says who was first', async () => {
    const d = (await ask(await idAt('LIS-007'), { costCents: 60000 })).body;
    await answer(d.id);
    const second = await answer(d.id, { answer: 'declined', reason: 'Too expensive' });
    assert.deepEqual([second.status, second.body.error.message], [409, 'This decision was already approved by Carmen López']);
    assert.equal((await post(`/api/decisions/${d.id}/withdraw`, {}, ANA)).status, 409);
    assert.equal((await list()).decided[0].status, 'approved');
  });

  test('a handover moves who records the owner\'s answer, and nobody left means the team lead', async () => {
    const place = app.propertyId('LIS-007');
    app.db.prepare('UPDATE properties SET main_staff_id = 1, backup_staff_id = NULL WHERE id = ?').run(place);
    const main = await rule({ upToCents: 50000, action: 'owner' });
    const d = (await ask(await idAt('LIS-007'), { costCents: 30000 }, CARMEN)).body;
    assert.deepEqual(names(d), ['Ana']);
    assert.equal((await app.call('DELETE', `/api/rules/${main.id}`, { staff: CARMEN })).status, 204); // changes only what is asked later
    await post('/api/handover', { fromId: ANA, toId: JAVIER, properties: true }, CARMEN);
    const now = async () => names((await list()).waiting[0]);
    assert.deepEqual(await now(), ['Javier']);
    await app.call('PATCH', `/api/properties/${place}`, { body: { mainStaffId: null }, staff: CARMEN });
    assert.deepEqual(await now(), ['Carmen']);
  });

  test('an answer can become a rule, and both are saved or neither', async () => {
    const d = (await ask(await idAt('OPO-031'), { costCents: 60000 })).body;
    const next = { type: 'spending', category: 'heating', upToCents: 60000, action: 'approve' };
    assert.equal((await answer(d.id, { rule: { ...next, upToCents: null } })).status, 400);
    assert.equal((await list()).waiting.length, 1);
    assert.equal((await answer(d.id, { rule: next })).status, 200);
    assert.equal((await ask(await idAt('MAD-007'), { costCents: 58000 }, JAVIER)).body.status, 'approved');
  });

  test('only a team lead changes rules, and a new one replaces an overlapping one', async () => {
    const small = await rule({ upToCents: 20000 });
    assert.equal((await post('/api/rules', { type: 'spending', upToCents: 100, action: 'approve' }, ANA)).status, 403);
    assert.equal((await app.call('DELETE', `/api/rules/${small.id}`, { staff: ANA })).status, 403);
    assert.equal((await post('/api/rules', { type: 'exception', action: 'approve' }, CARMEN)).status, 400);
    assert.equal((await post('/api/rules', { type: 'exception', action: 'main', propertyId: 9999 }, CARMEN)).status, 400);
    const bigger = await rule({ upToCents: 30000 });
    const { rules, removed } = (await app.call('GET', '/api/rules')).body;
    assert.deepEqual([rules.map((r) => r.id), removed.map((r) => [r.id, r.removedBy.name])], [[bigger.id], [[small.id, 'Carmen López']]]);
    // An answer by someone who is not a lead can't bring a rule with it.
    await rule({ overCents: 30000, action: 'main' });
    const d = (await ask(await idAt('LIS-014'), { costCents: 40000 })).body;
    assert.equal((await answer(d.id, { rule: { type: 'spending', upToCents: 40000, action: 'approve' } }, JAVIER)).status, 403);
    assert.equal((await list()).waiting.length, 1);
  });

  test('similar decisions: most in common first, only those a person answered and still stand', async () => {
    const past = async (ref, costCents, o = {}) => {
      const d = (await ask(await idAt(ref), { costCents, ...o }, JAVIER)).body;
      if (d.status === 'waiting') await answer(d.id, { reason: `Reason ${costCents}` });
      return d.id;
    };
    await past('OPO-031', 55000);
    const samePlace = await past('LIS-014', 10000);
    await past('LIS-011', 60000); // electrical, elsewhere: nothing in common
    const d = (await ask(await idAt('LIS-014'), { costCents: 60000 }, JAVIER)).body; // his since he asked
    const seen = async () => (await list()).waiting[0].similar.map((s) => [s.costCents, s.why]);
    assert.deepEqual(await seen(), [[10000, 'Same property, same category'], [55000, 'Same category']]);
    assert.equal((await post(`/api/decisions/${samePlace}/example`, { use: false }, ANA)).status, 403);
    await post(`/api/decisions/${samePlace}/example`, { use: false }, CARMEN);
    assert.deepEqual(await seen(), [[55000, 'Same category']]);
    await post(`/api/decisions/${samePlace}/example`, { use: true }, CARMEN);
    await post(`/api/decisions/${d.id}/withdraw`, {}, JAVIER);
    await rule({ upToCents: 99900 });
    await ask(await idAt('MAD-007'), { costCents: 59900 }); // approved by the rule
    const e = (await ask(await idAt('LIS-014'), { costCents: 100000 }, JAVIER)).body;
    assert.deepEqual(e.similar.map((s) => s.costCents), [10000, 55000]);
    assert.equal((await post(`/api/decisions/${d.id}/example`, { use: false }, CARMEN)).status, 400); // withdrawn
  });

  test('the numbers count who decided: a rule, the owner or the team lead', async () => {
    await rule({ upToCents: 20000 });
    await rule({ propertyId: app.propertyId('LIS-014'), overCents: 20000, action: 'owner' });
    await ask(await idAt('LIS-007'), { costCents: 10000 });
    const owner = (await ask(await idAt('LIS-014'), { costCents: 30000 })).body;
    await answer(owner.id, {}, ANA); // the main person writes down what the owner said
    const lead = (await ask(await idAt('MAD-002'), { costCents: 40000 })).body;
    await answer(lead.id);
    assert.deepEqual((await list()).numbers, { now: { rule: 1, owner: 1, lead: 1, total: 3 }, before: { rule: 0, owner: 0, lead: 0, total: 0 } });
  });

  test('a late decision raises one alert and one email, makes the request late, and clears', async () => {
    const id = await idAt('LIS-007'); // arrived 40 minutes ago
    app.db.prepare("UPDATE requests SET level = 'normal', level_source = 'staff' WHERE id = ?").run(id);
    const d = (await ask(id, { costCents: 60000 })).body;
    const alerts = async () => (await app.call('GET', '/api/alerts')).body.open.filter((a) => a.request.id === id).map((a) => a.type);
    assert.deepEqual([await alerts(), (await app.detail(id)).overdue], [[], false]);
    await post('/api/demo/skip', { hours: 24 }, ANA);
    await post('/api/demo/skip', { hours: 1 }, ANA);
    const late = await app.detail(id);
    assert.deepEqual([await alerts(), late.overdue, late.dueType, (await list()).waiting[0].overdue], [['decision'], true, 'decision', true]);
    const mails = (await app.call('GET', '/api/outbox')).body.filter((m) => m.requestId === id);
    assert.equal(mails.length, 1);
    assert.match(mails[0].body, /To decide: Replace the valve\?/);
    await answer(d.id);
    assert.deepEqual([await alerts(), (await app.detail(id)).overdue], [[], false]);
  });

  test('the facts are kept as they were, without the tenant\'s name, phone or email', async () => {
    const id = await idAt('LIS-014');
    await ask(id, { costCents: 60000 });
    await post(`/api/requests/${id}/level`, { level: 'low', reason: 'Tenant is away' }, ANA);
    const facts = JSON.parse(app.db.prepare('SELECT facts FROM decisions').get().facts);
    assert.deepEqual([facts.property, facts.category, facts.priority, facts.tenantPriority], ['LIS-014', 'heating', 'urgent', 'Infant at home']);
    assert.ok(facts.invoicing.includes('Owner approves any work over €200 before it starts.'));
    assert.doesNotMatch(JSON.stringify(facts), /Marta|912345678|@/);
  });
});

test('the sample data shows the bottleneck shrinking, and something for each person', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const call = async (path) => (await app.call('GET', path)).body;
  const { waiting, decided, numbers } = await call('/api/decisions');
  assert.equal((await call('/api/rules')).rules.length, 7);
  assert.deepEqual(waiting.map((d) => [d.costCents, d.sentTo.map((s) => s.id), d.overdue]), [[null, [CARMEN], true], [24000, [CARMEN], false], [60000, [CARMEN], false]]);
  assert.ok(decided.length >= 18);
  assert.equal(new Set(decided.map((d) => d.type)).size, 4);
  const share = (n) => n.lead / n.total;
  assert.ok(numbers.now.total >= 10 && share(numbers.now) < share(numbers.before) / 2);
  for (const d of [waiting[0], waiting[2]]) assert.ok(d.similar.length, d.question);
  assert.equal(waiting[2].similar[0].why, 'Same property, same category, same vendor');
  // Two heating requests are left for the walkthrough, besides Marta Silva's.
  const free = (await app.queue()).items.filter((r) => r.category === 'heating' && !r.waitingDecision).map((r) => r.property.ref);
  assert.deepEqual(free.sort(), ['LIS-014', 'MAD-007', 'OPO-031']);
  // Every sample answer follows the same rules as a real one.
  for (const d of decided) assert.notEqual(d.askedBy.id, d.answeredBy?.id, d.question);
  assert.equal((await app.call('POST', '/api/demo/reset', { body: {}, staff: ANA })).status, 204);
  assert.equal((await call('/api/decisions')).waiting.length, 3);
});

describe('similar past decisions include what owners answered', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(() => app.close());

  test("an owner's answer is shown as similar, like the team lead's", async () => {
    const similar = async () => (await app.call('GET', '/api/decisions')).body.waiting.flatMap((d) => d.similar.map((s) => s.id));
    const shown = await similar();
    assert.ok(shown.length > 0);
    // The same past decision, recorded as the owner's answer instead of the lead's.
    app.db.prepare("UPDATE decisions SET answered_as = 'owner' WHERE id = ?").run(shown[0]);
    assert.ok((await similar()).includes(shown[0]));
  });
});
