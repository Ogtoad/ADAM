import test from 'node:test';
import assert from 'node:assert/strict';
import { ADJUSTERS, adjust, frameHeight, needsCap } from './layout.mjs';

test('an adjustment stays in range and on its step', () => {
  assert.equal(adjust(ADJUSTERS.node.block, 3.95, 3), 4, 'a node\'s scale stays in its range');
  assert.equal(adjust(ADJUSTERS.node.block, 1, -2), 0.8);
  assert.equal(adjust(ADJUSTERS.node.panel, .5, -1), .5);
  assert.equal(adjust(ADJUSTERS.panel.padding, 10, -1), 8);
  assert.equal(adjust(ADJUSTERS.panel.padding, 2, -5), 0);
});

test('a panel taller than its room is held to it', () => {
  assert.equal(needsCap(500, 700), false);
  assert.equal(needsCap(702, 700), true);
  assert.equal(needsCap(2400, 700), true);
});

test('a scripted frame is as tall as its content, at least what its spec asks for, within a frame\'s limits', () => {
  assert.equal(frameHeight(312.2), 313, 'its content');
  assert.equal(frameHeight(600, 460), 600, 'content taller than the asked height shows whole');
  assert.equal(frameHeight(200, 460), 460, 'the asked height is the least');
  assert.equal(frameHeight(5), 24);
  assert.equal(frameHeight(9000, 460), 4000);
});
