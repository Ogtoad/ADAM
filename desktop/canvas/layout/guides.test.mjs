import test from 'node:test';
import assert from 'node:assert/strict';
import { lines, snapMove, snapSide, within } from './guides.mjs';

const page = { width: 1200, height: 800 };

test('a node let go near the middle of the page is in the middle, and the guide says so', () => {
  const offered = lines(page);
  const { rect, guides } = snapMove({ left: 497, top: 100, width: 200, height: 50 }, offered);
  assert.equal(rect.left, 500, 'its middle on the page\'s');
  assert.deepEqual(guides.map(g => [g.axis, g.at, g.of]), [['x', 600, 'page']]);
  // Far from any line: where it was let go, and no guide.
  const free = snapMove({ left: 333, top: 137, width: 190, height: 50 }, lines(page));
  assert.deepEqual([free.rect.left, free.rect.top, free.guides.length], [333, 137, 0]);
});

test('a node let go near another shares its edge, its middle or its top', () => {
  const other = { left: 300, top: 200, width: 240, height: 120 };
  const offered = lines(page, [other]);
  // Its left edge near the other's left edge, its top near the other's bottom.
  const under = snapMove({ left: 304, top: 324, width: 100, height: 40 }, offered);
  assert.deepEqual([under.rect.left, under.rect.top], [300, 320]);
  assert.deepEqual(under.guides.map(g => [g.axis, g.at, g.of]), [['x', 300, 'node'], ['y', 320, 'node']]);
  // (The guide runs along both: from the top of the one above to the foot of the one under.)
  assert.deepEqual([under.guides[0].from, under.guides[0].to], [200, 360]);
  // Beside it: tops in line, and middles when it is nearer.
  assert.equal(snapMove({ left: 700, top: 203, width: 100, height: 40 }, offered).rect.top, 200);
  assert.equal(snapMove({ left: 700, top: 238, width: 100, height: 40 }, offered).rect.top, 240, 'its middle on the other\'s middle');
  assert.equal(snapMove({ left: 302, top: 500, width: 100, height: 40 }, offered).guides[0].of, 'node');
});

test('a side dragged comes to rest on a line, the other side staying', () => {
  const other = { left: 300, top: 200, width: 240, height: 120 };
  const offered = lines(page, [other]);
  const wider = snapSide({ left: 100, top: 400, width: 436, height: 60 }, 'right', offered);
  assert.deepEqual([wider.rect.left, wider.rect.width], [100, 440], 'its right edge on the other\'s right edge (540)');
  const left = snapSide({ left: 303, top: 400, width: 200, height: 60 }, 'left', offered);
  assert.deepEqual([left.rect.left, left.rect.width], [300, 203], 'the right edge stays at 503');
  assert.equal(snapSide({ left: 100, top: 400, width: 5, height: 60 }, 'right', lines(page)).rect.width, 24, 'never narrower than its least');
  assert.equal(snapSide({ left: 100, top: 100, width: 100, height: 98 }, 'bottom', offered).rect.height, 100, 'its foot on the other\'s top (200)');
});

test('a node stays on the page', () => {
  assert.deepEqual(within({ left: -40, top: -10, width: 300, height: 50 }, page), { left: 0, top: 0, width: 300, height: 50 });
  assert.deepEqual(within({ left: 1100, top: 30, width: 300, height: 50 }, page), { left: 900, top: 30, width: 300, height: 50 });
  assert.equal(within({ left: 10, top: 0, width: 5000, height: 50 }, page).width, 1200);
});
