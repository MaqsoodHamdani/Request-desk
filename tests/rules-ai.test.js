// Rules in plain words: AI names the rule, the app does what it says and checks the amounts.
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { ANA, CARMEN, JAVIER, startApp } from './helpers.js';
import { withoutPersonalData } from '../server/domain/text.js';
import { makeAnthropicLlm } from '../server/providers/llm/anthropic.js';

let app, calls, reply;
const llm = { name: 'fake', analyse: async () => { throw Object.assign(new Error(), { code: 'unknown_message' }); }, chooseRule: async (q) => { calls.push(q); return reply(q); } };
/** AI chooses the first rule with this word in it. */
const picks = (word, confidence = 95) => { reply = (q) => ({ rule: q.rules.findIndex((r) => r.body.includes(word)), confidence }); };
beforeEach(async () => {
  app = await startApp({ llm });
  app.db.exec('DELETE FROM decisions; DELETE FROM rules; DELETE FROM alerts');
  calls = [];
  reply = () => ({ rule: null, confidence: 90 });
});
afterEach(() => app.close());

const post = (path, body, staff = ANA) => app.call('POST', path, { body, staff });
const rule = async (o) => { const r = await post('/api/rules', o, CARMEN); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const PAINT = { body: 'Tenants may paint if they use white', action: 'approve' };
const at = async (ref) => (await app.find(ref)).id;
const ask = async (o = {}, ref = 'OPO-022', staff = ANA) => { const id = await at(ref); await app.own(id, staff); return (await post(`/api/requests/${id}/decisions`, { type: 'exception', question: 'May the tenant paint it white?', ...o }, staff)).body; };
const took = (d) => [d.status, d.rule?.action ?? null];

describe('what AI finds', () => {
  test('sure, and the rule approves: approved at once, with the rule and how sure it was', async () => {
    const { id } = await rule(PAINT);
    picks('paint');
    const d = await ask();
    assert.deepEqual([d.status, d.answeredAs, d.rule.id, d.ai.confidence, d.ai.followed], ['approved', 'rule', id, 95, true]);
    const entry = (await app.detail(d.request.id)).activity.at(-1);
    assert.match(entry.reason, /Tenants may paint.*AI was 95% sure/);
    assert.deepEqual(calls[0].rules, [{ body: PAINT.body, then: 'approve automatically' }]);
    // The team lead gets a notice, so a wrong answer is caught early. Time limits don't clear it.
    await post('/api/demo/skip', { hours: 1 });
    const notices = (await app.call('GET', '/api/alerts')).body.open.filter((a) => a.type === 'ai_answered');
    assert.deepEqual(notices.map((a) => [a.request.id, a.label]), [[d.request.id, 'Answered by AI']]);
    // AI answers there again: still one notice, and the answer is saved.
    assert.equal((await ask()).status, 'approved');
    assert.equal((await app.call('GET', '/api/alerts')).body.open.filter((a) => a.type === 'ai_answered').length, 1);
  });

  test('sure, and the rule says what to do: staff get its own words and nothing waits', async () => {
    await rule({ body: 'We do not pay for a missed visit.', action: 'tell' });
    picks('missed');
    const d = await ask({ type: 'vendor_conflict', question: 'They missed the visit. Do we pay?' });
    assert.deepEqual([d.status, d.rule.body], ['told', 'We do not pay for a missed visit']);
    assert.equal((await app.detail(d.request.id)).approvedCents, 0);
  });

  test('sure, and the rule needs the owner: the property\'s people record the owner\'s answer', async () => {
    await rule({ body: 'Rent in two parts needs the owner\'s yes', action: 'owner' });
    picks('two parts');
    const d = await ask({ question: 'May they pay the rent in two parts?' }, 'OPO-022'); // Ana's request: only she asks
    assert.deepEqual([...took(d), d.sentTo.map((s) => s.id)], ['waiting', 'owner', [ANA, JAVIER]]);
    assert.equal((await app.call('GET', '/api/alerts')).body.open.filter((a) => a.type === 'ai_answered').length, 0); // nothing was answered
  });

  test('not sure: the team lead decides, even when an exact rule would approve, and sees the rule', async () => {
    await rule({ type: 'spending', action: 'approve', upToCents: 20000 });
    await rule({ body: 'Second-hand appliances are never bought', action: 'tell' });
    picks('Second-hand', 69);
    const d = await ask({ type: 'spending', costCents: 9000, question: 'Buy a fridge?' });
    assert.deepEqual([...took(d), d.sentTo[0].id, d.ai.sure, d.ai.followed], ['waiting', null, CARMEN, false, false]);
    assert.match(d.ai.rule, /Second-hand/);
  });

  test('no rule in plain words fits: the exact rules count', async () => {
    await rule(PAINT);
    await rule({ type: 'spending', action: 'approve', upToCents: 20000 });
    const d = await ask({ type: 'spending', costCents: 9000, question: 'New tap?' });
    assert.deepEqual([...took(d), d.ai], ['approved', 'approve', null]);
  });

  test('AI fails or answers nonsense: the exact rules count, and the rest goes to the team lead', async (t) => {
    t.mock.method(console, 'warn', () => {});
    await rule(PAINT);
    for (const bad of [() => { throw new Error('down'); }, () => ({ rule: 7, confidence: 90 }), () => ({ rule: 0, confidence: 'very' }), () => null]) {
      reply = bad;
      const d = await ask();
      assert.deepEqual([...took(d), d.sentTo[0].id], ['waiting', null, CARMEN]);
      await post(`/api/decisions/${d.id}/withdraw`, {});
    }
  });
});

describe('a €150 cost, a rule up to €200, and a written rule about vendors coming back', () => {
  /** What the model itself answers, read by the real provider. */
  const says = (out) => {
    const answer = { rule: '1', subject: 'same', conditions: 'one is broken', outcome: 'fits', confidence: '20%', ...out };
    const real = makeAnthropicLlm({ apiKey: 'x', fetchImpl: async () => new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] })) });
    reply = (q) => real.chooseRule(q);
  };
  const cost = (euros, ref) => ask({ type: 'spending', costCents: euros * 100, question: 'Send Fixa Lda: the field team has no room' }, ref);
  const written = () => rule({ body: 'We do not pay a vendor to come back when their own repair fails', action: 'tell' });
  const upTo200 = () => rule({ type: 'spending', action: 'approve', upToCents: 20000 });

  test('the written rule is about something else: the €200 rule approves, up to its limit and no further', async () => {
    await written(); const { id } = await upTo200();
    says({ subject: 'another' });
    const d = await cost(150);
    assert.deepEqual([d.status, d.answeredAs, d.rule.id, d.ai], ['approved', 'rule', id, null]);
    assert.deepEqual(took(await cost(200, 'LIS-033')), ['approved', 'approve']);
    const over = await cost(250, 'LIS-011');
    assert.deepEqual([...took(over), over.sentTo[0].id], ['waiting', null, CARMEN]);
    assert.equal(calls.length, 3);
  });

  test('on the right subject but unclear or not met: the team lead decides, however low the confidence', async () => {
    await written(); await upTo200();
    for (const [conditions, confidence] of [['one is broken', '10%'], ['one is not mentioned', '20%'], ['all met', '35%'], ['one is broken', '95%']]) {
      says({ conditions, confidence });
      const d = await cost(150);
      assert.deepEqual([...took(d), d.sentTo[0].id, d.ai.sure], ['waiting', null, CARMEN, false], `${conditions}, ${confidence}`);
      await post(`/api/decisions/${d.id}/withdraw`, {});
    }
  });

  test('called another subject, but not that unsure: the team lead decides', async () => {
    await written(); await upTo200();
    says({ subject: 'another', confidence: '60%' });
    assert.deepEqual(took(await cost(150)), ['waiting', null]);
    says({ subject: 'another', conditions: 'all met', confidence: '95%' });
    assert.deepEqual(took(await cost(150, 'LIS-033')), ['waiting', null]);
  });

  test('the written rule is about something else, and no other rule covers the cost: the team lead decides', async () => {
    await written();
    says({ subject: 'another' });
    assert.deepEqual(took(await cost(150)), ['waiting', null]);
  });

  test('the written rule clearly fits: it is followed, not the €200 rule', async () => {
    await written(); await upTo200();
    says({ conditions: 'all met', confidence: '90%' });
    const d = await cost(150);
    assert.deepEqual([...took(d), d.ai.followed], ['told', 'tell', true]);
  });
});

