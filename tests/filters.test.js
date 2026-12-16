import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROPERTY_SHOW, SHOW, alertLink, filterLink, filterLog, narrow, narrowAlerts, narrowOutbox, narrowProperties, narrowVendors, outboxLink, propertyLink, readAlertFilters, readFilters, readPropertyFilters, readVendorFilters, vendorLink,
} from '../web/src/filters.js';
import { activityText, logText, mayMove, statusLabel } from '../web/src/format.js';

const items = [
  { id: 1, receivedAt: '2026-12-15T09:00:00', status: 'new', level: 'urgent', overdue: true, needsCheck: 'No keyword matched this message', assignee: null, summary: 'Água no chão' },
  { id: 2, receivedAt: '2026-12-09T09:00:00', status: 'in_progress', level: 'low', overdue: false, assignee: { id: 7, name: 'Ana Costa' }, summary: 'Broken lift' },
  { id: 3, receivedAt: '2026-12-08T23:00:00', status: 'waiting', level: 'urgent', overdue: true, assignee: { id: 8, name: 'Javier Ruiz' }, summary: 'No heating' },
  { id: 4, receivedAt: '2026-11-01T09:00:00', status: 'closed', level: 'urgent', overdue: true, assignee: { id: 7, name: 'Ana Costa' }, summary: 'Lost key' },
];
const ids = (list) => list.map((r) => r.id);

test('each bubble lists the right requests, and a done one is never late', () => {
  const got = Object.fromEntries(Object.entries(SHOW).map(([k, s]) => [k, ids(items.filter(s.test))]));
  assert.deepEqual(got, { open: [1, 2, 3], new: [1], in_progress: [2], on_hold: [3], late: [1, 3], done: [4] });
});

const NOW = '2026-12-15T12:00:00';
const any = { who: 'any', priority: 'any', date: 'any', from: '', to: '' };
const found = (patch, q = '') => ids(narrow(items, { ...any, ...patch, q }, 7, NOW));

test('assignee, priority and search narrow the list together', () => {
  assert.deepEqual(found({ who: 'me' }), [2, 4]);
  const covered = { ...items[2], assignee: { ...items[2].assignee, coveredBy: { id: 7, name: 'Ana Costa' } } };
  assert.deepEqual(ids(narrow([covered], { ...any, who: 'me' }, 7, NOW)), [3], 'whoever covers sees it as theirs');
  assert.deepEqual(found({ who: 'none', priority: 'urgent' }), [1]);
  assert.deepEqual(found({ priority: 'check' }), [1]);
  assert.deepEqual(found({}, 'agua'), [1]);
  assert.deepEqual(found({ who: 'me' }, 'agua'), []);
});

test('dates count whole days, and both ends are included', () => {
  assert.deepEqual(found({ date: 'today' }), [1]);
  assert.deepEqual(found({ date: 'week' }), [1, 2]);
  assert.deepEqual(found({ date: 'month' }), [1, 2, 3]);
  assert.deepEqual(found({ date: 'custom', from: '2026-12-08', to: '2026-12-09' }), [2, 3]);
  assert.deepEqual(found({ date: 'custom', to: '2026-12-08' }), [3, 4]);
  assert.deepEqual(found({ date: 'custom' }), [1, 2, 3, 4]);
});

test('the list starts with my open requests', () => {
  assert.deepEqual(readFilters(''), { show: 'open', who: 'me', priority: 'any', date: 'any', from: '', to: '', q: '' });
  assert.equal(filterLink(), '#/requests');
});

test('filters survive the trip through the address, and nonsense is ignored', () => {
  const f = { show: 'late', who: 'any', priority: 'urgent', date: 'custom', from: '2026-12-01', to: '2026-12-09', q: '+351 água & ' };
  assert.deepEqual(readFilters(filterLink(f).split('?')[1]), f);
  assert.equal(filterLink(readFilters('show=constructor&who=x&priority=&date=custom2&from=1')), '#/requests');
});

