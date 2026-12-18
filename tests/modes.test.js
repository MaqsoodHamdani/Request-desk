import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { dueAt, finishDueAt, limits, modeAt } from '../server/domain/targets.js';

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
