import test from 'node:test';
import assert from 'node:assert/strict';
import { clashes, documentRefusal, estimateHeight, freeRoom, freeSpot, GAP, nodeRefusal, pageRefusal, readingOrder, roomBelow, typeAt, boxOf } from './nodes.mjs';
import * as N from './nodes.mjs';

const node = (id, x, y, width, height, page = 'p1', type = 'text') => ({ id, type, page, x, y, width, height });

test('a block is on the page: the page runs from -0.5 to 0.5 about its centre', () => {
  assert.equal(nodeRefusal(node('a', -0.5, -0.5, 1, 1)), '');
  assert.equal(nodeRefusal(node('a', 0, 0, 0.5, 0.5)), '');
  assert.match(nodeRefusal(node('a', 0.1, 0, 0.5, 0.2)), /on the page/);
  assert.match(nodeRefusal(node('a', 0, 0.4, 0.2, 0.2)), /on the page/);
  assert.match(nodeRefusal({ ...node('a', 0, 0, 0.2, 0.2), type: 'note' }), /type is/);
});

test('nothing overlaps: two blocks that share any area are refused, touching ones are not', () => {
  const a = node('a', -0.5, -0.5, 0.5, 0.2), b = node('b', 0, -0.5, 0.5, 0.2), c = node('c', -0.2, -0.4, 0.5, 0.2);
  assert.equal(pageRefusal([a, b]), '');
  assert.match(pageRefusal([a, b, c]), /lie over each other/);
  assert.deepEqual(clashes([a, b], boxOf(c)).map((item) => item.id), ['a', 'b']);
});

test('a block grows down only as far as the block under it or the foot of the page', () => {
  const top = node('t', -0.4, -0.4, 0.4, 0.1), under = node('u', -0.3, 0, 0.4, 0.1), beside = node('s', 0.2, -0.45, 0.2, 0.9);
  assert.equal(roomBelow([top, under, beside], top), 0.4);
  assert.equal(roomBelow([top, beside], top), 0.9);
});

test('with no place given a block goes under its source when there is room, else the highest free place', () => {
  const source = node('s', -0.4, -0.45, 0.5, 0.1);
  const under = freeSpot([source], { width: 0.5, height: 0.1 }, { near: source });
  assert.deepEqual(under, { x: -0.4, y: Math.round((-0.35 + GAP) * 10000) / 10000 });
  // The left half full from top to foot: room is found to the right, not on the next page.
  const full = node('f', -0.5, -0.5, 0.5, 1);
  const spot = freeSpot([full], { width: 0.4, height: 0.3 }, { near: full });
  assert.ok(spot && spot.x >= 0, 'beside it');
  // A page with no room for it: null, and the caller goes on to the next page.
  assert.equal(freeSpot([node('w', -0.5, -0.5, 1, 1)], { width: 0.2, height: 0.1 }), null);
});

test('the free room of a page, as boxes a tool can plan with', () => {
  const room = freeRoom([node('a', -0.5, -0.5, 0.5, 1)]);
  assert.ok(room.some((box) => box.x === 0 && box.width === 0.5 && box.height === 1));
  assert.ok(room.every((box) => !clashes([node('a', -0.5, -0.5, 0.5, 1)], { x0: box.x, y0: box.y, x1: box.x + box.width, y1: box.y + box.height }).length));
});

test('a page is read top to bottom, then left to right', () => {
  const order = readingOrder([node('c', -0.4, 0.2, 0.2, 0.1), node('b', 0.1, -0.4, 0.2, 0.1), node('a', -0.4, -0.4, 0.2, 0.1)]);
  assert.deepEqual(order.map((item) => item.id), ['a', 'b', 'c']);
});

test('more text is taller, and the same text at half the width about twice as tall', () => {
  const type = typeAt({ fontSize: 16, lineHeight: 1.5 });
  const para = (text) => ({ id: 'x', kind: 'paragraph', runs: [{ text, marks: [] }] });
  const long = para('word '.repeat(400));
  assert.ok(estimateHeight(type, [long], 0.8) > estimateHeight(type, [para('word')], 0.8));
  const ratio = estimateHeight(type, [long], 0.4) / estimateHeight(type, [long], 0.8);
  assert.ok(ratio > 1.7 && ratio < 2.3, String(ratio));
});

