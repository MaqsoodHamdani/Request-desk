// One shared contract test per provider kind, run against every implementation.
// The real Anthropic call runs only when ANTHROPIC_API_KEY is set.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_KEYS } from '../server/domain/categories.js';
import { LEVELS } from '../server/domain/weights.js';
import { noneLlm } from '../server/providers/llm/none.js';
import { makeMockLlm } from '../server/providers/llm/mock.js';
import { makeAnthropicLlm } from '../server/providers/llm/anthropic.js';
import { createMessaging } from '../server/providers/messaging/index.js';
import { SAMPLE_MESSAGES } from '../server/providers/messaging/sample-messages.js';
import { makeRepos } from '../server/db/repos.js';
import { buildPayload } from '../web/src/payloads.js';
import { startApp } from './helpers.js';

const fakeFetch = (reply, { status = 200 } = {}) => async () => new Response(JSON.stringify(reply), { status });
const reply = (obj, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(obj) }], ...extra });
const good = { level: 'normal', category: 'locks', confidence: '90%' };
const ask = { categories: CATEGORY_KEYS, levels: LEVELS };

const working = {
  mock: makeMockLlm({ mode: 'ok' }),
  'anthropic (stubbed HTTP)': makeAnthropicLlm({ apiKey: 'test', fetchImpl: fakeFetch(reply(good)) }),
};
if (process.env.ANTHROPIC_API_KEY) working['anthropic (live)'] = makeAnthropicLlm({ apiKey: process.env.ANTHROPIC_API_KEY, timeoutMs: 20_000 });

describe('AI contract', () => {
  for (const [name, llm] of Object.entries(working)) {
    test(`${name}: returns a known level and category, and how sure it is`, async () => {
      const out = await llm.analyse({ text: 'Can someone look at the thing by the door?', ...ask });
      assert.deepEqual(Object.keys(out).sort(), ['category', 'confidence', 'level']);
      assert.ok(CATEGORY_KEYS.includes(out.category) && LEVELS.includes(out.level));
    });
  }

  test('choosing a rule: its place in the list, or null for none', async () => {
    const rules = [{ body: 'Tenants may paint the walls white', then: 'approve automatically' }, { body: 'Lost keys are paid by the tenant', then: 'staff follow the rule' }];
    const q = { question: 'She lost her keys. Who pays?', cost: '€20', about: 'Locks: lost keys', rules };
    assert.deepEqual(await makeMockLlm().chooseRule(q), { rule: 1, confidence: 90 });
    let sent;
    const stub = (out) => makeAnthropicLlm({ apiKey: 'x', fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return fakeFetch(reply(out))(); } });
    const fits = { rule: '2', subject: 'same', conditions: 'all met', outcome: 'fits', confidence: '85%' };
    assert.deepEqual(await stub(fits).chooseRule(q), { rule: 1, confidence: 85 });
    assert.deepEqual(await stub({ ...fits, conditions: 'one is broken' }).chooseRule(q), { rule: 1, confidence: 40 });
    assert.deepEqual(await stub({ ...fits, outcome: 'does not fit' }).chooseRule(q), { rule: 1, confidence: 40 });
    // About something else and unsure: no rule. On the right subject, or not that unsure: a person looks at it.
    const other = { ...fits, subject: 'another', conditions: 'one is broken' };
    assert.deepEqual(await stub({ ...other, confidence: '35%' }).chooseRule(q), { rule: null, confidence: 35 });
    assert.deepEqual(await stub({ ...other, confidence: '40%' }).chooseRule(q), { rule: 1, confidence: 40 });
    assert.deepEqual(await stub({ ...fits, subject: 'another', confidence: '90%' }).chooseRule(q), { rule: 1, confidence: 40 });
    assert.deepEqual(await stub({ ...other, subject: 'same', confidence: '10%' }).chooseRule(q), { rule: 1, confidence: 10 });
    await assert.rejects(stub({ ...fits, subject: undefined }).chooseRule(q), { code: 'invalid_response' });
    assert.deepEqual(sent.output_config.format.schema.properties.rule.enum, ['none', '1', '2']);
    assert.match(sent.messages[0].content, /2\. Lost keys are paid by the tenant -> staff follow the rule[^]*Total cost: €20/);
    assert.deepEqual(await stub({ ...fits, rule: 'none', confidence: '95%' }).chooseRule(q), { rule: null, confidence: 95 });
    await assert.rejects(stub({ ...fits, rule: '3' }).chooseRule(q), { code: 'invalid_response' });
    await assert.rejects(noneLlm.chooseRule(q), { code: 'not_configured' });
  });

  test('the mock knows every sample message', async () => {
    for (const m of SAMPLE_MESSAGES.filter((s) => s.text)) {
      const out = await makeMockLlm().analyse({ text: m.text, ...ask });
      assert.ok(CATEGORY_KEYS.includes(out.category) && LEVELS.includes(out.level), m.id);
    }
  });

  const anthropic = (fetchImpl) => makeAnthropicLlm({ apiKey: 'x', fetchImpl });
  const failing = {
    'none → not_configured': [noneLlm, 'not_configured'],
    'mock error → provider_error': [makeMockLlm({ mode: 'error' }), 'provider_error'],
    'mock, message it does not know → unknown_message': [makeMockLlm(), 'unknown_message'],
    'anthropic HTTP 500 → provider_error': [anthropic(fakeFetch({}, { status: 500 })), 'provider_error'],
    'anthropic HTTP 401 (bad key) → provider_error': [anthropic(fakeFetch({}, { status: 401 })), 'provider_error'],
    'anthropic not JSON → invalid_response': [anthropic(fakeFetch({ content: [{ type: 'text', text: 'Sure! Locks.' }] })), 'invalid_response'],
    'anthropic unknown category → invalid_response': [anthropic(fakeFetch(reply({ ...good, category: 'magic' }))), 'invalid_response'],
    'anthropic unknown level → invalid_response': [anthropic(fakeFetch(reply({ ...good, level: 'panic' }))), 'invalid_response'],
    'anthropic confidence above 100 → invalid_response': [anthropic(fakeFetch(reply({ ...good, confidence: '950%' }))), 'invalid_response'],
    'anthropic refusal → refused': [anthropic(fakeFetch(reply({}, { stop_reason: 'refusal' }))), 'refused'],
    'anthropic timeout → timeout': [anthropic(async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }), 'timeout'],
    'anthropic network down → provider_error': [anthropic(async () => { throw new TypeError('fetch failed'); }), 'provider_error'],
  };
  for (const [name, [llm, code]] of Object.entries(failing)) {
    test(`errors: ${name}`, async () => {
      await assert.rejects(llm.analyse({ text: 'x', ...ask }), (err) => err.code === code);
    });
  }

  test('no names, phones or addresses from our records reach the AI', async () => {
    let sent;
    const llm = makeAnthropicLlm({ apiKey: 'k', fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return fakeFetch(reply(good))(); } });
    const app = await startApp({ llm });
    try {
      const m = SAMPLE_MESSAGES.find((s) => s.id === 'toilet');
      await app.inbound({ channel: m.channel, from: m.from, text: m.text });
      assert.equal(sent.model, 'claude-haiku-5-5');
      assert.deepEqual(sent.output_config.format.schema.properties.level.enum, LEVELS);
      assert.match(sent.messages[0].content, /flagged as vulnerable in our records: yes/);
      assert.match(sent.messages[0].content, /only one/);
      const repos = makeRepos(app.db);
      const tenant = repos.tenants.findByContact(m.from);
      const property = repos.properties.get(tenant.propertyId);
      for (const value of [tenant.fullName, tenant.phone, tenant.priorityReason, property.ref, property.address]) {
        assert.ok(!JSON.stringify(sent).includes(value), value);
      }
    } finally {
      await app.close();
    }
  });
});

