const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../blocks/nodes.mjs');
const P = require('./canvas-places.cjs');

const doc = (nodes = [], panels = []) => ({ pages: [{ id: 'p1' }], pageId: 'p1', nodes, blocks: [], panels });
const node = (id, x, y, width, height, page = 'p1') => ({ id, type: 'text', page, x, y, width, height });

test('a place is given in the page\'s own units, and the old ones are refused by name', () => {
  P.checkPlace('t', { x: -0.5, y: 0.2, width: 0.4 });
  assert.throws(() => P.checkPlace('t', { x: 50, y: 0 }), /x is from -0.5 to 0.5/);
  assert.throws(() => P.checkPlace('t', { x: 0.3, y: 0, width: 0.4 }), /reach past the right edge/);
  assert.throws(() => P.checkPlace('t', { x: 0 }), /give x and y together/);
  P.checkPlace('t', { x: 0 }, { together: false });
  assert.throws(() => P.checkPlace('t', { column: 2 }), /column is not taken/);
  assert.throws(() => P.checkPlace('t', { height: 0.2 }), /height is not set/);
  assert.throws(() => P.checkColumns('t', 7), /columns is a whole number from 1 to 4/);
});

test('a box is refused only off the page or over a pinned widget; the blocks in its way make way', () => {
  const d = doc([node('a', -0.4, -0.4, 0.4, 0.2)], [{ id: 'pin', kind: 'widget', config: {}, placement: { kind: 'workspace', x: 0.1, y: 0.1, width: 0.3, height: 0.3 } }]);
  assert.equal(P.refusal(d, 'p1', { x: -0.3, y: -0.3, width: 0.2, height: 0.1 }), '', 'a block in the way is no refusal');
  assert.match(P.refusal(d, 'p1', { x: -0.3, y: -0.3, width: 0.2, height: 0.1 }, new Set(), { all: true }), /would lie over text block a/);
  assert.match(P.refusal(d, 'p1', { x: 0.2, y: 0.2, width: 0.1, height: 0.1 }), /pinned widget pin[\s\S]*does not make way/);
  assert.match(P.refusal(d, 'p1', { x: 0.3, y: 0.45, width: 0.1, height: 0.1 }), /past the edge of the page/);
  const error = P.refuse('t', d, 'p1', { x: 0.2, y: 0.2, width: 0.1, height: 0.1 }, 'why');
  assert.equal(error.code, 'DOES_NOT_FIT');
  assert.match(error.message, /Free room on this page/);
  // Put over a, the new block keeps its place and a makes way.
  d.nodes.push(node('b', -0.35, -0.35, 0.3, 0.1));
  const moved = P.makeWay(d, d.nodes[1]);
  assert.deepEqual(moved.map((item) => item.id), ['a']);
  assert.equal(N.pageRefusal(d.nodes), '');
  // The free room leaves out the pinned widget.
  assert.ok(!P.freeRoomOf(d, 'p1').some((box) => N.overlaps(N.boxOf(box), N.boxOf({ x: 0.1, y: 0.1, width: 0.3, height: 0.3 }))));
});

test('a text is cut to the room at a word end, the rest kept whole', () => {
  const type = N.typeAt({});
  const runs = [{ text: 'alpha beta gamma delta '.repeat(40), marks: [] }];
  const block = { id: 'b', kind: 'paragraph', align: 'left', runs };
  const { taken, rest } = P.fit(type, [block, { ...block, id: 'c' }], 0.2, 0.1, () => 'new');
  assert.equal(taken.length, 1);
  assert.ok(N.estimateHeight(type, taken, 0.2) <= 0.1 + N.EPS);
  const text = (b) => b.runs.map((run) => run.text).join('');
  assert.match(text(taken[0]), /(alpha|beta|gamma|delta)$/);
  assert.equal(rest[0].id, 'new');
  assert.equal((text(taken[0]) + ' ' + text(rest[0])).replace(/\s+/g, ' ').trim(), runs[0].text.trim());
  assert.equal(rest[1].id, 'c');
});