test('who can be a staff member', () => {
  assert.equal(readFilters('who=2').who, '2');
  assert.equal(readFilters('who=2x').who, 'me');
  assert.equal(filterLink({ who: 2 }), '#/requests?who=2');
  assert.deepEqual(found({ who: '8' }), [3]);
});

const ana = { id: 1, name: 'Ana Costa' }, javier = { id: 2, name: 'Javier Ruiz' };
const place = (ref, rest) => ({ ref, address: 'Rua Nova 1', city: 'Lisboa', main: ana, backup: javier, tenants: [], vendors: [], missing: [], knownBy: null, nothingRecorded: false, ...rest });
const places = [
  place('A', { vendors: [{ name: 'Canalizações Tejo' }] }),
  place('B', { backup: null, knownBy: ana, tenants: [{ fullName: 'Inês Moreira' }] }),
  place('C', { main: javier, backup: null, missing: ['Heating'], nothingRecorded: true }),
];
const refs = (list) => list.map((p) => p.ref);

test('each property bubble lists the right places', () => {
  const got = Object.fromEntries(Object.entries(PROPERTY_SHOW).map(([k, s]) => [k, refs(places.filter(s.test))]));
  assert.deepEqual(got, { all: ['A', 'B', 'C'], no_backup: ['B', 'C'], missing: ['C'], one_person: ['B'], nothing: ['C'] });
});

test('a person means main or backup; search ignores accents and covers vendors and tenants', () => {
  assert.deepEqual(refs(narrowProperties(places, { person: '1' })), ['A', 'B']);
  assert.deepEqual(refs(narrowProperties(places, { person: '2' })), ['A', 'C']);
  assert.deepEqual(refs(narrowProperties(places, { q: 'canalizacoes' })), ['A']);
  assert.deepEqual(refs(narrowProperties(places, { q: ' ines ' })), ['B']);
});

test('property filters survive the address, and nonsense shows everything', () => {
  const f = { show: 'no_backup', person: '2', q: 'rua 1' };
  assert.deepEqual(readPropertyFilters(propertyLink(f).split('?')[1]), f);
  assert.deepEqual(readPropertyFilters('show=constructor&person=x'), { show: 'all', person: 'any', q: '' });
  assert.equal(propertyLink(), '#/properties');
});

test('vendors are found by trade, name or city', () => {
  const list = [{ name: 'Fixa Lda', trade: 'heating', tradeLabel: 'Heating or hot water', cities: 'Lisboa', phone: '+351211000111' }, { name: 'Cerrajería Sol', trade: 'locks', tradeLabel: 'Locks and doors', cities: 'Madrid' }];
  const names = (trade, q) => narrowVendors(list, { trade, q }).map((v) => v.name);
  assert.deepEqual([names('any', ''), names('locks', ''), names('any', 'cerrajeria'), names('any', 'lisboa'), names('locks', 'lisboa')],
    [['Fixa Lda', 'Cerrajería Sol'], ['Cerrajería Sol'], ['Cerrajería Sol'], ['Fixa Lda'], []]);
  assert.deepEqual(names('any', '211 000 111'), ['Fixa Lda']);
  assert.deepEqual(readVendorFilters(vendorLink({ trade: 'locks', q: 'sol' }).split('?')[1]), { trade: 'locks', q: 'sol' });
  assert.equal(vendorLink(), '#/vendors');
});

test('the log can be narrowed to one person and one kind', () => {
  const log = [{ key: 1, kind: 'note', actor: ana }, { key: 2, kind: 'request', actor: javier }, { key: 3, kind: 'request', actor: null }, { key: 4, kind: 'change', actor: ana }];
  const keys = (f) => filterLog(log, f).map((e) => e.key);
  assert.deepEqual([keys({ person: 'any', kind: 'any' }), keys({ person: '1', kind: 'any' }), keys({ person: 'any', kind: 'request' }), keys({ person: '1', kind: 'change' })],
    [[1, 2, 3, 4], [1, 4], [2, 3], [4]]);
});