describe('what AI can never do', () => {
  test('approve money: without a limit in the rule, the usual amounts apply', async () => {
    await rule(PAINT);
    await rule({ type: 'spending', action: 'approve', upToCents: 20000 });
    picks('paint');
    assert.deepEqual(took(await ask({ costCents: 90000 })), ['waiting', null]);
    assert.deepEqual(took(await ask({ costCents: 15000 }, 'LIS-033')), ['approved', 'approve']);
  });

  test('go over the limit in the rule, or skip it when no cost is given', async () => {
    await rule({ body: 'Lost keys may be replaced', action: 'approve', upToCents: 5000 });
    picks('keys');
    assert.deepEqual(took(await ask({ type: 'spending', costCents: 5001 })), ['waiting', null]);
    assert.deepEqual(took(await ask({}, 'LIS-033')), ['waiting', null]);
    assert.deepEqual(took(await ask({ type: 'spending', costCents: 5000 }, 'LIS-011')), ['approved', 'approve']);
  });

  test('skip the owner', async () => {
    await rule(PAINT);
    await rule({ type: 'spending', action: 'owner', overCents: 20000, upToCents: 50000 });
    picks('paint');
    assert.deepEqual(took(await ask({ type: 'spending', costCents: 30000 })), ['waiting', 'owner']);
    assert.deepEqual(took(await ask({ costCents: 30000 }, 'LIS-033')), ['waiting', 'owner']);
    assert.deepEqual(took(await ask({ costCents: 60000 }, 'LIS-011')), ['waiting', null]);
    assert.equal(calls.length, 0);
  });

  test('say yes after a person said no', async () => {
    await rule(PAINT);
    const d = await ask();
    await post(`/api/decisions/${d.id}/answer`, { answer: 'declined', reason: 'Not here' }, CARMEN);
    picks('paint');
    assert.deepEqual(took(await ask()), ['waiting', null]);
    assert.equal(calls.length, 1);
  });

  test('use a rule of another property, or see who the tenant is', async () => {
    await rule({ ...PAINT, propertyId: app.propertyId('LIS-003') });
    await ask();
    assert.equal(calls.length, 0);
    await rule(PAINT);
    const name = (await app.detail(await at('LIS-033'))).tenant.fullName;
    await ask({ question: `May ${name} (a.b@mail.com, +351 912 345 678) paint?` }, 'LIS-033');
    assert.equal(calls[0].question, 'May [tenant] ([email], [phone]) paint?');
  });

  test('answer for a request that was finished meanwhile', async () => {
    await rule(PAINT);
    const id = await at('OPO-022');
    reply = async () => { await post(`/api/requests/${id}/close`, { note: 'Done already' }); return { rule: 0, confidence: 95 }; };
    assert.equal((await post(`/api/requests/${id}/decisions`, { type: 'exception', question: 'May they paint?' })).status, 409);
  });
});

