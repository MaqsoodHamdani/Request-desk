import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOW, filterLink, narrow, readFilters } from '../web/src/filters.js';

const items = [
  { id: 1, receivedAt: '2026-12-15T09:00:00', status: 'new', level: 'urgent', overdue: true, assignee: null, summary: 'Água no chão' },
  { id: 2, receivedAt: '2026-12-09T09:00:00', status: 'in_progress', level: 'low', overdue: false, assignee: { id: 7 }, summary: 'Broken lift' },
  { id: 3, receivedAt: '2026-12-08T23:00:00', status: 'waiting', level: 'urgent', overdue: true, assignee: { id: 8 }, summary: 'No heating' },
  { id: 4, receivedAt: '2026-11-01T09:00:00', status: 'closed', level: 'urgent', overdue: true, assignee: { id: 7 }, summary: 'Lost key' },
];
const ids = (list) => list.map((r) => r.id);

test('each bubble lists the right requests, and a done one is never late', () => {
  const got = Object.fromEntries(Object.entries(SHOW).map(([k, s]) => [k, ids(items.filter(s.test))]));
  assert.deepEqual(got, { open: [1, 2, 3], new: [1], in_progress: [2], on_hold: [3], late: [1, 3], done: [4] });
});

const NOW = '2026-12-15T12:00:00';
const any = { who: 'any', priority: 'any', date: 'any', from: '', to: '' };
const found = (patch, search = '') => ids(narrow(items, { ...any, ...patch }, search, 7, NOW));

test('assignee, priority and search narrow the list together', () => {
  assert.deepEqual(found({ who: 'me' }), [2, 4]);
  assert.deepEqual(found({ who: 'none', priority: 'urgent' }), [1]);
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
  assert.deepEqual(readFilters(''), { show: 'open', who: 'me', priority: 'any', date: 'any', from: '', to: '' });
  assert.equal(filterLink(), '#/requests');
});

test('filters survive the trip through the address, and nonsense is ignored', () => {
  const f = { show: 'late', who: 'any', priority: 'urgent', date: 'custom', from: '2026-12-01', to: '2026-12-09' };
  assert.deepEqual(readFilters(filterLink(f).split('?')[1]), f);
  assert.equal(filterLink(readFilters('show=constructor&who=x&priority=&date=custom2&from=1')), '#/requests');
});
