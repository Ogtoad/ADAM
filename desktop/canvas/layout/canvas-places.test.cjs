const test = require('node:test');
const assert = require('node:assert/strict');
const { askedPlace, layoutOf, placeOf, putAnywhere, putAt, textFrame, turnTo } = require('./canvas-places.cjs');

const doc = (canvases, blocks, panels = []) => ({ canvases, blocks, panels });

test('a canvas is told by its number and its text block: the node its text is', () => {
  const d = doc({ '': { columns: 3 }, b: { frame: { x: .25, w: .5, at: .1, h: .8 } } }, [{ id: 'a' }, { id: 'b1', canvas: 'b' }]);
  assert.deepEqual(layoutOf(d, ''), { canvas: 1, textBlock: { column: 1, span: 12, at: 0, height: 1, textColumns: 3 } });
  assert.deepEqual(layoutOf(d, 'b'), { canvas: 2, textBlock: { column: 4, span: 6, at: .1, height: .8, textColumns: 2 } });
  // Put somewhere by a tool: only what is asked changes; filling the page is no frame at all.
  assert.deepEqual(textFrame('t', {}, { column: 1, span: 7 }), { x: 0, w: .5833, at: 0, h: 1 });
  assert.deepEqual(textFrame('t', d.canvases.b, { height: .5 }), { x: .25, w: .5, at: .1, h: .5 });
  assert.equal(textFrame('t', d.canvases.b, { column: 1, span: 12, at: 0, height: 1 }), null);
  assert.throws(() => textFrame('t', {}, { column: 14 }), /textBlock\.column is where it starts, 1 to 12/);
});

test('a free node\'s place is read the same for a block and a panel; one in the text has none', () => {
  const d = doc({}, [{ id: 'a', place: { x: .5, w: .25 }, at: .1 }, { id: 'b' }, { id: 'c', place: { x: .2917, w: .3333 }, turn: 90, flip: 'h' }],
    [{ id: 'w', placement: { kind: 'page', blockId: 'a', place: { x: 0, w: .5 }, at: .5 } }, { id: 'p', placement: { kind: 'workspace', column: 2, top: .1 } }, { id: 'f', placement: { kind: 'page', blockId: 'b', flow: 'after' } }]);
  assert.deepEqual(placeOf(d, 'block', d.blocks[0], ''), { column: 7, span: 3, at: .1 });
  assert.equal(placeOf(d, 'block', d.blocks[1], ''), undefined, 'in the text: its place is its place in the order of the text');
  assert.deepEqual(placeOf(d, 'block', d.blocks[2], ''), { column: 4.5, span: 4, rotate: 90, mirror: 'h' }, 'anywhere across; turned and mirrored');
  assert.deepEqual(placeOf(d, 'panel', d.panels[0], ''), { column: 1, span: 6, at: .5 });
  assert.equal(placeOf(d, 'panel', d.panels[1], ''), undefined, 'a pinned panel is the view\'s');
  assert.equal(placeOf(d, 'panel', d.panels[2], ''), undefined, 'a box in the text');
  // What an older canvas placed by cell, or by column, is the place it was.
  const grid = doc({ '': { grid: true, columns: 6 } }, [{ id: 'a', cell: { col: 4, colSpan: 3 }, at: .2 }]);
  assert.deepEqual(placeOf(grid, 'block', grid.blocks[0], ''), { column: 7, span: 6, at: .2 });
  const columns = doc({ '': { separate: true, columns: 4 } }, [{ id: 'a', region: 2 }]);
  assert.deepEqual(placeOf(columns, 'block', columns.blocks[0], ''), { column: 4, span: 3 });
});

test('a thing is put somewhere by column, span and height, and stands free from then on', () => {
  const d = doc({}, [{ id: 'a' }, { id: 'b', place: { x: .0833, w: .3333 }, at: .3 }], [{ id: 'w', placement: { kind: 'workspace', column: 1, top: 0 } }]);
  assert.deepEqual(putAt('t', d, 'block', d.blocks[0], '', { column: 9, span: 4, at: .5 }), { column: 9, span: 4, at: .5 });
  assert.deepEqual(d.blocks[0], { id: 'a', place: { x: .667, w: .333 }, at: .5 });
  // Only the height asked: its columns stay. With no span, one from the text is half the page wide.
  assert.deepEqual(putAt('t', d, 'block', d.blocks[1], '', { at: .6 }), { column: 2, span: 4, at: .6 });
  assert.deepEqual(putAt('t', doc({}, [{ id: 'x' }]), 'block', { id: 'x' }, '', { column: 3 }), { column: 3, span: 6 });
  // A pinned panel put on the page: anchored to its first block.
  assert.deepEqual(putAt('t', d, 'panel', d.panels[0], '', { column: 1, span: 6 }), { column: 1, span: 6 });
  assert.deepEqual(d.panels[0].placement, { kind: 'page', flow: 'after', place: { x: 0, w: .5 }, blockId: 'a' });
  // Turned where it stands; back into the text, it has no place and is upright.
  turnTo('t', d, 'block', d.blocks[1], '', { rotate: 270, mirror: 'v' });
  assert.deepEqual(placeOf(d, 'block', d.blocks[1], ''), { column: 2, span: 4, at: .6, rotate: -90, mirror: 'v' });
  putAnywhere('block', d.blocks[1]);
  assert.deepEqual(d.blocks[1], { id: 'b' });
});

test('a place that cannot be is refused with what can', () => {
  const d = doc({}, [{ id: 'a' }]);
  assert.throws(() => putAt('t', d, 'block', d.blocks[0], '', { at: .2 }), /give the column \(1 to 12\).*in the text/);
  assert.throws(() => putAt('t', d, 'block', d.blocks[0], '', { column: 10, span: 6 }), /room for 3 of the 12/);
  assert.throws(() => turnTo('t', d, 'block', d.blocks[0], '', { rotate: 90 }), /stands free on the page/);
  assert.throws(() => askedPlace('t', { column: 13 }), /from 1 to 12/);
  assert.throws(() => askedPlace('t', { at: 2 }), /from 0 to 1/);
  assert.deepEqual(askedPlace('t', { col: 2, colSpan: 3 }), { column: 2, span: 3, at: undefined });
});
