const test = require('node:test');
const assert = require('node:assert/strict');
const { flow } = require('./chapter-flow.cjs');

const line = (id, text = id, extra = {}) => ({ id, kind: 'paragraph', align: 'left', runs: text ? [{ text, marks: [] }] : [], ...extra });
const title = (id) => ({ id, kind: 'heading1', align: 'left', runs: [{ text: id, marks: [] }] });
const shape = (pages) => pages.map((page) => page.id + ': ' + page.blocks.map((block) => block.id).join(' ')).join(' | ');

test('the boundaries layout made go and the text flows on; a page begins where it has a title', () => {
  const result = flow([
    { id: 'p1', blocks: [title('One'), line('a'), line('e1', '')] },
    { id: 'p2', blocks: [line('b'), line('c'), line('e2', '')] },
    { id: 'p3', blocks: [title('Two'), line('d')] },
    { id: 'p4', blocks: [line('e')] },
  ], { pageId: 'p2' });
  assert.equal(shape(result.pages), 'p1: One a b c e2 | p3: Two d e', 'the empty line that ended a page goes with its boundary; the one before a page that stays is still its last line');
  assert.deepEqual([result.pageId, result.blockId, result.dropped, result.joined], ['p1', 'b', 2, 0], 'the reader is at the block their page began with');
});

test('a paragraph that overflow split is one block again, with its formatting', () => {
  const result = flow([
    { id: 'p1', blocks: [line('a'), { ...line('b', ''), logicalId: 'b', runs: [{ text: 'plain ', marks: [] }, { text: 'bold', marks: ['bold'] }] }] },
    { id: 'p2', blocks: [{ ...line('b2', ''), logicalId: 'b', runs: [{ text: ' more', marks: ['bold'] }, { text: ' end', marks: [] }] }, line('c')] },
    { id: 'p3', blocks: [{ ...line('x', 'own'), logicalId: 'x' }] },
  ], { panels: [{ id: 'w', pageId: 'p2' }] });
  assert.equal(shape(result.pages), 'p1: a b c x');
  assert.deepEqual(result.pages[0].blocks[1], { ...line('b', ''), runs: [{ text: 'plain ', marks: [] }, { text: 'bold more', marks: ['bold'] }, { text: ' end', marks: [] }] });
  assert.ok(result.pages[0].blocks.every((block) => !('logicalId' in block) && !('half' in block)), 'the mark of the split is gone, also from a half that has no other');
  assert.deepEqual(result.panels, [{ id: 'w', pageId: 'p1', blockId: 'b' }], 'a panel of the second page is with the paragraph that page began in');
  assert.equal(result.joined, 1);
});

test('halves are only joined across a boundary, and never a title onto text', () => {
  const result = flow([
    { id: 'p1', blocks: [{ ...line('a'), logicalId: 'k' }, { ...line('b'), logicalId: 'k' }] },
    { id: 'p2', blocks: [{ ...title('T'), logicalId: 'k' }] },
  ]);
  assert.equal(shape(result.pages), 'p1: a b | p2: T');
});

test('a panel keeps the text it was shown with; a page with no text stands for the text after it', () => {
  const result = flow([
    { id: 'p1', blocks: [line('a')] },
    { id: 'p2', blocks: [line('e', '')] },
    { id: 'p3', blocks: [line('b'), line('c')] },
    { id: 'p4', blocks: [line('f', '')] },
  ], { panels: [{ id: 'w1', pageId: 'p1' }, { id: 'w2', pageId: 'p2' }, { id: 'w3', pageId: 'p3', blockId: 'c' }, { id: 'w4', pageId: 'p4' }, { id: 'other', pageId: 'elsewhere' }], pageId: 'p4' });
  assert.equal(shape(result.pages), 'p1: a b c');
  assert.deepEqual(result.panels, [
    { id: 'w1', pageId: 'p1', blockId: 'a' }, { id: 'w2', pageId: 'p1', blockId: 'b' },
    { id: 'w3', pageId: 'p1', blockId: 'c' }, { id: 'w4', pageId: 'p1', blockId: 'c' }], 'a panel of another chapter is not touched');
  assert.deepEqual([result.pageId, result.blockId], ['p1', 'c']);
});

test('a chapter of one page, an empty one, and one that begins without a title are left as they are', () => {
  const blankPage = [{ id: 'p1', blocks: [line('e', '')] }];
  assert.deepEqual(flow(blankPage, { pageId: 'p1' }), { pages: blankPage, panels: [], pageId: 'p1', blockId: 'e', joined: 0, dropped: 0 });
  assert.equal(shape(flow([{ id: 'p1', blocks: [line('a'), line('e', ''), line('b'), line('e2', '')] }]).pages), 'p1: a e b e2', 'empty lines inside a page stay');
  assert.equal(shape(flow([{ id: 'p1', blocks: [line('a')] }, { id: 'p2', blocks: [title('T')] }, { id: 'p3', blocks: [title('U'), line('b')] }]).pages), 'p1: a | p2: T | p3: U b');
});
