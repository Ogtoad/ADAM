// The drag mechanism's parts that need no page: where in a list a point falls, which target takes
// a drop, and one drag's states (a press that never moves, cancelling, dropping once).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrag, ghostPosition, ghostScale, GHOST_MAX, insertionIndex, moveIndex, resolveDrop, THRESHOLD } from './drag.mjs';

const column = [{ left: 0, top: 0, width: 100, height: 20 }, { left: 0, top: 30, width: 100, height: 40 }, { left: 0, top: 80, width: 100, height: 20 }];
// A strip of page numbers wrapped onto two rows: 1 2 3 / 4 5.
const strip = [0, 1, 2].map(i => ({ left: i * 30, top: 0, width: 26, height: 26 })).concat([0, 1].map(i => ({ left: i * 30, top: 30, width: 26, height: 26 })));

test('insertionIndex: before the box whose middle the point is above, along a column', () => {
  assert.equal(insertionIndex(column, { x: 5, y: -10 }), 0);
  assert.equal(insertionIndex(column, { x: 5, y: 9 }), 0);
  assert.equal(insertionIndex(column, { x: 5, y: 11 }), 1);
  assert.equal(insertionIndex(column, { x: 5, y: 49 }), 1);
  assert.equal(insertionIndex(column, { x: 5, y: 51 }), 2);
  assert.equal(insertionIndex(column, { x: 5, y: 500 }), 3);
  assert.equal(insertionIndex([], { x: 0, y: 0 }), 0);
});

test('insertionIndex: along a row that wraps, in the row the point is in or nearest to', () => {
  assert.equal(insertionIndex(strip, { x: 0, y: 10 }, 'x'), 0);
  assert.equal(insertionIndex(strip, { x: 40, y: 10 }, 'x'), 1);
  assert.equal(insertionIndex(strip, { x: 200, y: 10 }, 'x'), 3, 'past the end of the first row: after its last box');
  assert.equal(insertionIndex(strip, { x: 40, y: 40 }, 'x'), 4);
  assert.equal(insertionIndex(strip, { x: 200, y: 99 }, 'x'), 5, 'below everything: the end');
  assert.equal(insertionIndex(strip, { x: 5, y: 28 }, 'x'), 0, 'between the rows: the nearer one');
});

test('moveIndex: an item dropped just before or after itself does not move', () => {
  assert.equal(moveIndex(2, 2), -1);
  assert.equal(moveIndex(2, 3), -1);
  assert.equal(moveIndex(2, 0), 0);
  assert.equal(moveIndex(0, 3), 2);
  assert.equal(moveIndex(1, 5), 4);
});

test('resolveDrop: the first target that takes the point, with what it said', () => {
  const page = { accept: (source, point) => point.y > 100 ? { onto: 'page 2' } : null };
  const text = { accept: (source, point) => point.x < 50 ? { before: 'b1' } : null };
  assert.deepEqual(resolveDrop([page, text], {}, { x: 10, y: 200 }), { onto: 'page 2', target: page });
  assert.deepEqual(resolveDrop([page, text], {}, { x: 10, y: 20 }), { before: 'b1', target: text });
  assert.equal(resolveDrop([page, text], {}, { x: 90, y: 20 }), null);
});

function drag(log) {
  return createDrag({
    origin: { x: 0, y: 0 },
    resolve: point => point.x > 50 ? { at: point.x } : null,
    start: () => log.push('start'), over: drop => log.push('over ' + (drop?.at ?? 'none')),
    drop: drop => log.push('drop ' + drop.at), cancelled: reason => log.push('cancel ' + reason), end: dragged => log.push('end ' + dragged),
  });
}

test('a press that does not move past the threshold drops nothing (a plain Ctrl press moves nothing)', () => {
  const log = [];
  const one = drag(log);
  one.move({ x: THRESHOLD - 1, y: 0 });
  assert.equal(one.phase, 'pressed');
  assert.equal(one.release(), null);
  assert.deepEqual(log, ['end false']);
  assert.equal(one.phase, 'done');
});

test('a drag drops where it ends, once; moving after it ended does nothing', () => {
  const log = [];
  const one = drag(log);
  one.move({ x: 20, y: 0 });
  one.move({ x: 60, y: 0 });
  assert.deepEqual(one.release(), { at: 60 });
  one.move({ x: 90, y: 0 });
  assert.equal(one.release(), null);
  one.cancel('late');
  assert.deepEqual(log, ['start', 'over none', 'over 60', 'end true', 'drop 60']);
});

test('a drag released where no target takes it drops nothing', () => {
  const log = [];
  const one = drag(log);
  one.move({ x: 60, y: 0 });
  one.move({ x: 20, y: 0 });
  assert.equal(one.release(), null);
  assert.deepEqual(log, ['start', 'over 60', 'over none', 'end true']);
});

test('cancelling (Escape, Ctrl let go, focus lost) ends the drag with nothing dropped', () => {
  for (const reason of ['escape', 'ctrl', 'blur']) {
    const log = [];
    const one = drag(log);
    one.move({ x: 60, y: 0 });
    one.cancel(reason);
    assert.equal(one.release(), null, 'a release after the cancel drops nothing');
    assert.deepEqual(log, ['start', 'over 60', 'end true', 'cancel ' + reason]);
  }
  // Cancelled before it became a drag: it only ends.
  const log = [];
  const one = drag(log);
  one.cancel('ctrl');
  assert.deepEqual(log, ['end false']);
});

test('the ghost: a large thing is shown smaller, and the spot grabbed stays under the pointer', () => {
  assert.equal(ghostScale(200, 40), 1, 'a page number or a block of a few lines keeps its size');
  assert.equal(ghostScale(GHOST_MAX.width * 2, 100), .5, 'a panel twice as wide as the limit is shown at half');
  assert.equal(ghostScale(300, GHOST_MAX.height * 4), .25, 'a tall one by its height');
  assert.equal(ghostScale(0, 0), 1);
  // Grabbed 30px in and 10px down, the ghost's corner is that far up and left of the pointer…
  assert.deepEqual(ghostPosition({ x: 500, y: 300 }, { x: 30, y: 10 }), { x: 470, y: 290 });
  // …at its scale, so the same spot of the smaller copy is under the pointer.
  assert.deepEqual(ghostPosition({ x: 500, y: 300 }, { x: 400, y: 100 }, .5), { x: 300, y: 250 });
});