test('pages: a new one is kept after the page it was turned from, and the page after a full one is made', () => {
  const d = doc();
  Object.defineProperty(d, 'pendingAfter', { value: 'p1' });
  d.pages.push({ id: 'p3' });
  assert.equal(P.keepPage(d, 'p2'), 2, 'after the page it was turned from');
  assert.deepEqual(P.pageAfter(d, 'p2'), { pageId: 'p3', made: false });
  const made = P.pageAfter(d, 'p3');
  assert.equal(made.made, true);
  assert.equal(d.pages.at(-1).id, made.pageId);
  assert.throws(() => P.pageOf('t', d, { page: 9 }), /unknown page 9/);
  assert.equal(P.pageOf('t', d, { page: 1 }), 'p1');
});

test('a pinned panel has a place and a size at once, so the blocks under it make way on every page', () => {
  assert.deepEqual(P.pinnedPlacement('t', { kind: 'page', column: 2 }), { kind: 'workspace', width: 0.482, x: 0.006, y: -0.488, height: N.PINNED_HEIGHT });
  assert.deepEqual(P.pinnedPlacement('t', {}, { x: 0.3, y: 0 }), { kind: 'workspace', x: 0.3, y: 0, width: 0.2, height: N.PINNED_HEIGHT });
  assert.throws(() => P.pinnedPlacement('t', {}, { x: 0, y: 0.4, width: 0.3, height: 0.3 }), /past the edge/);
  const d = doc([node('a', 0.1, -0.45, 0.3, 0.1), node('b', 0.1, -0.45, 0.3, 0.1, 'p2')], [{ id: 'pin', kind: 'widget', config: {}, placement: P.pinnedPlacement('t', {}, { x: 0, y: -0.5, width: 0.5, height: 0.3 }) }]);
  d.pages.push({ id: 'p2' });
  assert.deepEqual(P.makeWayForPinned(d).map((item) => item.id).sort(), ['a', 'b']);
});

test('a widget is placed where there is room, or at a place where what is in its way makes way', () => {
  const d = doc([node('a', -0.488, -0.488, 0.976, 0.3)]);
  const panel = { id: 'w', kind: 'browser', config: {}, placement: { kind: 'page', blockId: 'old', column: 2 } };
  d.panels.push(panel);
  const free = P.placeWidget('t', d, panel);
  assert.deepEqual([free.x, free.y, panel.placement], [-0.488, N.round(-0.488 + 0.3 + N.GAP), { kind: 'page' }]);
  const at = P.placeWidget('t', d, panel, { x: -0.4, y: -0.45, width: 0.3 });
  assert.deepEqual([at.x, at.y], [-0.4, -0.45]);
  assert.deepEqual(at.madeWay.map((item) => item.id), ['a']);
  P.removePanel(d, 'w');
  assert.deepEqual([d.panels, d.nodes.map((item) => item.id)], [[], ['a']]);
});

test('a pinned panel the window has not measured yet stands as tall as the window takes it to be', () => {
  const pinned = (placement) => ({ id: 'w', kind: 'widget', placement: { kind: 'workspace', ...placement } });
  assert.deepEqual(P.obstaclesOf(doc([], [pinned({ x: 0, y: 0, width: 0.3 })])), [{ id: 'w', x: 0, y: 0, width: 0.3, height: N.PINNED_HEIGHT }]);
  assert.deepEqual(P.obstaclesOf(doc([], [pinned({ x: 0, y: 0, width: 0.3, height: 0.1 })])).map((box) => box.height), [0.1]);
  assert.deepEqual(P.obstaclesOf(doc([], [pinned({})])), [], 'one with no place yet is no obstacle');
});

test('a block no taller than the least it was made to be is filled before it grows', () => {
  const type = N.typeAt({});
  const box = { id: 'n', type: 'text', page: 'p', x: -0.4, y: -0.3, width: 0.8, height: 0.6, minHeight: 0.6 };
  const words = (count) => [{ id: 'b', kind: 'paragraph', runs: [{ text: 'word '.repeat(count) }] }];
  assert.equal(P.heightAfter(type, box, [], words(40)), 0.6, 'text that fits its box leaves it as tall as it was');
  const full = P.heightAfter(type, box, [], words(4000));
  assert.ok(full > 0.6, 'text taller than the box makes it taller');
  const grown = { ...box, height: 0.8 };
  assert.ok(P.heightAfter(type, grown, words(40), words(80)) > 0.8, 'a block already taller than its box grows by what was added');
});
