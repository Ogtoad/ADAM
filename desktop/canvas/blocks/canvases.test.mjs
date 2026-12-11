import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_FRAME, canvasIds, canvasRuns, cellRefusal, changedLayout, frameOf, frameRefusal, keptLayouts, layoutRefusal, putInCanvas, settleCanvases, tidyFrame, trackShares } from './canvases.mjs';
import { createRequire } from 'node:module';
const { windowPages } = createRequire(import.meta.url)('../layout/window-pages.cjs');

const b = (id, canvas) => ({ id, kind: 'paragraph', runs: [], ...(canvas ? { canvas } : {}) });

test('a block with no canvas is in the canvas of the block before it; the first canvas has none', () => {
  assert.deepEqual(canvasIds([b('a'), b('b'), b('c', 'x'), b('d'), b('e', 'y')]), ['', '', 'x', 'x', 'y']);
  assert.deepEqual(canvasRuns([b('a'), b('b'), b('c', 'x'), b('d')]), [{ id: '', from: 0, to: 2 }, { id: 'x', from: 2, to: 4 }]);
  assert.deepEqual(canvasRuns([]), []);
});

test('a canvas is never in two places: an id met again after another canvas is the canvas it stands in', () => {
  assert.deepEqual(canvasIds([b('a', 'x'), b('b', 'y'), b('c', 'x')]), ['x', 'y', 'y']);
  assert.deepEqual(canvasIds([b('a'), b('b', 'x'), b('c', '')]), ['', 'x', 'x'], 'an empty id is no canvas');
});

test('settling writes each block\'s canvas out, so a canvas keeps its blocks when its first one moves', () => {
  const list = [b('a', 'stray'), b('b'), b('c', 'x'), b('d')];
  list[0].canvas = undefined; delete list[0].canvas;
  assert.equal(settleCanvases(list), true);
  assert.deepEqual(list.map((block) => block.canvas), [undefined, undefined, 'x', 'x']);
  assert.equal(settleCanvases(list), false, 'nothing more to write');
  list.splice(2, 1);   // the canvas's first block goes
  assert.deepEqual(canvasIds(list), ['', '', 'x']);
  assert.deepEqual(putInCanvas(b('n', 'x'), ''), b('n'), 'put in the first canvas: no id');
});

test('a canvas begins a page of its own, whatever the window has reported', () => {
  const doc = { blocks: [b('a'), b('b'), b('c', 'x'), b('d')], blockId: 'c' };
  assert.deepEqual(windowPages(doc, []).map((page) => [page.blockId, page.current]), [['a', false], ['c', true]]);
  assert.deepEqual(windowPages(doc, [{ first: 'a' }, { first: 'b' }]).map((page) => page.blockId), ['a', 'b', 'c']);
});

test('a canvas layout takes the text\'s columns 1 to 24 and spacing in range; a canvas gone takes its layout', () => {
  assert.equal(layoutRefusal({ columns: 3, columnGap: 1.5, columnPadding: 12, pageMargin: 0 }), '');
  assert.match(layoutRefusal({ columns: 25 }), /columns must be a whole number from 1 to 24/);
  assert.match(layoutRefusal({ columns: 2.5 }), /whole number/);
  assert.match(layoutRefusal({ width: 3 }), /unknown canvas layout setting width/);
  const blocks = [b('a'), b('c', 'x')];
  assert.deepEqual(keptLayouts(blocks, { '': { columns: 3 }, x: { columnGap: 2 }, gone: { columns: 1 }, y: {} }), { '': { columns: 3 }, x: { columnGap: 2 } });
});

test('the text block is a node on the page: where it stands and how large it is, or the whole page', () => {
  assert.deepEqual(frameOf({}), FULL_FRAME);
  assert.deepEqual(frameOf({ frame: { x: .1, w: .5, at: 0, h: 1 } }), { x: .1, w: .5, at: 0, h: 1 });
  assert.equal(layoutRefusal({ columns: 2, frame: { x: .25, w: .5, at: .1, h: .8 } }), '');
  assert.match(frameRefusal({ x: 0, w: .05, at: 0, h: 1 }), /at least 0\.15/);
  assert.match(frameRefusal({ x: .6, w: .6, at: 0, h: 1 }), /on the page/);
  assert.match(frameRefusal({ x: 0, w: 1, at: 0 }), /frame\.h is a share/);
  assert.match(frameRefusal({ x: 0, w: 1, at: 0, h: 1, turn: 90 }), /unknown frame field turn/);
  // Brought onto the page, never smaller than its least; one that fills the page is not kept.
  assert.deepEqual(tidyFrame({ x: .5, w: .6, at: -.2, h: .5 }), { x: .4, w: .6, at: 0, h: .5 });
  assert.deepEqual(tidyFrame({ x: .2, w: .01, at: .2, h: .3 }), { x: .2, w: .15, at: .2, h: .3 });
  assert.equal(tidyFrame({ x: 0, w: 1, at: 0, h: 1 }), null);
  assert.deepEqual(frameOf({ frame: { x: 0, w: 2, at: 0, h: 1 } }), FULL_FRAME, 'one that cannot be is the whole page');
});

test('a change to a canvas\'s layout keeps what it does not name, and nothing of an older canvas\'s kind', () => {
  assert.deepEqual(changedLayout({ columns: 3, columnGap: 2 }, { columnGap: 1 }), { columns: 3, columnGap: 1 });
  assert.deepEqual(changedLayout({ columns: 3, frame: { x: 0, w: .5, at: 0, h: 1 } }, { frame: null }), { columns: 3 });
  assert.deepEqual(changedLayout({ grid: true, columns: 12, tracks: Array(12).fill(1), columnGap: 2 }, { columns: 2 }), { columns: 2, columnGap: 2 }, 'an older grid is no grid any more');
  assert.deepEqual(changedLayout({ free: true, separate: true }, {}), {});
  assert.deepEqual(changedLayout({ columns: 3, columnGap: 2 }, { columnGap: 1 }, true), { columnGap: 1 }, 'reset: only what is given');
});

test('what an older canvas said of its kind is still accepted where a book has it, and read for where things were', () => {
  assert.equal(layoutRefusal({ grid: true, columns: 12, tracks: Array(12).fill(1) }), '');
  assert.equal(layoutRefusal({ separate: true, free: true }), '');
  assert.equal(cellRefusal({ col: 2, colSpan: 2 }), '');
  assert.equal(cellRefusal({ col: 2, row: 3 }), '', 'a still older grid\'s row is kept');
  assert.match(cellRefusal({ col: 0 }), /col must be/);
  assert.deepEqual(trackShares({ separate: true, tracks: [2, 1, 1] }, 3), [.5, .25, .25]);
  assert.deepEqual(trackShares({ separate: true, tracks: [2, 1] }, 3), [1 / 3, 1 / 3, 1 / 3], 'another count: equal');
});