test('log sentences leave out the name, which has its own place', () => {
  const said = (e) => logText({ actor: ana, fromValue: null, toValue: null, reason: null, ...e });
  const people = { kind: 'change', type: 'people_changed' }, fact = { kind: 'change', type: 'fact_changed', reason: 'Access' };
  assert.equal(said({ ...people, reason: 'Main person', fromValue: 'Ana Costa', toValue: 'Javier Ruiz' }), 'Main person changed from Ana Costa to Javier Ruiz');
  assert.equal(said({ ...people, reason: 'Backup', toValue: 'Javier Ruiz' }), 'Backup set to Javier Ruiz');
  assert.equal(said({ ...people, reason: 'Backup', fromValue: 'Javier Ruiz' }), 'Backup removed: Javier Ruiz');
  assert.equal(said({ ...fact, toValue: 'Code 1' }), 'Access recorded: Code 1');
  assert.equal(said({ ...fact, fromValue: 'Code 1', toValue: 'Code 2' }), 'Access changed to: Code 2. Before: Code 1');
  assert.equal(said({ ...fact, fromValue: 'Code 1' }), 'Access cleared. Before: Code 1');
  assert.equal(said({ kind: 'change', type: 'vendor_attached', toValue: 'Fixa Lda' }), 'Vendor attached: Fixa Lda');
  assert.equal(said({ kind: 'change', type: 'vendor_detached', fromValue: 'Fixa Lda' }), 'Vendor detached: Fixa Lda');
  assert.equal(said({ kind: 'note', type: 'note_added', note: { body: 'Stiff valve', about: null } }), 'Note: Stiff valve');
  assert.equal(said({ kind: 'note', type: 'note_removed', note: { body: 'Has a dog', about: 'Marta Silva' } }), 'Note removed (Marta Silva): Has a dog');
  assert.equal(said({ kind: 'request', type: 'closed', reason: 'Bled the radiators' }), 'Done. Bled the radiators');
  assert.equal(said({ kind: 'request', type: 'closed', reason: 'Bled the radiators.', vendor: 'Fixa Lda' }), 'Done. Bled the radiators. (Fixa Lda)');
  assert.equal(said({ kind: 'request', type: 'classified', toValue: 'heating' }), 'Category changed');
});

test('screens say vendor, not contractor', () => {
  assert.equal(activityText({ type: 'contractor_set', toValue: 'Fixa Lda', actor: ana }), 'Vendor set to Fixa Lda by Ana Costa');
  assert.equal(statusLabel({ status: 'waiting', holdReason: 'contractor' }), 'On hold: vendor');
});

test('who may move someone: the person, a lead, or anyone when the place is empty', () => {
  assert.deepEqual([mayMove(ana, null), mayMove(ana, ana), mayMove(ana, javier), mayMove({ id: 3, role: 'lead' }, javier)], [true, true, false, true]);
});

test('alerts are found by what is known about their request', () => {
  const request = { id: 73, summary: 'No heating', property: { ref: 'LIS-014', address: 'Rua da Prata 88', city: 'Lisboa' }, tenant: { fullName: 'Marta Silva' }, assignee: ana, more: [{ label: 'Phone', text: '+351912345678' }] };
  const alerts = [
    { id: 1, label: 'Not started', request: { id: 73, summary: 'No heating', property: request.property, assignee: ana } },
    { id: 2, label: 'On hold too long', request: { id: 80, summary: 'Slow drain', property: null, assignee: null } },
  ];
  const at = (q, requests = [request]) => ids(narrowAlerts(alerts, requests, q));
  assert.deepEqual([at(''), at('912 345 678'), at('marta'), at('prata'), at('ana costa'), at('#80'), at('on hold'), at('zzz')], [[1, 2], [1], [1], [1], [1], [2], [2], []]);
  assert.deepEqual(at('drain', undefined), [2]);
  assert.deepEqual(ids(narrowAlerts(alerts, null, 'heating')), [1]); // requests still loading
});

