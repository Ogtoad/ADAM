import test from 'node:test';
import assert from 'node:assert/strict';
import { sections, freeRegions } from './chapter-flow.mjs';

const block = { id: 'b', kind: 'paragraph', align: 'left', runs: [{ text: 'One. Two. Three.', marks: ['bold'] }] };

test('the parts of a paragraph on two pages are one block again, with its identity and formatting', () => {
  const part = (id, text) => ({ ...block, id, logicalId: 'b', runs: [{ text, marks: ['bold'] }] });
  const pages = [{ id: 'start', blocks: [{ ...part('b', 'One. Two. ') }] }, { id: 'flow:b:10', blocks: [part('flow:b:10', 'Three.')] }];
  assert.deepEqual(sections(pages)[0].blocks, [block]);
});
test('the free room of a column is what its items leave', () => {
  assert.deepEqual(freeRegions([{ top: -2, height: 5 }], 10), [{ top: 3, height: 7 }]);
  assert.deepEqual(freeRegions([{ top: 4, height: 3 }, { top: 6, height: 2 }], 10), [{ top: 0, height: 4 }, { top: 8, height: 2 }]);
});