test('a document: each block in a node that holds its kind, widgets with no blocks, pages that exist', () => {
  const doc = {
    pages: [{ id: 'p1' }],
    nodes: [node('t', -0.4, -0.4, 0.4, 0.1), node('i', 0.1, -0.4, 0.3, 0.2, 'p1', 'image'), node('w', -0.4, 0, 0.3, 0.2, 'p1', 'widget')],
    blocks: [{ id: 'b1', node: 't', kind: 'paragraph' }, { id: 'b2', node: 't', kind: 'heading1' }, { id: 'b3', node: 'i', kind: 'image' }],
  };
  assert.equal(documentRefusal(doc), '');
  assert.match(documentRefusal({ ...doc, blocks: [...doc.blocks, { id: 'b4', node: 'i', kind: 'paragraph' }] }), /cannot hold/);
  assert.match(documentRefusal({ ...doc, nodes: [...doc.nodes, node('x', 0, 0.3, 0.1, 0.1, 'p2')] }), /does not have/);
  assert.match(documentRefusal({ ...doc, blocks: doc.blocks.filter((block) => block.node !== 't') }), /holds 0 blocks/);
});

test('what is in the way moves to the nearest room: the other side, or the next page, made when there is none', async () => {
  const { makeWay } = await import('./nodes.mjs');
  // The left half full; c on the right. A widget pinned over the top left takes a's place.
  const doc = { pages: [{ id: 'p1' }], nodes: [node('a', -0.45, -0.45, 0.4, 0.3), node('b', -0.45, -0.1, 0.4, 0.55), node('c', 0.05, -0.45, 0.4, 0.3)] };
  const result = makeWay(doc, 'p1', { obstacles: [{ x: -0.5, y: -0.5, width: 0.5, height: 0.3 }] });
  const at = Object.fromEntries(doc.nodes.map((item) => [item.id, item]));
  assert.deepEqual([at.a.page, at.a.x, at.a.y], ['p1', -0.45, -0.2 + GAP], 'a: just under the widget, the nearest room');
  assert.ok(at.b.page === 'p1' && at.b.x > -0.45, 'b, then in a\'s way, moved to the other side, nearer than the next page');
  assert.equal(at.c.y, -0.45, 'c was not in the way');
  assert.equal(pageRefusal(doc.nodes.filter((item) => item.page === 'p1')), '');
  assert.equal(result.made.length, 0);
  // Pinned over the whole page bar a strip: everything goes on to a new page.
  const full = { pages: [{ id: 'p1' }], nodes: [node('d', -0.45, -0.45, 0.9, 0.5)] };
  const again = makeWay(full, 'p1', { obstacles: [{ x: -0.5, y: -0.5, width: 1, height: 0.8 }] });
  assert.equal(full.nodes[0].page, again.made[0]);
  assert.equal(full.pages.length, 2);
});

test('a block put or grown keeps its place, and the others make way for it', async () => {
  const { makeWay } = await import('./nodes.mjs');
  const doc = { pages: [{ id: 'p1' }, { id: 'p2' }], nodes: [node('grown', -0.45, -0.45, 0.9, 0.5), node('under', -0.3, 0, 0.4, 0.2), node('there', -0.4, -0.45, 0.6, 0.3, 'p2')] };
  makeWay(doc, 'p1', { fixed: ['grown'] });
  const at = Object.fromEntries(doc.nodes.map((item) => [item.id, item]));
  assert.deepEqual([at.grown.y, at.under.page], [-0.45, 'p1']);
  assert.ok(at.under.y >= 0.05);
  at.grown.height = 0.9;
  makeWay(doc, 'p1', { fixed: ['grown'] });
  assert.equal(at.under.page, 'p2', 'no room left on its page: the next page');
  assert.equal(pageRefusal(doc.nodes.filter((item) => item.page === 'p2')), '', 'and the next page made way for it');
});

test('chosen blocks line up by a side, each as close as it can without lying over another', async () => {
  const { alignNodes } = await import('./nodes.mjs');
  const nodes = [node('a', -0.4, -0.4, 0.3, 0.1), node('b', -0.3, -0.2, 0.3, 0.1), node('c', -0.35, 0.1, 0.2, 0.1)];
  assert.deepEqual(alignNodes(nodes, ['a', 'b', 'c'], 'left').sort(), ['b', 'c']);
  assert.deepEqual(nodes.map((item) => item.x), [-0.4, -0.4, -0.4]);
  // Lining up their tops puts them side by side where there is room, as near the line as can be.
  const row = [node('a', -0.45, -0.4, 0.3, 0.1), node('b', -0.1, -0.1, 0.3, 0.1), node('c', -0.45, 0.2, 0.3, 0.1)];
  alignNodes(row, ['a', 'b', 'c'], 'top');
  assert.equal(row[1].y, -0.4, 'b beside a, on the line');
  assert.equal(pageRefusal(row), '', 'nothing lies over anything');
  assert.ok(row[2].y >= -0.3 - 1e-9, 'c could not be on the line where it stands: as near it as there is room');
});

