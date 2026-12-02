import test from 'node:test';
import assert from 'node:assert/strict';
import { ADJUSTERS, adjust, needsCap, pageZoom, resizedStart, snapSpan, spanFor, spanOf, startOf } from './layout.mjs';

test('a panel spans what it asks for, within the layout', () => {
  assert.equal(spanOf({}, 4), 1);
  assert.equal(spanOf({ columnSpan: 2 }, 4), 2);
  assert.equal(spanOf({ columnSpan: 2 }, 1), 1, 'a one-column workspace keeps every panel one column wide');
  assert.equal(spanOf({ columnSpan: 6 }, 4), 2);
  assert.equal(startOf(4, 2, 4), 3, 'a wide panel in the last column grows to the left');
  assert.equal(startOf(2, 2, 4), 2);
  assert.equal(startOf(3, 1, 1), 1);
});

test('a dragged width snaps to whole columns at the half-way point', () => {
  // Columns 200 wide with 40 between them: one column ends at 200, two at 440.
  assert.equal(snapSpan(150, 200, 240, 2), 1);
  assert.equal(snapSpan(310, 200, 240, 2), 1);
  assert.equal(snapSpan(330, 200, 240, 2), 2);
  assert.equal(snapSpan(900, 200, 240, 2), 2);
  assert.equal(snapSpan(900, 200, 240, 1), 1);
  assert.equal(resizedStart(3, 1, 2, 'start'), 2, 'pulling the left edge out keeps the right column');
  assert.equal(resizedStart(2, 2, 1, 'start'), 3);
  assert.equal(resizedStart(2, 1, 2, 'end'), 2);
});

test('an adjustment stays in range and on its step', () => {
  assert.equal(adjust(ADJUSTERS.column.size, 1, 2), 1.2);
  assert.equal(adjust(ADJUSTERS.column.size, .1, -5), 0);
  assert.equal(adjust(ADJUSTERS.page.size, 99, 3), 100);
  assert.equal(adjust(ADJUSTERS.panel.size, 233, -1), 213);
});

test('a table spans the fewest adjacent columns that hold its content, within the layout', () => {
  // Columns 300px wide with 40px gutters: two hold 640px, three 980px.
  assert.equal(spanFor(250, 300, 40, 4), 1);
  assert.equal(spanFor(300, 300, 40, 4), 1, 'exactly a column fits a column');
  assert.equal(spanFor(420, 300, 40, 4), 2);
  assert.equal(spanFor(640, 300, 40, 4), 2);
  assert.equal(spanFor(700, 300, 40, 4), 3);
  assert.equal(spanFor(5000, 300, 40, 4), 4, 'never more than there are');
  assert.equal(spanFor(700, 300, 40, 1), 1, 'one column: it stays in it');
});

test('a panel taller than its column is capped there', () => {
  assert.equal(needsCap(500, 700, 16), false);
  assert.equal(needsCap(690, 700, 16), true, 'its margin below counts');
  assert.equal(needsCap(2400, 700), true);
});

test('the page zoom is read from the window and page widths, at the nearest zoom step', () => {
  assert.equal(pageZoom(1150, 1150), 1);
  assert.equal(pageZoom(1150, 958), 1.2);            // one level up
  assert.equal(pageZoom(1150, 1049), 1.0954);        // half a level
  assert.equal(pageZoom(1150, 1380), 0.8333);        // one level down
  assert.equal(pageZoom(1151, 1150), 1, 'a rounded width is not a zoom');
  assert.equal(pageZoom(1166, 1150), 1, 'nor are a few units of window border');
  assert.equal(pageZoom(0, 1150), 1);
  assert.equal(pageZoom(1150, 0), 1);
});

test('a dragged bottom edge gives the body its start height plus the movement, within a panel\'s limits', async () => {
  const { draggedHeight } = await import('./layout.mjs');
  assert.equal(draggedHeight(200, 80), 280);
  assert.equal(draggedHeight(200, -80.4), 120);
  assert.equal(draggedHeight(200, -500), 60, 'never below the least height');
  assert.equal(draggedHeight(200, -500, { min: 110 }), 110, 'nor below the kind\'s own least');
  assert.equal(draggedHeight(1500, 900), 1600, 'never above the most');
});

test('a scripted frame is as tall as its content, at least what its spec asks for, within a frame\'s limits', async () => {
  const { frameHeight } = await import('./layout.mjs');
  assert.equal(frameHeight(312.2), 313, 'its content');
  assert.equal(frameHeight(600, 460), 600, 'content taller than the asked height shows whole');
  assert.equal(frameHeight(200, 460), 460, 'the asked height is the least');
  assert.equal(frameHeight(5), 24);
  assert.equal(frameHeight(4000, 460), 900);
});