test('outbox messages are found by recipient, text and request number', () => {
  const messages = [
    { id: 1, requestId: 73, kind: 'reply', channel: 'whatsapp', recipient: '+351912345678', subject: null, body: 'Olá Marta, o problema foi resolvido' },
    { id: 2, requestId: 80, kind: 'alert', channel: 'email', recipient: 'lead@example.com', subject: 'Late: request #80 has not been started', body: 'Property: LIS-030' },
  ];
  const at = (q) => ids(narrowOutbox(messages, q));
  assert.deepEqual([at(''), at('912345678'), at('ola marta'), at('#80'), at('late'), at('reply whatsapp'), at('lis030')], [[1, 2], [1], [1], [2], [2], [1], [2]]);
});

test('alert and outbox searches survive the address', () => {
  const read = (link) => readAlertFilters(link.split('?')[1]);
  assert.deepEqual(read(alertLink({ type: 'on_hold', q: 'marta' })), { type: 'on_hold', q: 'marta' });
  assert.deepEqual(readAlertFilters('type=constructor'), { type: 'all', q: '' });
  assert.deepEqual([alertLink(), outboxLink(), outboxLink({ q: '+351 9' })], ['#/alerts', '#/outbox', '#/outbox?q=%2B351+9']);
});

test('decision filters live in the address, and search looks at the whole decision', async () => {
  const { decisionLink, narrowDecisions, readDecisionFilters } = await import('../web/src/filters.js');
  assert.deepEqual(readDecisionFilters('show=nonsense'), { show: 'me', q: '' });
  assert.equal(decisionLink(readDecisionFilters('show=decided&q=boiler')), '#/decisions?show=decided&q=boiler');
  assert.equal(decisionLink(), '#/decisions');
  const person = (name) => ({ id: 1, name });
  const d = {
    question: 'Replace the pump?', typeLabel: 'Spending', reason: 'Third repair', askedBy: person('Ana Costa'), answeredBy: person('Carmen López'),
    request: { id: 77, summary: 'Cold radiators', categoryLabel: 'Heating', vendor: person('Fixa Lda'), tenant: 'Lukas Weber', property: { ref: 'OPO-022', address: 'Rua do Almada 5', city: 'Porto' } },
  };
  const hits = (q) => narrowDecisions([d], q).length;
  assert.deepEqual(['', 'pump', 'third', 'carmen lopez', 'opo022', 'fixa', 'weber', 'almada', '#77', 'locks'].map(hits), [1, 1, 1, 1, 1, 1, 1, 1, 1, 0]);
});

test('asking, answering and withdrawing read as sentences in the log', async () => {
  const { activityText, logText } = await import('../web/src/format.js');
  const actor = { id: 3, name: 'Carmen López' };
  assert.equal(activityText({ type: 'decision_asked', toValue: 'Spending, €600', reason: 'Replace it?', actor }), 'Decision asked by Carmen López: Spending, €600. Replace it?');
  assert.equal(activityText({ type: 'decision_answered', fromValue: 'Spending, €600', toValue: 'declined', reason: 'Too much', actor }), 'Declined by Carmen López: Spending, €600. Too much');
  assert.equal(logText({ type: 'decision_answered', fromValue: 'Spending, €90', toValue: 'approved', reason: 'Rule: small', actor: null }), 'Approved: Spending, €90. Rule: small');
  const owner = { type: 'decision_answered', fromValue: 'Spending, €250', toValue: 'owner_approved', reason: 'By phone', actor };
  assert.equal(activityText(owner), 'Owner agreed, recorded by Carmen López: Spending, €250. By phone');
  assert.equal(logText({ ...owner, toValue: 'owner_declined' }), 'Owner said no: Spending, €250. By phone');
  assert.equal(logText({ type: 'decision_withdrawn', toValue: 'Exception', actor }), 'Decision withdrawn: Exception');
});
