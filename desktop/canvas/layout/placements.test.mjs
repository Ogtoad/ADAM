import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMoves, arrange, authored, place, translate, turnCss, turnOf, turned, unmoved, wholeTurn, withTracks } from './placements.mjs';

test('a position is read from where each kind keeps it, in thousandths of the page\'s width', () => {
  assert.deepEqual(authored('free', 'block', { place: { x: .25, w: .5 }, at: .2 }), { track: 251, span: 500, at: .2 });
  assert.deepEqual(authored('free', 'panel', { placement: { place: { x: 0, w: .333 } } }), { track: 1, span: 333, at: null });
  assert.deepEqual(authored('free', 'block', {}), { track: null, span: null, at: null });
  // What an older canvas placed by cell (a grid of N) or by column (separate columns) is the place it was.
  assert.deepEqual(authored('free', 'block', { cell: { col: 7, colSpan: 3 }, at: .1 }, { grid: true, columns: 12 }), { track: 501, span: 250, at: .1 });
  assert.deepEqual(authored('free', 'block', { region: 2, span: 2 }, { separate: true, columns: 4, tracks: [1, 2, 1.5, 1] }), { track: 183, span: 636, at: null });
  assert.deepEqual(authored('free', 'block', { region: 2 }, {}), { track: null, span: null, at: null }, 'a column of a canvas that has none: nowhere');
});

test('a selection moves as one: the others keep their places beside the one grabbed', () => {
  const items = [{ id: 'text', track: 2, span: 1, at: .1 }, { id: 'picture', track: 3, span: 2, at: .3 }, { id: 'widget', track: 2, span: 1, at: .5 }];
  const moved = translate(items, 'picture', { track: 2, at: .4 }, 4);
  assert.deepEqual(moved.map(item => [item.id, item.track, item.span, item.at]), [['text', 1, 1, .2], ['picture', 2, 2, .4], ['widget', 1, 1, .6]]);
  assert.equal(unmoved(items, moved), false);
  assert.equal(unmoved(items, translate(items, 'picture', { track: 3, at: .3 }, 4)), true);
});

test('a move is clamped as a group: nothing leaves the canvas, nothing changes its width', () => {
  const items = [{ id: 'a', track: 2, span: 1, at: .1 }, { id: 'b', track: 3, span: 2, at: .8 }];
  // Far to the left and up: the leftmost stops at the first track, the topmost at the top.
  assert.deepEqual(translate(items, 'b', { track: -5, at: -1 }, 4).map(item => [item.track, item.at]), [[1, 0], [2, .7]]);
  // Far to the right and down: the widest stops at the last track, the lowest at the foot.
  assert.deepEqual(translate(items, 'a', { track: 9, at: 2 }, 4).map(item => [item.track, item.at]), [[2, .3], [3, 1]]);
  // One track wide stays one track wide.
  assert.deepEqual(translate([{ id: 'p', track: 1, span: 1, at: 0 }], 'p', { track: 5, at: .5 }, 6), [{ id: 'p', track: 5, span: 1, at: .5 }]);
});

test('a position is stored as a share of the page\'s width, with a block or in a panel\'s placement', () => {
  assert.deepEqual(place('free', 'block', { id: 'a', cell: { col: 1, colSpan: 3 }, region: 2, span: 2 }, { track: 251, span: 500, at: .25 }), { id: 'a', place: { x: .25, w: .5 }, at: .25 });
  assert.deepEqual(place('free', 'block', { id: 'a', at: .4 }, { track: 1, span: 1000 }), { id: 'a', place: { x: 0, w: 1 } }, 'with no height: under what comes before it');
  assert.deepEqual(place('free', 'panel', { id: 'w', placement: { kind: 'page', blockId: 'a', flow: 'after', rank: 1, scale: 1.2, cell: { col: 1 } } }, { track: 101, span: 300, at: .1 }).placement,
    { kind: 'page', blockId: 'a', flow: 'after', rank: 1, scale: 1.2, place: { x: .1, w: .3 }, at: .1 });
  // A pinned panel put on the canvas: anchored to a block of it, its old place gone.
  assert.deepEqual(place('free', 'panel', { id: 'w', placement: { kind: 'workspace', column: 2, top: .3 } }, { track: 501, span: 250, at: .6 }, { blockId: 'b', flow: 'after', rank: 0 }).placement,
    { kind: 'page', place: { x: .5, w: .25 }, blockId: 'b', flow: 'after', rank: 0, at: .6 });
  // A width dragged: a copy with other tracks, its height kept.
  const block = { id: 'a', place: { x: 0, w: .5 }, at: .3 };
  assert.deepEqual(withTracks('block', block, 101, 400), { id: 'a', place: { x: .1, w: .4 }, at: .3 });
  assert.deepEqual(block.place, { x: 0, w: .5 }, 'the one given is as it was');
});

