import test from 'node:test';
import assert from 'node:assert/strict';
import { boxOutline, columnFloat, columnFloats, joinOutlines, outlineOf } from './voice-wrap.mjs';

// A circle of radius 100 centred on the gutter between two columns, with 6px of clear space.
const circle = { cx: 500, cy: 400, r: 100 };
const leftColumn = { left: 100, right: 480, top: 0 };
const rightColumn = { left: 520, right: 900, top: 0 };

test('a column loses only what the circle takes of it, line by line', () => {
  const outline = outlineOf({ circle, log: null }, 6);
  assert.deepEqual([outline.top, outline.bottom], [294, 506]);
  const left = columnFloat(outline, leftColumn, { min: 72 });
  assert.equal(left.side, 'right');
  assert(left.top >= 294 && left.top <= 320, 'the float starts where the circle first enters the column, not above it');
  assert(left.top + left.height <= 506 + 3, 'and ends where it leaves, not below');
  assert.equal(left.reach, 86, 'at its widest: the radius and gap, less the 20px to the column edge');
  // The edge is the circle's: nothing at the ends, most at the middle.
  const depth = (y) => { const [x] = left.polygon.slice(1, -2).reduce((best, point) => Math.abs(point[1] - y) < Math.abs(best[1] - y) ? point : best); return left.reach - x; };
  assert(depth(0) < 15 && depth(left.height / 2) > 80 && depth(left.height) < 15);
  const right = columnFloat(outline, rightColumn, { min: 72 });
  assert.deepEqual([right.side, right.reach, right.top, right.height], ['left', left.reach, left.top, left.height], 'the other side mirrors it');
  assert.equal(columnFloat(outline, { left: 1000, right: 1300, top: 0 }), null, 'a column the widget does not reach has no float');
});

test('the stem joins the shape down to its foot', () => {
  const bare = columnFloat(outlineOf({ circle, log: null }, 6), leftColumn);
  const log = { left: 440, right: 560, top: 470, bottom: 560, corner: 10 };
  const withLog = columnFloat(outlineOf({ circle, log }, 6), leftColumn);
  assert.equal(withLog.top, bare.top);
  assert(withLog.height > bare.height && withLog.top + withLog.height <= 566 + 3, 'down to the foot and its clear space, no further');
  const short = columnFloat(outlineOf({ circle, log: { ...log, bottom: 520 } }, 6), leftColumn);
  assert(short.height < withLog.height);
});

test('where too little would be left for text, the whole line is taken and nothing runs underneath', () => {
  // The circle sits well inside a narrow column: beside it only 40px would remain.
  const narrow = { left: 380, right: 560, top: 0 };
  const float = columnFloat(outlineOf({ circle, log: null }, 6), narrow, { min: 72 });
  assert.equal(float.reach, 180);
  const full = float.polygon.slice(1, -2).filter(([x]) => (float.side === 'right' ? x === 0 : x === 180));
  assert(full.length >= 2, 'the middle rows span the column');
  // A column scrolled 300px has the float 300px higher in its content.
  assert.equal(columnFloat(outlineOf({ circle, log: null }, 6), { ...leftColumn, top: -300 }).top, columnFloat(outlineOf({ circle, log: null }, 6), leftColumn).top + 300);
});

test('a pocket shorter than a line, next to a stretch that takes the whole line, is closed', () => {
  // The widget inside a column: its middle takes whole lines; the caps of the circle above and
  // below would leave strips wide enough for text but only a few pixels tall.
  const inside = { left: 380, right: 660, top: 0 };
  const outline = outlineOf({ circle, log: null }, 6);
  const open = columnFloat(outline, inside, { min: 96 });
  const closed = columnFloat(outline, inside, { min: 96, line: 25 });
  const fullRows = (float) => float.polygon.slice(1, -2).filter(([x]) => (float.side === 'right' ? x === 0 : x === float.reach));
  const partial = (float) => float.polygon.slice(1, -2).filter(([x]) => (float.side === 'right' ? x > 0 && x < float.reach : x > 0 && x < float.reach));
  assert(partial(open).length > 0, 'without the rule the caps leave openings');
  // Every opening left is at least a line tall.
  const ys = closed.polygon.slice(1, -2);
  let run = null;
  for (const [x, y] of ys) {
    const isFull = closed.side === 'right' ? x === 0 : x === closed.reach;
    if (!isFull && run === null) run = y;
    if (isFull && run !== null) { assert(y - run >= 25, 'an opening of ' + (y - run) + 'px was left'); run = null; }
  }
  assert(fullRows(closed).length >= fullRows(open).length);
  // Beside the gutter, where no row takes the whole line, nothing changes.
  assert.deepEqual(columnFloat(outline, leftColumn, { min: 72, line: 25 }), columnFloat(outline, leftColumn, { min: 72 }));
});

