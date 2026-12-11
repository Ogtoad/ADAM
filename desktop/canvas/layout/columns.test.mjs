// Writing in the column that was clicked (columns.mjs): where the caret goes, where in the order
// a block is made for a click on bare page, and where a caret outside every block is sent so
// that the key that found it there is not lost. These parts need no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caretHome, columnClick, spansPage } from './columns.mjs';

const laid = (id, column, top, extra = {}) => ({ id, column, top, bottom: top + 40, text: true, blank: false, ...extra });

test('a click on bare page makes a block after the text that comes before the click', () => {
  const blocks = [laid('a', 1, 0), laid('b', 1, 50), laid('c', 2, 0)];
  assert.deepEqual(columnClick(blocks, 1, 300), { insert: 2 }, 'below the first column: before the second');
  assert.deepEqual(columnClick(blocks, 2, 300), { insert: 3 }, 'below the second: at the end');
  assert.deepEqual(columnClick([laid('a', 1, 0)], 2, 10), { insert: 1 }, 'a column the text has not reached: after the text');
  assert.deepEqual(columnClick([], 2, 10), { insert: 0 });
});

test('a block that spans the page begins a band: a click above it comes before it', () => {
  // a b | c   then S across the page at 400, then d | e under it
  const blocks = [laid('a', 1, 0), laid('b', 1, 50), laid('c', 2, 0), laid('S', 1, 400, { wide: true }), laid('d', 1, 500), laid('e', 2, 500)];
  assert.deepEqual(columnClick(blocks, 1, 300), { insert: 2 }, 'under b, above S: before c');
  assert.deepEqual(columnClick(blocks, 2, 300), { insert: 3 }, 'under c, above S: before S');
  assert.deepEqual(columnClick(blocks, 1, 700), { insert: 5 }, 'under d: before e');
  assert.deepEqual(columnClick(blocks, 2, 700), { insert: 6 });
});

test('a click at or within a few pixels of a block puts the caret in it', () => {
  const blocks = [laid('a', 1, 0), laid('b', 2, 100), laid('c', 2, 200), laid('d', 3, 0)];
  assert.deepEqual(columnClick(blocks, 2, 243), { caret: 'c', at: 'end' });
  assert.deepEqual(columnClick(blocks, 2, 97), { caret: 'b', at: 'start' });
  assert.deepEqual(columnClick(blocks, 2, 215), { caret: 'c', at: 'point' });
  assert.deepEqual(columnClick(blocks, 1, 90), { insert: 1 }, 'never a block of another column');
});

test('an empty line the click would write after takes the caret instead of another block', () => {
  assert.deepEqual(columnClick([laid('a', 1, 0), laid('e', 1, 50, { blank: true })], 2, 0), { caret: 'e', at: 'end' });
  assert.deepEqual(columnClick([laid('a', 1, 0), laid('img', 1, 50, { text: false })], 1, 300), { insert: 2 }, 'something drawn: a block after it');
});

test('a caret outside every block goes to the text of its column, so the key is written there', () => {
  const blocks = [laid('a', 1, 0), laid('b', 2, 0), laid('c', 2, 50), laid('table', 2, 100, { text: false }), laid('d', 3, 0)];
  assert.equal(caretHome(blocks, 2), 'c', 'the last block of the column that takes a caret');
  assert.equal(caretHome(blocks, 1), 'a', 'not the last block of the page');
  assert.equal(caretHome(blocks, 4), 'd', 'a column without text: the end of the page');
  assert.equal(caretHome(blocks, 0), 'd', 'in no column: the end of the page');
  assert.equal(caretHome([laid('table', 1, 0, { text: false })], 1), null);
});

test('a block spans its page when it is marked 2, and a table never does', () => {
  assert.equal(spansPage({ kind: 'heading1', span: 2 }), true);
  assert.equal(spansPage({ kind: 'image', span: 2 }), true);
  for (const span of [undefined, 1, 3, '2', true]) assert.equal(spansPage({ kind: 'paragraph', span }), false);
  assert.equal(spansPage({ kind: 'table', span: 2 }), true, 'a table too');
  assert.equal(spansPage(undefined), false);
});
