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

// A block may start a column (`column`). a b | P(2) q | R(3) s
const pinned = () => [text('a'), text('b'), text('P', 'paragraph', { column: 2 }), text('q'), text('R', 'paragraph', { column: 3 }), text('s')];
const marks = blocks => blocks.map(block => block.id + (block.column ? ':' + block.column : '')).join(' ');

test('a drop at the top of a column that a block starts takes the column over', () => {
  const blocks = pinned();
  assert.equal(staysPut(blocks, ['b'], 'P', 2), false, 'from the end of the column before, the order is the same but the column is not');
  assert.equal(relocate(blocks, blocks, ['b'], 'P', { column: 2 }), true);
  assert.equal(marks(blocks), 'a b:2 P q R:3 s');
  const other = pinned();
  assert.equal(relocate(other, other, ['s'], 'P', { column: 2 }), true);
  assert.equal(marks(other), 'a b s:2 P q R:3');
});

test('a drop at the end of the column before stays in that column', () => {
  const blocks = pinned();
  assert.equal(relocate(blocks, blocks, ['s'], 'P'), true);
  assert.equal(marks(blocks), 'a b s P:2 q R:3');
});

test('a block that started a column leaves the column to the block after it', () => {
  const blocks = pinned();
  assert.equal(relocate(blocks, blocks, ['P'], 'a'), true);
  assert.equal(marks(blocks), 'P a b q:2 R:3 s', 'it does not jump back, and the rest of its column stays');
  const down = pinned();
  assert.equal(relocate(down, down, ['P'], 'R'), true, 'further down its own column');
  assert.equal(marks(down), 'a b q:2 P R:3 s');
  const last = pinned();
  assert.equal(relocate(last, last, ['P', 'q'], null), true, 'the whole column taken away: the next column keeps its own start');
  assert.equal(marks(last), 'a b R:3 s P q');
  const across = pinned();
  assert.equal(relocate(across, across, ['q', 'R'], 'a'), true, 'a set that held a start: what followed it keeps its column');
  assert.equal(marks(across), 'q R a b P:2 s:3');
  const from = pinned(), other = [text('x')];
  assert.equal(relocate(from, other, ['P'], 'end'), true, 'to another page');
  assert.equal(marks(from) + ' / ' + marks(other), 'a b q:2 R:3 s / x P');
});

test('dragged to the end of the column before, a block that started a column joins that column', () => {
  const blocks = pinned();
  assert.equal(staysPut(blocks, ['P'], 'P', 0), false);
  assert.equal(relocate(blocks, blocks, ['P'], 'P'), true);
  assert.equal(marks(blocks), 'a b P q:2 R:3 s');
});

test('a drop into a column the text has not reached starts that column', () => {
  const blocks = [text('a'), text('b'), text('R', 'paragraph', { column: 4 })];
  assert.equal(relocate(blocks, blocks, ['a'], 'R', { column: 2 }), true);
  assert.equal(marks(blocks), 'b a:2 R:4');
  const end = [text('a'), text('b')];
  assert.equal(staysPut(end, ['b'], null, 2), false);
  assert.equal(relocate(end, end, ['b'], null, { column: 2 }), true);
  assert.equal(marks(end), 'a b:2');
});

test('a block dropped where it is, starting what it starts, changes nothing', () => {
  const blocks = pinned();
  assert.equal(staysPut(blocks, ['P'], 'q', 2), true, 'onto its own lower half');
  assert.equal(staysPut(blocks, ['P'], 'P', 2), true);
  assert.equal(staysPut(blocks, ['q'], 'R', 0), true, 'a block the text flowed to');
  assert.equal(relocate(blocks, blocks, ['P'], 'q', { column: 2 }), false);
  assert.equal(marks(blocks), marks(pinned()));
  assert.equal(relocate(blocks, blocks, ['a'], 'b'), false, 'a drop at the top of a column the text flowed into makes no mark');
});