test('without AI: the owner\'s rule for exceptions holds, whatever the cost', async () => {
  await rule({ type: 'exception', action: 'owner' });
  assert.deepEqual(took(await ask({}, 'OPO-022')), ['waiting', 'owner']);
  assert.deepEqual(took(await ask({ costCents: 90000 }, 'LIS-033')), ['waiting', 'owner']);
});

describe('taking an answer back', () => {
  const reopen = (d, staff) => post(`/api/decisions/${d.id}/reopen`, {}, staff);

  test('whoever asked can send a rule\'s answer to the team lead', async () => {
    await rule(PAINT);
    picks('paint');
    const d = await ask();
    assert.equal((await reopen(d, JAVIER)).status, 403);
    const again = await reopen(d, ANA);
    assert.deepEqual([again.status, again.body.status, again.body.rule, again.body.sentTo[0].id], [200, 'waiting', null, CARMEN]);
    assert.equal((await app.detail(d.request.id)).activity.at(-1).type, 'decision_reopened');
  });

  test('a mistaken approval: only the lead takes it back, and the money no longer counts', async () => {
    const d = await ask({ type: 'spending', costCents: 60000, question: 'New pump?' });
    await post(`/api/decisions/${d.id}/answer`, { answer: 'approved', reason: 'Meant 60' }, CARMEN);
    assert.equal((await app.detail(d.request.id)).approvedCents, 60000);
    assert.equal((await reopen(d, ANA)).status, 403);
    assert.equal((await reopen(d, CARMEN)).status, 200);
    assert.equal((await app.detail(d.request.id)).approvedCents, 0);
    assert.equal((await reopen(d, CARMEN)).status, 409);
  });

  test('not once a newer decision was asked, or the request is done', async () => {
    const first = await ask();
    await post(`/api/decisions/${first.id}/answer`, { answer: 'approved', reason: 'Fine' }, CARMEN);
    const second = await ask();
    assert.equal((await reopen(first, CARMEN)).status, 409);
    await post(`/api/decisions/${second.id}/answer`, { answer: 'approved', reason: 'Fine' }, CARMEN);
    await post(`/api/requests/${first.request.id}/close`, { note: 'Painted' });
    assert.equal((await reopen(second, CARMEN)).status, 409);
  });
});

test('a rule in plain words: checked, readable, and never replaces another', async () => {
  for (const bad of [{ body: 'Short', action: 'tell' }, { body: PAINT.body, action: 'sing' }, { type: 'exception', action: 'tell' }]) assert.equal((await post('/api/rules', bad, CARMEN)).status, 400);
  assert.equal((await post('/api/rules', PAINT, ANA)).status, 403);
  const a = await rule({ ...PAINT, upToCents: 5000, propertyId: app.propertyId('LIS-003') });
  assert.equal(a.text, '“Tenants may paint if they use white” (at LIS-003, up to €50): approve automatically');
  await rule(PAINT);
  assert.equal((await app.call('GET', '/api/rules')).body.rules.length, 2);
});

test('names, emails and phones are taken out, prices and dates are not', () => {
  assert.equal(withoutPersonalData('João Ferreira asks: pay €1,200 on 2026-12-24? Call 912345678.', 'João Ferreira'), '[tenant] asks: pay €1,200 on 2026-12-24? Call [phone].');
  assert.equal(withoutPersonalData('Ana\'s banana', 'Ana Sá'), '[tenant]\'s banana');
});
