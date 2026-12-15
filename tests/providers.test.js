// One shared contract test per provider kind, run against every implementation.
// The real Anthropic call runs only when ANTHROPIC_API_KEY is set.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORY_KEYS } from '../server/domain/categories.js';
import { noneLlm } from '../server/providers/llm/none.js';
import { makeMockLlm } from '../server/providers/llm/mock.js';
import { makeAnthropicLlm } from '../server/providers/llm/anthropic.js';
import { mockMessaging } from '../server/providers/messaging/mock.js';
import { SAMPLE_MESSAGES } from '../server/providers/messaging/sample-messages.js';
import { startApp } from './helpers.js';

const fakeFetch = (reply, { status = 200 } = {}) => async () => new Response(JSON.stringify(reply), { status });
const reply = (obj, extra = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], ...extra });

const working = {
  mock: makeMockLlm({ mode: 'ok' }),
  'anthropic (stubbed HTTP)': makeAnthropicLlm({ apiKey: 'test', fetchImpl: fakeFetch(reply({ category: 'locks', summary: 'Door problem' })) }),
};
if (process.env.ANTHROPIC_API_KEY) working['anthropic (live)'] = makeAnthropicLlm({ apiKey: process.env.ANTHROPIC_API_KEY });

describe('language-model contract', () => {
  for (const [name, llm] of Object.entries(working)) {
    test(`${name}: returns { category, summary } with a known category`, async () => {
      const out = await llm.suggestCategory({ text: 'Can someone look at the thing by the door?', categories: CATEGORY_KEYS });
      assert.deepEqual(Object.keys(out).sort(), ['category', 'summary']);
      assert.ok(CATEGORY_KEYS.includes(out.category));
      assert.equal(typeof out.summary, 'string');
    });
  }

  const failing = {
    'none → not_configured': [noneLlm, 'not_configured'],
    'mock error → provider_error': [makeMockLlm({ mode: 'error' }), 'provider_error'],
    'anthropic HTTP 500 → provider_error': [makeAnthropicLlm({ apiKey: 'x', fetchImpl: fakeFetch({}, { status: 500 }) }), 'provider_error'],
    'anthropic not JSON → invalid_response': [makeAnthropicLlm({ apiKey: 'x', fetchImpl: fakeFetch({ content: [{ type: 'text', text: 'Sure! Locks.' }] }) }), 'invalid_response'],
    'anthropic unknown category → invalid_response': [makeAnthropicLlm({ apiKey: 'x', fetchImpl: fakeFetch(reply({ category: 'magic', summary: 's' })) }), 'invalid_response'],
    'anthropic refusal → refused': [makeAnthropicLlm({ apiKey: 'x', fetchImpl: fakeFetch(reply({}, { stop_reason: 'refusal' })) }), 'refused'],
    'anthropic timeout → timeout': [makeAnthropicLlm({ apiKey: 'x', fetchImpl: async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); } }), 'timeout'],
    'anthropic network down → provider_error': [makeAnthropicLlm({ apiKey: 'x', fetchImpl: async () => { throw new TypeError('fetch failed'); } }), 'provider_error'],
  };
  for (const [name, [llm, code]] of Object.entries(failing)) {
    test(`errors: ${name}`, async () => {
      await assert.rejects(llm.suggestCategory({ text: 'x', categories: CATEGORY_KEYS }), (err) => err.code === code);
    });
  }

  test('the anthropic request sends only the text and categories, with JSON output', async () => {
    let sent;
    const llm = makeAnthropicLlm({ apiKey: 'k', fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return fakeFetch(reply({ category: 'general', summary: 's' }))(); } });
    await llm.suggestCategory({ text: 'Strange smell', categories: CATEGORY_KEYS });
    assert.equal(sent.model, 'claude-haiku-5-5');
    assert.equal(sent.output_config.format.type, 'json_schema');
    assert.deepEqual(sent.output_config.format.schema.properties.category.enum, CATEGORY_KEYS);
    assert.equal('temperature' in sent, false);
    assert.match(sent.messages[0].content, /Strange smell/);
  });

  test('no names, phones or addresses reach the model', async () => {
    const inputs = [];
    const spy = { name: 'spy', async suggestCategory(input) { inputs.push(input); return { category: 'general', summary: 's' }; } };
    const app = await startApp({ llm: spy });
    try {
      const m = SAMPLE_MESSAGES.find((s) => s.id === 'vague');
      await app.call('POST', '/api/inbound/mock', { body: { channel: 'email', from: m.from, text: m.text } });
      assert.equal(inputs.length, 1);
      assert.deepEqual(Object.keys(inputs[0]).sort(), ['categories', 'text']);
      assert.equal(inputs[0].text, m.text);
      const tenant = app.db.prepare("SELECT t.full_name, t.phone, t.email, p.address FROM tenants t JOIN properties p ON p.id = t.property_id WHERE t.email = ?").get(m.from);
      for (const value of Object.values(tenant)) assert.ok(!JSON.stringify(inputs[0]).includes(value));
    } finally {
      await app.close();
    }
  });
});

describe('messaging contract', () => {
  test('mock: parses a valid payload into a standard message', () => {
    const msg = mockMessaging.parseInbound({ from: ' +351 912 345 678 ', text: ' Leak ' });
    assert.deepEqual(Object.keys(msg).sort(), ['channel', 'externalId', 'from', 'receivedAt', 'text']);
    assert.deepEqual([msg.channel, msg.from, msg.text], ['whatsapp', '+351 912 345 678', 'Leak']);
    assert.equal(msg.receivedAt, null);
    assert.equal(mockMessaging.parseInbound({ from: 'a', text: 'b', receivedAt: '2026-01-01T09:00:00+01:00' }).receivedAt, '2026-01-01T08:00:00.000Z');
    assert.equal(mockMessaging.verify({}, ''), true);
  });

  for (const [name, body] of Object.entries({
    'missing text': { from: '+351 1' },
    'missing sender': { text: 'hi' },
    'unknown channel': { from: 'a', text: 'b', channel: 'sms' },
    'future time': { from: 'a', text: 'b', receivedAt: '2999-01-01T00:00:00Z' },
    'not an object': null,
  })) {
    test(`mock: ${name} → invalid_payload`, () => {
      assert.throws(() => mockMessaging.parseInbound(body), (err) => err.code === 'invalid_payload');
    });
  }

  test('every sample sender is a seeded tenant, except the unknown number', async () => {
    const app = await startApp();
    try {
      const { makeRepos } = await import('../server/db/repos.js');
      const repos = makeRepos(app.db);
      for (const s of SAMPLE_MESSAGES) {
        assert.equal(Boolean(repos.tenants.findByContact(s.from)), s.id !== 'unknown', s.id);
      }
    } finally {
      await app.close();
    }
  });
});
