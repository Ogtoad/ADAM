import test from 'node:test';
import assert from 'node:assert/strict';
import { clearAt, clearSpot } from './voice-spot.mjs';

const shape = { radius: 100, below: 100 }, bounds = { span: 1920, high: 1100 };
const home = { cx: 1808, cy: 550 };

test('the voice widget stays home while nothing on the page is under it', () => {
  assert.deepEqual(clearSpot(home, shape, bounds, []), home);
  assert.deepEqual(clearSpot(home, shape, bounds, [{ left: 40, top: 40, right: 900, bottom: 1000 }]), home);
});

test('it flies to the nearest clear place when the page comes under it, and stays on the page', () => {
  // A column of text down the right side, with room under it.
  const column = { left: 1450, top: 40, right: 1880, bottom: 700 };
  const spot = clearSpot(home, shape, bounds, [column]);
  assert.ok(clearAt(spot.cx, spot.cy, shape, [column]), JSON.stringify(spot));
  assert.ok(spot.cx >= 100 && spot.cx <= 1820 && spot.cy >= 100 && spot.cy <= 1000, 'whole on the page');
  assert.ok(spot.cy > 700 && Math.abs(spot.cx - home.cx) < 20, 'straight down, under the column: ' + JSON.stringify(spot));
  // A gap between two boxes exactly as large as it needs is found.
  const two = [{ left: 1400, top: 0, right: 1920, bottom: 400 }, { left: 1400, top: 632, right: 1920, bottom: 1100 }];
  const between = clearSpot({ cx: 1808, cy: 300 }, shape, bounds, two);
  assert.ok(clearAt(between.cx, between.cy, shape, two) && between.cx > 1400, JSON.stringify(between));
});

test('with the whole page covered it stays where it is', () => {
  assert.deepEqual(clearSpot(home, shape, bounds, [{ left: 0, top: 0, right: 1920, bottom: 1100 }]), home);
});
