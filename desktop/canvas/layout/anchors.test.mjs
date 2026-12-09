// Boxes in the text (anchors.mjs): which paragraph a dropped box is anchored to, its turn among
// the boxes of that paragraph, and the order the fill goes through a page in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { anchorFor, flowItems, flows, rankAmong } from './anchors.mjs';

const laid = (id, column, top, wide = false) => ({ id, column, top, wide });

test('a box is anchored to the last paragraph that starts at or above the drop', () => {
  const blocks = [laid('a', 1, 0), laid('b', 1, 100), laid('c', 2, 0), laid('d', 2, 100)];
  assert.deepEqual(anchorFor(blocks, 1, 150), { blockId: 'b', flow: 'after' });
  assert.deepEqual(anchorFor(blocks, 1, 50), { blockId: 'a', flow: 'after' });
  assert.deepEqual(anchorFor(blocks, 2, 50), { blockId: 'c', flow: 'after' });
  // Above the first paragraph of the second column: the first column comes wholly before it.
  assert.deepEqual(anchorFor(blocks, 2, -5), { blockId: 'b', flow: 'after' });
  // Above the first paragraph of the page: before it.
  assert.deepEqual(anchorFor(blocks, 1, -5), { blockId: 'a', flow: 'before' });
  assert.deepEqual(anchorFor([], 1, 10), { flow: 'before' });
});

test('a band that begins below the drop comes after it', () => {
  const blocks = [laid('a', 1, 0), laid('b', 2, 0), laid('wide', 1, 200, true), laid('c', 1, 300), laid('d', 1, 400), laid('e', 2, 300)];
  // In the second column above the spanning block: the lower band's first column is not before it.
  assert.deepEqual(anchorFor(blocks, 2, 100), { blockId: 'b', flow: 'after' });
  // In the first column under the spanning block, above its first paragraph there.
  assert.deepEqual(anchorFor(blocks, 1, 250), { blockId: 'wide', flow: 'after' });
  // At the top of the second column of the lower band: after all of that band's first column.
  assert.deepEqual(anchorFor(blocks, 2, 250), { blockId: 'd', flow: 'after' });
});

test('among the boxes of one paragraph the upper comes first, and the left column before the right', () => {
  assert.equal(rankAmong([], 1, 100), 0);
  const boxes = [{ rank: 0, column: 1, top: 100 }, { rank: 1, column: 1, top: 300 }];
  assert.equal(rankAmong(boxes, 1, 50), -1);
  assert.equal(rankAmong(boxes, 1, 200), .5);
  assert.equal(rankAmong(boxes, 1, 400), 2);
  assert.equal(rankAmong(boxes, 2, 0), 2);
  // One that is not on the page showing counts as after the drop.
  assert.equal(rankAmong([{ rank: 3, column: 0, top: 0 }], 1, 50), 2);
});

test('the fill goes through blocks in order, each with its boxes', () => {
  const blocks = [{ id: 'a' }, { id: 'b' }];
  const box = (id, placement) => ({ id, placement: { kind: 'page', ...placement } });
  const boxes = [box('p2', { blockId: 'a', flow: 'after', rank: 1 }), box('p1', { blockId: 'a', flow: 'after', rank: 0 }),
    box('p0', { blockId: 'a', flow: 'before' }), box('gone', { blockId: 'x', flow: 'after' }), box('p3', { blockId: 'b', flow: 'after' })];
  const items = flowItems(blocks, boxes);
  assert.deepEqual(items.map(item => (item.block ?? item.panel).id), ['gone', 'p0', 'a', 'p1', 'p2', 'b', 'p3']);
  assert.deepEqual(items.map(item => item.index), [0, 0, 0, 1, 1, 1, 2]);
  assert.equal(flows({ kind: 'page', flow: 'after' }), true);
  assert.equal(flows({ kind: 'workspace', flow: 'after' }), false);
  assert.equal(flows({ kind: 'page', column: 1, top: 0 }), false);
});
