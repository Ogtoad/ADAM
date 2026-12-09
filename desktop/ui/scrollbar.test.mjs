// The segmented scrollbar's geometry: how many segments a track holds, which are lit for a view,
// where a click on one takes the view, and what the keys do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { atEnd, keyPosition, litSegments, positionFor, segmentAt, segmentCount, valueNow } from './scrollbar.mjs';

test('a track holds one segment per pitch, within bounds', () => {
  assert.equal(segmentCount(700, 7), 100);
  assert.equal(segmentCount(10, 7), 4, 'never fewer than four');
  assert.equal(segmentCount(5000, 7), 160, 'never more than 160');
  assert.equal(segmentCount(-3), 4);
});

test('the lit segments cover the part in view and move with the scroll', () => {
  // 3000px of content, 600px in view, 50 segments: each stands for 60px.
  const view = { total: 3000, visible: 600 };
  assert.deepEqual(litSegments({ ...view, position: 0 }, 50), { from: 0, to: 10 });
  assert.deepEqual(litSegments({ ...view, position: 1200 }, 50), { from: 20, to: 30 });
  assert.deepEqual(litSegments({ ...view, position: 2400 }, 50), { from: 40, to: 50 });
  // Partly in view counts as in view.
  assert.deepEqual(litSegments({ ...view, position: 30 }, 50), { from: 0, to: 11 });
  // Past the end (an overscroll) stays on the last ones.
  assert.deepEqual(litSegments({ ...view, position: 9000 }, 50), { from: 40, to: 50 });
  // A tiny view still lights one segment.
  assert.deepEqual(litSegments({ total: 100000, visible: 10, position: 50000 }, 20), { from: 10, to: 11 });
  // Nothing to scroll: all lit.
  assert.deepEqual(litSegments({ total: 500, visible: 600, position: 0 }, 8), { from: 0, to: 8 });
});

test('a click on a segment centres its part of the content, kept within range', () => {
  const view = { total: 3000, visible: 600 };
  // Segment 25 of 50 stands for 1500–1560: centred, the view starts at 1230.
  assert.equal(positionFor(25, 50, view), 1230);
  assert.equal(positionFor(0, 50, view), 0, 'the first goes to the top');
  assert.equal(positionFor(49, 50, view), 2400, 'the last to the end');
  assert.equal(positionFor(99, 50, view), 2400, 'beyond the last is the last');
  // The segment under a point of the track, and back: a click lights the segment it hit.
  const index = segmentAt(350, 700, 50);
  assert.equal(index, 25);
  const lit = litSegments({ ...view, position: positionFor(index, 50, view) }, 50);
  assert(lit.from <= index && index < lit.to);
  assert.equal(segmentAt(-5, 700, 50), 0);
  assert.equal(segmentAt(900, 700, 50), 49);
});

test('aria-valuenow and the keys', () => {
  const view = { total: 3000, visible: 600 };
  assert.equal(valueNow({ ...view, position: 0 }), 0);
  assert.equal(valueNow({ ...view, position: 1200 }), 50);
  assert.equal(valueNow({ ...view, position: 2400 }), 100);
  assert.equal(valueNow({ total: 100, visible: 600, position: 0 }), 0);
  assert.equal(keyPosition('ArrowDown', { ...view, position: 0 }), 40);
  assert.equal(keyPosition('ArrowUp', { ...view, position: 10 }), 0);
  assert.equal(keyPosition('PageDown', { ...view, position: 0 }), 540);
  assert.equal(keyPosition('End', { ...view, position: 0 }), 2400);
  assert.equal(keyPosition('Home', { ...view, position: 900 }), 0);
  assert.equal(keyPosition('ArrowDown', { total: 300, visible: 20, position: 0 }, 1), 1, 'a terminal moves a row');
  assert.equal(keyPosition('a', { ...view, position: 0 }), null);
});

test('a log follows only while it is at the end', () => {
  assert(atEnd({ total: 3000, visible: 600, position: 2400 }));
  assert(atEnd({ total: 3000, visible: 600, position: 2397 }));
  assert(!atEnd({ total: 3000, visible: 600, position: 2000 }));
});