test('a stretched page stretches the head about its centre, but the stem ends at the log\'s foot', () => {
  const log = { left: 450, right: 550, top: 450, bottom: 900, corner: 10 };
  const outline = outlineOf({ circle, log }, 6, 1.1);
  assert.equal(Math.round(outline.top), Math.round(400 - 106 * 1.1), 'the head is that many times as tall');
  assert.equal(outline.bottom, 906, 'the stem ends at its foot and the clear space, not a stretched foot');
  assert.equal(outline.at(920), null);
  assert.deepEqual(outline.at(700), [444, 556]);
});

test('a box on the page takes its own height of a column, and no more', () => {
  const box = boxOutline({ left: 380, right: 620, top: 200, bottom: 300 }, 6);
  const [left] = columnFloats([box], leftColumn, { min: 72 });
  assert.deepEqual([left.side, left.top, left.height, left.reach, left.of], ['right', 194, 113, 106, [0]]);
  assert.deepEqual(left.polygon.slice(0, 3), [[106, 0], [0, 0], [0, 112]], 'straight sides: the box');
  assert.deepEqual(columnFloats([box], { left: 1000, right: 1300, top: 0 }), [], 'a column it does not reach has no float');
  // Where the strip left beside it is too narrow to set text in, the whole line is taken.
  const wide = columnFloats([boxOutline({ left: 150, right: 620, top: 200, bottom: 300 }, 6)], leftColumn, { min: 72 });
  assert.equal(wide[0].reach, 380);
});

test('a column has a float for each thing in it, from the top down, and one for those that meet', () => {
  const voice = outlineOf({ circle, log: null }, 6);
  const above = boxOutline({ left: 100, right: 200, top: 50, bottom: 150 }, 6);
  const below = boxOutline({ left: 100, right: 200, top: 600, bottom: 700 }, 6);
  const floats = columnFloats([voice, below, above], leftColumn, { min: 72 });
  assert.deepEqual(floats.map(float => [float.side, float.of]), [['left', [2]], ['right', [0]], ['left', [1]]]);
  assert(floats[0].top < floats[1].top && floats[1].top < floats[2].top);
  // Two on the same side at the same height are one float; between them nothing is taken.
  const first = boxOutline({ left: 100, right: 200, top: 100, bottom: 200 }, 0);
  const second = boxOutline({ left: 100, right: 260, top: 150, bottom: 400 }, 0);
  const [one, ...rest] = columnFloats([first, second], leftColumn, { min: 72 });
  assert.deepEqual([rest.length, one.of, one.top, one.height, one.reach], [0, [0, 1], 100, 301, 160]);
  // Two on either side that leave no strip worth setting text in are one, as wide as the column.
  const facing = columnFloats([boxOutline({ left: 100, right: 260, top: 100, bottom: 300 }, 0), boxOutline({ left: 300, right: 480, top: 200, bottom: 400 }, 0)], leftColumn, { min: 72 });
  assert.deepEqual([facing.length, facing[0].of, facing[0].reach], [1, [0, 1], 380]);
  // And with room between them they stay two, the text between.
  const apart = columnFloats([boxOutline({ left: 100, right: 180, top: 100, bottom: 300 }, 0), boxOutline({ left: 400, right: 480, top: 200, bottom: 400 }, 0)], leftColumn, { min: 72 });
  assert.deepEqual(apart.map(float => [float.side, float.reach]), [['left', 80], ['right', 80]]);
});

test('joined outlines take nothing at a height neither covers', () => {
  const joined = joinOutlines([boxOutline({ left: 0, right: 10, top: 0, bottom: 10 }), boxOutline({ left: 5, right: 30, top: 40, bottom: 50 })]);
  assert.deepEqual([joined.top, joined.bottom, joined.at(5), joined.at(20), joined.at(45)], [0, 50, [0, 10], null, [5, 30]]);
  const float = columnFloat(joined, { left: 0, right: 100, top: 0 }, { side: 'left' });
  assert.deepEqual(float.polygon, [[0, 0], [10, 0], [10, 10], [0, 11], [0, 39], [30, 40], [30, 50], [30, 51], [0, 51]]);
});