test('a move is applied to blocks and panels at once', () => {
  const state = { blocks: [{ id: 'a', place: { x: .5, w: .25 } }, { id: 'b', place: { x: .75, w: .25 }, at: .2 }], panels: [{ id: 'w', placement: { kind: 'page', flow: 'after', blockId: 'a', place: { x: .5, w: .25 }, at: .5 } }] };
  const moves = [{ id: 'a', kind: 'block', track: 251, span: 250, at: 0 }, { id: 'w', kind: 'panel', track: 251, span: 250, at: .5 }];
  assert.equal(applyMoves(state, 'free', moves), true);
  assert.deepEqual(state.blocks, [{ id: 'a', place: { x: .25, w: .25 }, at: 0 }, { id: 'b', place: { x: .75, w: .25 }, at: .2 }]);
  assert.deepEqual(state.panels[0].placement, { kind: 'page', flow: 'after', blockId: 'a', place: { x: .25, w: .25 }, at: .5 }, 'a panel on a canvas is one of its things: after its block');
  assert.equal(applyMoves(state, 'free', moves), false, 'again: nothing changes');
});

test('everything on a positioned canvas is arranged by one rule: where it was put, else under what comes before, and nothing overlaps', () => {
  const tall = px => () => px;
  const at = (map, key) => [map.get(key).track, map.get(key).top];
  // Separate columns: each node in its column. One put at 100 keeps it; those with no height of
  // their own stand from the top, in the order of the text, around it.
  const columns = arrange([
    { key: 'a', track: 1, span: 1, asked: null, height: tall(60) },
    { key: 'b', track: 1, span: 1, asked: 100, height: tall(50) },
    { key: 'c', track: 1, span: 1, asked: null, height: tall(60) },
    { key: 'd', track: 2, span: 1, asked: null, height: tall(30) },
  ], { columns: 3 });
  assert.deepEqual([at(columns, 'a'), at(columns, 'b'), at(columns, 'c'), at(columns, 'd')], [[1, 0], [1, 100], [1, 150], [2, 0]], 'c does not fit between a and b: under b');
  // Two put at the same height: the first in the text has it, the other goes under it.
  const same = arrange([{ key: 'x', track: 2, span: 2, asked: 40, height: tall(100) }, { key: 'y', track: 3, span: 1, asked: 40, height: tall(20) }], { columns: 3 });
  assert.deepEqual([at(same, 'x'), at(same, 'y')], [[2, 40], [3, 140]]);
  // A grid: nodes with no column go down the first columns of their width, then the next.
  const grid = arrange([
    { key: 'one', track: null, span: 6, asked: null, height: tall(400) },
    { key: 'two', track: null, span: 6, asked: null, height: tall(400) },
    { key: 'three', track: null, span: 6, asked: null, height: tall(100) },
    { key: 'put', track: 10, span: 6, asked: 0, height: tall(50) },
  ], { columns: 12, capacity: 700 });
  assert.deepEqual([at(grid, 'one'), at(grid, 'two'), at(grid, 'three')], [[1, 0], [7, 50], [7, 450]], 'two would pass the foot under one: the next columns, under what was put there');
  assert.deepEqual([grid.get('put').track, grid.get('put').span], [7, 6], 'a width that does not fit from its column is moved in');
  // What stands on the page already is kept clear of.
  assert.deepEqual(at(arrange([{ key: 'n', track: 1, span: 2, asked: null, height: tall(40) }], { columns: 4, blocked: [{ from: 1, to: 2, top: 0, bottom: 90 }] }), 'n'), [1, 90]);
});

test('a node is turned about its middle and mirrored, a block and a panel alike', () => {
  assert.deepEqual(turned('block', { id: 'a' }, { by: 90 }), { id: 'a', turn: 90 });
  assert.deepEqual(turned('block', { id: 'a', turn: 90 }, { by: 90 }), { id: 'a', turn: 180 });
  assert.deepEqual(turned('block', { id: 'a', turn: 180 }, { by: 90 }), { id: 'a', turn: -90 }, 'round, within -179 to 180');
  assert.deepEqual(turned('block', { id: 'a', turn: -90 }, { by: 90 }), { id: 'a' }, 'upright again: nothing kept');
  assert.deepEqual(turned('panel', { id: 'w', placement: { kind: 'page', flip: 'h' } }, { flip: 'v' }).placement, { kind: 'page', flip: 'hv' });
  assert.deepEqual(turned('block', { id: 'a', turn: 45, flip: 'hv' }, { flip: 'h' }), { id: 'a', turn: 45, flip: 'v' }, 'mirrored that way again: back');
  assert.deepEqual(turned('block', { id: 'a', turn: 45, flip: 'h', place: { x: 0, w: .5 } }, { reset: true }), { id: 'a', place: { x: 0, w: .5 } }, 'its place is not its turn');
  assert.deepEqual([wholeTurn(270), wholeTurn(-270), wholeTurn(360), wholeTurn(180), wholeTurn(-180), wholeTurn(44.6)], [-90, 90, 0, 180, 180, 45]);
  assert.deepEqual(turnOf('block', { turn: 30, flip: 'x' }), { turn: 30, flip: '' });
  assert.equal(turnCss({ turn: 90, flip: 'hv' }), 'rotate(90deg) scaleX(-1) scaleY(-1)');
  assert.equal(turnCss({ turn: 0, flip: '' }), '');
});
