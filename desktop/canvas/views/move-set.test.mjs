import test from 'node:test';
import assert from 'node:assert/strict';
import { moveSet, relocate, staysPut } from './move-set.mjs';

const text = (id, kind = 'paragraph', extra = {}) => ({ id, kind, runs: [{ text: id }], ...extra });
const empty = id => ({ id, kind: 'paragraph', runs: [] });
// # A / p1 / ## B / p2 / p3 / (empty) / ## C / p4 / # D / p5
const page = () => [text('A', 'heading1'), text('p1'), text('B', 'heading2'), text('p2'), text('p3'), empty('e1'), text('C', 'heading2'), text('p4'), text('D', 'heading1'), text('p5')];
const ids = blocks => blocks.map(block => block.id);

test('a heading takes what stands under it, up to the next heading of its rank or above', () => {
  assert.deepEqual(moveSet(page(), 'B'), ['B', 'p2', 'p3'], 'without the empty line that ends it');
  assert.deepEqual(moveSet(page(), 'C'), ['C', 'p4'], 'a title ends a heading\'s part');
  assert.deepEqual(moveSet(page(), 'A'), ['A', 'p1', 'B', 'p2', 'p3', 'e1', 'C', 'p4'], 'a title takes its headings with it');
  assert.deepEqual(moveSet(page(), 'D'), ['D', 'p5'], 'to the end of the page');
  assert.deepEqual(moveSet(page(), 'p2'), ['p2'], 'a paragraph moves by itself');
  assert.deepEqual(moveSet(page(), 'B', { alone: true }), ['B'], 'alone: the heading only');
  assert.deepEqual(moveSet(page(), 'nowhere'), []);
});

test('a list item takes the items nested under it', () => {
  const list = [text('i1', 'listItem'), text('i2', 'listItem', { level: 1 }), text('i3', 'listItem', { level: 2 }), text('i4', 'listItem', { level: 1 }), text('i5', 'listItem'), text('p')];
  assert.deepEqual(moveSet(list, 'i1'), ['i1', 'i2', 'i3', 'i4']);
  assert.deepEqual(moveSet(list, 'i2'), ['i2', 'i3']);
  assert.deepEqual(moveSet(list, 'i5'), ['i5'], 'a paragraph is not nested in an item');
  assert.deepEqual(moveSet(list, 'i1', { alone: true }), ['i1']);
});

test('one of several selected blocks takes the selection, as it stands; a block outside it does not', () => {
  assert.deepEqual(moveSet(page(), 'p3', { selected: ['p3', 'p2'] }), ['p2', 'p3'], 'in page order');
  assert.deepEqual(moveSet(page(), 'B', { selected: ['B', 'p2'] }), ['B', 'p2'], 'the selection, not the heading\'s whole part');
  assert.deepEqual(moveSet(page(), 'C', { selected: ['p2', 'p3'] }), ['C', 'p4'], 'dragging something else ignores the selection');
  assert.deepEqual(moveSet(page(), 'p2', { selected: ['p2'] }), ['p2']);
});

test('a set is put before a block, at the end, or after the writing; a drop that changes nothing is known', () => {
  let blocks = page();
  assert.equal(relocate(blocks, blocks, ['B', 'p2', 'p3'], 'D'), true);
  assert.deepEqual(ids(blocks), ['A', 'p1', 'e1', 'C', 'p4', 'B', 'p2', 'p3', 'D', 'p5']);
  blocks = page();
  assert.equal(relocate(blocks, blocks, ['C', 'p4'], 'A'), true);
  assert.deepEqual(ids(blocks).slice(0, 3), ['C', 'p4', 'A']);
  blocks = page();
  assert.equal(relocate(blocks, blocks, ['p1'], null), true);
  assert.equal(ids(blocks).at(-1), 'p1');
  // Onto another page: after its writing, before the empty lines that end it.
  blocks = page();
  const other = [text('x'), empty('e9')];
  assert.equal(relocate(blocks, other, ['B', 'p2', 'p3'], 'end'), true);
  assert.deepEqual([ids(other), ids(blocks).includes('B')], [['x', 'B', 'p2', 'p3', 'e9'], false]);
  // Nothing moves onto itself, to a block that is not there, or for a block that is not on the page.
  blocks = page();
  for (const [set, before] of [[['B', 'p2'], 'p2'], [['B'], 'nowhere'], [['nowhere'], 'A'], [[], 'A']]) assert.equal(relocate(blocks, blocks, set, before), false);
  assert.deepEqual(ids(blocks), ids(page()));
  assert.equal(staysPut(page(), ['B', 'p2', 'p3'], 'p2'), true, 'onto one of its own');
  assert.equal(staysPut(page(), ['B', 'p2', 'p3'], 'e1'), true, 'right after itself');
  assert.equal(staysPut(page(), ['D', 'p5'], null), true, 'already at the end');
  assert.equal(staysPut(page(), ['B', 'p2', 'p3'], 'C'), false);
  assert.equal(staysPut(page(), ['p1', 'p3'], 'e1'), false, 'blocks apart are brought together by any drop outside them');
});
