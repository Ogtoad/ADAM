import test from 'node:test';
import assert from 'node:assert/strict';
import { narrowed, rank } from './goto.mjs';

test('what is typed narrows the places: every word, in any order, the best first', () => {
  const entries = [
    { kind: 'chapter', label: 'Field notes' },
    { kind: 'page', number: 2, label: 'A walk by the river' },
    { kind: 'page', number: 12, label: 'Notes on the field' },
    { kind: 'heading', label: 'Rivers and fields', detail: 'Field notes · page 3' },
  ];
  assert.deepEqual(narrowed(entries, '').map(entry => entry.label), entries.map(entry => entry.label), 'nothing typed: all, in order');
  assert.deepEqual(narrowed(entries, 'field').map(entry => entry.label), ['Field notes', 'Notes on the field', 'Rivers and fields'], 'at the start first, then at a word, and the detail counts');
  assert.deepEqual(narrowed(entries, 'river walk').map(entry => entry.label), ['A walk by the river']);
  assert.equal(narrowed(entries, '12')[0].label, 'Notes on the field', 'a number is that page');
  assert.deepEqual(narrowed(entries, 'zebra'), []);
  assert.equal(rank('Field notes', ['eld']), 2);
  assert.equal(rank('Field notes', ['x']), null);
});