describe('channel contract', () => {
  const channels = createMessaging();

  for (const channel of ['whatsapp', 'email']) {
    const from = channel === 'email' ? 'ana@example.com' : '+351 912 345 678';
    test(`${channel}: parses the simulator's payload into a standard message`, async () => {
      const [msg, ...rest] = channels[channel].parseInbound(buildPayload({ channel, from, text: ' Leak ', id: 'm1' }));
      assert.equal(rest.length, 0);
      assert.deepEqual(msg, { channel, from: channel === 'email' ? from : '+351912345678', text: 'Leak', externalId: 'm1' });
      assert.equal(await channels[channel].send({ to: from, text: 'Hi' }), 'simulated');
    });
    for (const [name, body] of Object.entries({ 'an empty object': {}, null: null, 'the wrong shape': { entry: 'x' } })) {
      test(`${channel}: ${name} → invalid_payload`, () => {
        assert.throws(() => channels[channel].parseInbound(body), (err) => err.code === 'invalid_payload');
      });
    }
  }

  test('whatsapp: a photo is reported, reactions and delivery updates are ignored, several messages are all read', () => {
    const wrap = (value) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ value }] }] });
    assert.deepEqual(channels.whatsapp.parseInbound(wrap({ messages: [{ from: '1', id: 'p', type: 'image', image: {} }] })),
      [{ channel: 'whatsapp', from: '+1', text: 'Photo without text. Open WhatsApp to see it.', externalId: 'p', unread: true }]);
    assert.deepEqual(channels.whatsapp.parseInbound(wrap({ messages: [{ from: '1', id: 'r', type: 'reaction', reaction: { emoji: 'x' } }] })), []);
    assert.deepEqual(channels.whatsapp.parseInbound(wrap({ statuses: [{ id: 'x', status: 'read' }] })), []);
    const text = (id) => ({ from: '351', id, type: 'text', text: { body: id } });
    assert.deepEqual(channels.whatsapp.parseInbound(wrap({ messages: [text('a'), text('b')] })).map((m) => m.externalId), ['a', 'b']);
    // A broken one doesn't take the good one with it.
    assert.deepEqual(channels.whatsapp.parseInbound(wrap({ messages: [{ ...text('a'), from: undefined }, text('b')] })).map((m) => m.externalId), ['b']);
  });

  test('email: the subject is part of the message', () => {
    assert.equal(channels.email.parseInbound({ from: 'a@b.pt', subject: 'Gas leak', text: 'Please come' })[0].text, 'Gas leak\n\nPlease come');
  });

  test('every sample sender is a seeded tenant, except the unknown number', async () => {
    const app = await startApp();
    try {
      const repos = makeRepos(app.db);
      for (const s of SAMPLE_MESSAGES) assert.equal(Boolean(repos.tenants.findByContact(s.from)), !['unknown', 'address'].includes(s.id), s.id);
    } finally {
      await app.close();
    }
  });
});