test('a text block may set its text in columns of its own, balanced over them', () => {
  assert.equal(nodeRefusal({ ...node('t', -0.4, -0.4, 0.8, 0.3), columns: 3 }), '');
  assert.match(nodeRefusal({ ...node('i', -0.4, -0.4, 0.8, 0.3, 'p1', 'image'), columns: 2 }), /text block/);
  assert.match(nodeRefusal({ ...node('t', -0.4, -0.4, 0.8, 0.3), columns: 9 }), /from 2 to/);
  const type = typeAt({});
  const text = [{ id: 'x', kind: 'paragraph', runs: [{ text: 'word '.repeat(600), marks: [] }] }];
  const one = estimateHeight(type, text, 0.8), three = estimateHeight(type, text, 0.8, 'text', 3);
  // Three columns a third as wide each hold a third of the text: about as tall as one column, a little more for the gaps.
  assert.ok(three >= one * 0.9 && three < one * 1.4, one + ' ' + three);
});

test('a block too tall for the room a pinned widget leaves takes the room there is, and no page is made for nothing', async () => {
  const { makeWay } = await import('./nodes.mjs');
  const doc = { pages: [{ id: 'p1' }], nodes: [node('tall', -0.45, -0.45, 0.9, 0.95)] };
  const result = makeWay(doc, 'p1', { obstacles: [{ x: -0.5, y: -0.5, width: 0.5, height: 0.2 }] });
  const tall = doc.nodes[0];
  assert.equal(result.made.length, 1, 'it went on to a new page, where it is alone');
  assert.ok(tall.height < 0.95 && tall.y + tall.height <= 0.5, 'as tall as the room: ' + JSON.stringify(tall));
  assert.ok(tall.y >= -0.3 || tall.x >= 0, 'clear of the pinned widget');
});

test('type scales by the page\'s smaller side, and text gets a reading measure for it', () => {
  const usual = N.typeAt({ fontSize: 16 });
  const wide = N.typeAt({ fontSize: 16 }, { width: 3440, height: 1350 });
  assert.ok(wide.lettersPerWidth > usual.lettersPerWidth, 'a wide page holds more letters to a line');
  for (const type of [usual, wide, N.typeAt({ fontSize: 16 }, { width: 900, height: 1200 })])
    assert.ok(N.readingWidth(type) * type.lettersPerWidth <= N.MEASURE || N.readingWidth(type) < 0.2, JSON.stringify(type));
  assert.ok(N.readingWidth(wide) < N.readingWidth(usual), 'narrower on a wide page');
  assert.ok(N.readingWidth(N.typeAt({ fontSize: 48 })) > 0.9, 'large type: the whole width');
});

test('type scales with the page, larger and smaller; a text block of its own size is planned in it', () => {
  assert.equal(N.typeScaleOf({ width: 3200, height: 2000 }), 2, 'a page twice the size: twice as large');
  assert.equal(N.typeScaleOf(N.REFERENCE), 1);
  assert.equal(N.typeScaleOf({ width: 800, height: 1000 }), 0.5, 'a narrow page: smaller');
  const book = N.typeAt({ fontSize: 16 });
  const big = N.sizedType(book, 32);
  assert.equal(big.size, 32);
  assert.ok(Math.abs(big.lineHeight - 2 * book.lineHeight) < 0.001 && Math.abs(big.lettersPerWidth - book.lettersPerWidth / 2) <= 1);
  assert.equal(N.sizedType(book, undefined), book);
  assert.ok(N.readingWidth(big) > N.readingWidth(book), 'larger type: a wider reading measure');
  assert.equal(N.nodeRefusal({ id: 'a', type: 'text', page: 'p', x: 0, y: 0, width: 0.3, height: 0.1, fontSize: 4 }).startsWith('fontSize'), true);
  assert.equal(N.nodeRefusal({ id: 'a', type: 'image', page: 'p', x: 0, y: 0, width: 0.3, height: 0.1, fontSize: 20 }).startsWith('fontSize'), true);
  assert.equal(N.nodeRefusal({ id: 'a', type: 'text', page: 'p', x: 0, y: 0, width: 0.3, height: 0.1, fontSize: 20 }), '');
});
