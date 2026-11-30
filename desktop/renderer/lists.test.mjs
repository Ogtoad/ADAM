// Nested lists: how far Tab and Shift+Tab take an item, and the branches drawn between items.
import test from 'node:test';
import assert from 'node:assert/strict';
import { branches, clampLevel, levelOf, nextLevel } from './lists.mjs';

test('levels: only list items have one, within 0…4', () => {
  assert.equal(levelOf({ kind: 'listItem' }), 0);
  assert.equal(levelOf({ kind: 'listItem', level: 2 }), 2);
  assert.equal(levelOf({ kind: 'listItem', level: 9 }), 4);
  assert.equal(levelOf({ kind: 'paragraph', level: 2 }), -1);
  assert.equal(clampLevel('x'), 0);
});

test('Tab nests an item at most one level below the item before it; Shift+Tab lifts it', () => {
  assert.equal(nextLevel(0, 1, 0), 1);
  assert.equal(nextLevel(1, 1, 0), 1, 'not two below its parent');
  assert.equal(nextLevel(0, 1, -1), 0, 'the first item of a list stays at the top');
  assert.equal(nextLevel(2, 1, 3), 3);
  assert.equal(nextLevel(4, 1, 4), 4, 'four is the deepest');
  assert.equal(nextLevel(2, -1, 2), 1);
  assert.equal(nextLevel(0, -1, 0), 0);
});

test('branches: a stem under an item with sub-items, rails through to later siblings', () => {
  // - a / - b / - c / - d / - e, nested as 0 1 2 1 0, then a paragraph, then 0 1.
  const out = branches([0, 1, 2, 1, 0, -1, 0, 1]);
  const rails = index => out[index].rails.slice(0, 3).map(Number).join('');
  assert.equal(out[0].stem, true);
  assert.equal(rails(0), '000');
  assert.equal(out[1].stem, true, 'b has c under it');
  assert.equal(rails(1), '100', 'depth 1 goes on through b to d');
  assert.equal(out[2].stem, false);
  assert.equal(rails(2), '100', 'and through c, its child, too');
  assert.equal(rails(3), '000', 'd is the last at depth 1');
  assert.equal(out[4].stem, false);
  assert.equal(out[5], null, 'a paragraph has no branches');
  assert.equal(rails(6), '000', 'a list after it starts afresh');
  assert.equal(out[6].stem, true);
  assert.equal(out[7].level, 1);
});
