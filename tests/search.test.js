import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foundIn, matches, pieces, readQuery, snippet } from '../web/src/search.js';

const row = {
  id: 41,
  seen: ['No heating since last night', 'LIS-014', 'Rua da Prata 88, 3º Esq', 'Marta Silva'],
  more: [{ label: 'Phone', text: '+351912345678' }, { label: 'Vendor', text: 'Canalizações Tejo' }, { label: 'Message', text: 'O esquentador não acende' }],
};
const hit = (q) => matches(row, readQuery(q));
const marked = (text, q) => pieces(text, readQuery(q)).map(([s, on]) => (on ? `[${s}]` : s)).join('');

test('words match in any order, across fields, without accents', () => {
  assert.deepEqual(['', '  ', 'prata heating', 'SILVA marta', 'canalizacoes', 'nao acende marta', 'prata 88'].map(hit), Array(7).fill(true));
  assert.equal(hit('prata madrid'), false); // every word has to be there
});

test('a word matches from its start, so "ana" is a person and not Canalizações', () => {
  assert.equal(hit('ana'), false);
  assert.equal(hit('canal'), true);
});

test('a reference can be typed the way people say it', () => {
  assert.deepEqual(['LIS-014', 'lis014', 'lis 014', '014'].map(hit), [true, true, true, true]);
});

test('a phone number is found however it is written', () => {
  for (const q of ['912345678', '912 345 678', '+351 912 345 678', '00351912345678', '(912) 345-678', '5678', 'marta 912345678']) assert.equal(hit(q), true, q);
  assert.equal(hit('912 345 679'), false);
  assert.equal(hit('345'), false); // too short to mean a phone number
});

test('a phone number inside a note is found and marked too', () => {
  const note = { id: 1, seen: [], more: [{ label: 'Note', text: 'Her son (+34 611 900 112) can let vendors in.' }] };
  assert.equal(matches(note, readQuery('611900112')), true);
  assert.equal(foundIn(note, readQuery('611900112')).label, 'Note');
  assert.equal(marked(note.more[0].text, '611900112'), 'Her son ([+34 611 900 112]) can let vendors in.');
});

test('#41 is that request only; 41 alone finds it too, but 4 does not', () => {
  assert.deepEqual([hit('#41'), hit('# 41'), hit('41'), hit('41 marta'), hit('#4'), hit('4'), hit('#410')], [true, true, true, true, false, false, false]);
  assert.equal(matches({ id: 5, seen: ['Rua Nova 41'], more: [] }, readQuery('#41')), false);
});

test('only punctuation finds everything instead of nothing', () => {
  assert.deepEqual([hit('#'), hit(' - ')], [true, true]);
});

test('a match the table does not show is named', () => {
  const where = (q) => foundIn(row, readQuery(q))?.label;
  assert.deepEqual([where('tejo'), where('marta tejo'), where('912 345 678'), where('esquentador')], ['Vendor', 'Vendor', 'Phone', 'Message']);
  assert.deepEqual([where('marta'), where('#41'), where('41'), where('')], [undefined, undefined, undefined, undefined]);
});

test('matches are marked in the original text, accents included', () => {
  assert.equal(marked('Canalizações Tejo', 'canalizacoes'), '[Canalizações] Tejo');
  assert.equal(marked('LIS-014', 'lis014'), '[LIS]-[014]');
  assert.equal(marked('Ana liked the banana 🍌 Ana', 'ana'), '[Ana] liked the banana 🍌 [Ana]');
  assert.equal(marked('+351 912 345 678', '912345678'), '[+351 912 345 678]');
  assert.equal(marked('Marta', ''), 'Marta');
});

test('a long text is cut to the part that matched', () => {
  const long = `${'The flat is on the third floor and faces the street. '.repeat(3)}Reset button bottom left.`;
  assert.match(snippet(long, readQuery('reset')), /^….{0,30}Reset button bottom left\.$/);
  assert.equal(snippet('Reset button', readQuery('reset')), 'Reset button');
});
