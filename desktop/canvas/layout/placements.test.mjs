import test from 'node:test';
import assert from 'node:assert/strict';
import { translate, turnCss, turnOf, turned, unmoved, wholeTurn } from './placements.mjs';

test('a selection moves as one: the others keep their places beside the one grabbed', () => {
  const items = [{ id: 'text', x: -0.3, y: -0.4, width: 0.2, height: 0.1 }, { id: 'picture', x: 0, y: -0.2, width: 0.3, height: 0.2 }, { id: 'widget', x: -0.3, y: 0, width: 0.2, height: 0.1 }];
  const moved = translate(items, 'picture', { x: -0.1, y: -0.1 });
  assert.deepEqual(moved.map(item => [item.id, item.x, item.y, item.width]), [['text', -0.4, -0.3, 0.2], ['picture', -0.1, -0.1, 0.3], ['widget', -0.4, 0.1, 0.2]]);
  assert.equal(unmoved(items, moved), false);
  assert.equal(unmoved(items, translate(items, 'picture', { x: 0, y: -0.2 })), true);
});

test('a move is clamped as a group: nothing leaves the page, nothing changes its size', () => {
  const items = [{ id: 'a', x: -0.2, y: -0.4, width: 0.1, height: 0.1 }, { id: 'b', x: 0, y: 0.2, width: 0.2, height: 0.1 }];
  // Far to the left and up: the leftmost stops at the left edge, the topmost at the top.
  assert.deepEqual(translate(items, 'b', { x: -5, y: -5 }).map(item => [item.x, item.y]), [[-0.5, -0.5], [-0.3, 0.1]]);
  // Far to the right and down: the rightmost stops at the right edge, the lowest at the foot.
  assert.deepEqual(translate(items, 'a', { x: 9, y: 9 }).map(item => [item.x, item.y]), [[0.1, -0.2], [0.3, 0.4]]);
  assert.deepEqual(translate([{ id: 'p', x: 0, y: 0, width: 0.1, height: 0.1 }], 'p', { x: 0.2, y: 0.1 }), [{ id: 'p', x: 0.2, y: 0.1, width: 0.1, height: 0.1 }]);
});

test('a node is turned about its middle and mirrored, a node and a pinned panel alike', () => {
  assert.deepEqual(turned('block', { id: 'a' }, { by: 90 }), { id: 'a', turn: 90 });
  assert.deepEqual(turned('block', { id: 'a', turn: 90 }, { by: 90 }), { id: 'a', turn: 180 });
  assert.deepEqual(turned('block', { id: 'a', turn: 180 }, { by: 90 }), { id: 'a', turn: -90 }, 'round, within -179 to 180');
  assert.deepEqual(turned('block', { id: 'a', turn: -90 }, { by: 90 }), { id: 'a' }, 'upright again: nothing kept');
  assert.deepEqual(turned('panel', { id: 'w', placement: { kind: 'workspace', flip: 'h' } }, { flip: 'v' }).placement, { kind: 'workspace', flip: 'hv' });
  assert.deepEqual(turned('block', { id: 'a', turn: 45, flip: 'hv' }, { flip: 'h' }), { id: 'a', turn: 45, flip: 'v' }, 'mirrored that way again: back');
  assert.deepEqual(turned('block', { id: 'a', turn: 45, flip: 'h', x: 0, width: 0.5 }, { reset: true }), { id: 'a', x: 0, width: 0.5 }, 'its place is not its turn');
  assert.deepEqual([wholeTurn(270), wholeTurn(-270), wholeTurn(360), wholeTurn(180), wholeTurn(-180), wholeTurn(44.6)], [-90, 90, 0, 180, 180, 45]);
  assert.deepEqual(turnOf('block', { turn: 30, flip: 'x' }), { turn: 30, flip: '' });
  assert.equal(turnCss({ turn: 90, flip: 'hv' }), 'rotate(90deg) scaleX(-1) scaleY(-1)');
  assert.equal(turnCss({ turn: 0, flip: '' }), '');
});
