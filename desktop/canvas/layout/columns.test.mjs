// Writing in the column that was clicked (columns.mjs): where the caret goes, where a block is
// made for a column the text has not reached, and where a caret outside every block is sent so
// that the key that found it there is not lost. These parts need no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caretHome, columnClick, spansPage, startColumn } from './columns.mjs';

const laid = (id, column, top, extra = {}) => ({ id, column, top, bottom: top + 40, text: true, blank: false, start: 0, ...extra });

test('a click in a column the text has not reached makes a block that starts in that column', () => {
  const blocks = [laid('a', 1, 0), laid('b', 1, 50)];
  assert.deepEqual(columnClick(blocks, 3, 200), { insert: 2, start: 3, drop: [] });
  // Before the text of the columns after it, so the text keeps its order across the page.
  const spread = [laid('a', 1, 0), laid('c', 4, 0, { start: 4 })];
  assert.deepEqual(columnClick(spread, 2, 10), { insert: 1, start: 2, drop: [] });
  assert.deepEqual(columnClick([], 2, 10), { insert: 0, start: 2, drop: [] });
});

test('a click beside or below the text of a column puts the caret in the nearest block of that column', () => {
  const blocks = [laid('a', 1, 0), laid('b', 2, 100), laid('c', 2, 200), laid('d', 3, 0)];
  assert.deepEqual(columnClick(blocks, 2, 600), { caret: 'c', at: 'end' });
  assert.deepEqual(columnClick(blocks, 2, 20), { caret: 'b', at: 'start' });
  assert.deepEqual(columnClick(blocks, 2, 215), { caret: 'c', at: 'point' });
  assert.deepEqual(columnClick(blocks, 2, 150), { caret: 'b', at: 'end' }, 'between two blocks, the nearer');
  assert.deepEqual(columnClick(blocks, 1, 900), { caret: 'a', at: 'end' }, 'never a block of another column');
});

test('a column holding only something drawn gets a block after it, which follows it there', () => {
  const blocks = [laid('a', 1, 0), laid('image', 2, 0, { text: false }), laid('b', 3, 0, { start: 3 })];
  assert.deepEqual(columnClick(blocks, 2, 300), { insert: 2, start: 0, drop: [] });
});

test('the empty blocks earlier clicks left in other columns go; text is never moved by it', () => {
  // Clicked column 3, wrote nothing, then clicked column 4.
  const once = [laid('a', 1, 0), laid('empty', 3, 0, { start: 3, blank: true })];
  assert.deepEqual(columnClick(once, 4, 0), { insert: 2, start: 4, drop: ['empty'] });
  // Then column 2: the new block goes before the empty one, which is last and goes.
  assert.deepEqual(columnClick(once, 2, 0), { insert: 1, start: 2, drop: ['empty'] });
  // An empty first line with text under it holds that text in its column: it stays.
  const kept = [laid('a', 1, 0), laid('line', 3, 0, { start: 3, blank: true }), laid('b', 3, 50)];
  assert.deepEqual(columnClick(kept, 4, 0), { insert: 3, start: 4, drop: [] });
  // A blank block that asks for no column is the user's own empty line.
  assert.deepEqual(columnClick([laid('a', 1, 0, { blank: true })], 2, 0), { insert: 1, start: 2, drop: [] });
});

test('a caret outside every block goes to the text of its column, so the key is written there', () => {
  const blocks = [laid('a', 1, 0), laid('b', 2, 0), laid('c', 2, 50), laid('table', 2, 100, { text: false }), laid('d', 3, 0)];
  assert.equal(caretHome(blocks, 2), 'c', 'the last block of the column that takes a caret');
  assert.equal(caretHome(blocks, 1), 'a', 'not the last block of the page');
  assert.equal(caretHome(blocks, 4), 'd', 'a column without text: the end of the page');
  assert.equal(caretHome(blocks, 0), 'd', 'in no column: the end of the page');
  assert.equal(caretHome([laid('table', 1, 0, { text: false })], 1), null);
});

test('a block starts in a column only for a whole number from 1 to 8', () => {
  assert.equal(startColumn({ column: 3 }), 3);
  for (const column of [undefined, 0, -1, 9, 2.5, '3x', null]) assert.equal(startColumn({ column }), 0);
  assert.equal(startColumn(undefined), 0);
});

test('a block spans its page when it is marked 2, and a table never does', () => {
  assert.equal(spansPage({ kind: 'heading1', span: 2 }), true);
  assert.equal(spansPage({ kind: 'image', span: 2 }), true);
  for (const span of [undefined, 1, 3, '2', true]) assert.equal(spansPage({ kind: 'paragraph', span }), false);
  assert.equal(spansPage({ kind: 'table', span: 2 }), false);
  assert.equal(spansPage(undefined), false);
});
