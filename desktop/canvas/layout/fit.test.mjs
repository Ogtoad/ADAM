// Fitting the page to the window (scale.mjs fitFor, bestFit): the scale from the width, the
// stretch of the line spacing from the height, and how many pages stand side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { STRETCH, bestFit, fitFor } from './scale.mjs';

const page = { per: 2, columnWidth: 442, columnHeight: 1122, gutter: 27, margin: 27, padY: 30 };
const near = (a, b, by = .001) => assert(Math.abs(a - b) <= by, a + ' is not ' + b);

test('a window of the page\'s own shape shows it as it is', () => {
  const fit = fitFor({ width: 965, height: 1152 }, page, 1);
  near(fit.k, 1);
  near(fit.r, 1);
  assert.equal(fit.width, 965);
  assert.equal(fit.gap, 0);
});

test('a taller window stretches the lines to fill it, a much taller one only as far as they go', () => {
  const fit = fitFor({ width: 965, height: 1152 + 56.1 }, page, 1);
  near(fit.k, 1);
  near(fit.r, 1.05);
  near(fit.height, 1152 + 56.1);
  assert.equal(fitFor({ width: 965, height: 3000 }, page, 1).r, STRETCH.max);
});

test('a lower window tightens the lines and shows the page larger for it', () => {
  const room = { width: 1930, height: 1152 };
  const plain = fitFor(room, page, 1, false);
  near(plain.k, 1);
  assert.equal(plain.r, 1);
  const fit = fitFor(room, page, 1);
  near(fit.r, STRETCH.min);
  near(fit.k, 1152 / (30 + .9 * 1122));
  // The page fills the height it was given.
  near(fit.k * fit.height, 1152, .01);
});

test('without the stretch the page is only scaled', () => {
  const fit = fitFor({ width: 965, height: 2000 }, page, 1, false);
  assert.equal(fit.r, 1);
  near(fit.k, 1);
});

test('the window shows as many pages side by side as show the page largest', () => {
  assert.equal(bestFit({ width: 900, height: 1100 }, page).across, 1);
  assert.equal(bestFit({ width: 1920, height: 1040 }, page).across, 2);
  assert.equal(bestFit({ width: 3440, height: 1300 }, page).across, 3);
  assert.equal(bestFit({ width: 1280, height: 1300 }, page).across, 1);
  assert.equal(bestFit({ width: 1440, height: 820 }, page).across, 2);
});

test('what the width has left over goes between the pages, up to two gutters', () => {
  const fit = fitFor({ width: 2400, height: 1040 }, page, 2);
  assert.equal(fit.gap, 54);
  assert.equal(fit.width, 4 * 442 + 4 * 27 + 54 + 54);
  const snug = fitFor({ width: 1903, height: 3000 }, page, 2);
  assert.equal(snug.gap, 0);
});
