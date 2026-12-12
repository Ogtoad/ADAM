const test = require('node:test');
const assert = require('node:assert/strict');
const { pageReference } = require('./page-reference.cjs');

test('a page is read in reading order, its widgets among its blocks, pins apart', () => {
  const blocks = [
    { id: 'photo', node: 'img', kind: 'image', alt: 'The northern entrance' },
    { id: 'table', node: 'tab', kind: 'table', rows: [[[{ text: 'Door' }]], [[{ text: 'North' }]]] },
    { id: 'later', node: 'two', kind: 'paragraph', runs: [{ text: 'Page two', marks: [] }] },
  ];
  const doc = { bookId: 'b', chapterId: 'c', chapters: [{ id: 'c', number: 2, title: 'Plans' }], revision: 6, pageId: 'p1',
    pages: [{ id: 'p1' }, { id: 'p2' }],
    nodes: [
      { id: 'tab', type: 'table', page: 'p1', x: -0.4, y: 0, width: 0.8, height: 0.2 },
      { id: 'img', type: 'image', page: 'p1', x: 0.1, y: -0.4, width: 0.3, height: 0.2 },
      { id: 'w', type: 'widget', page: 'p1', x: -0.4, y: -0.4, width: 0.3, height: 0.25 },
      { id: 'two', type: 'text', page: 'p2', x: -0.4, y: -0.4, width: 0.3, height: 0.1 },
    ],
    blocks, panels: [
      { id: 'w', kind: 'widget', placement: { kind: 'page' }, config: { title: 'Status', spec: { elements: [{ kind: 'text', key: 'note', text: 'Earlier' }] } } },
      { id: 'pin', kind: 'processes', placement: { kind: 'workspace' } },
    ] };
  const reference = pageReference(doc, null, [{ id: 'w', text: { note: 'Ready now' } }]);
  const result = reference.readPage();
  assert.equal(result.number, 1);
  assert.deepEqual(result.items.map(item => item.blockId ?? item.panelId), ['w', 'photo', 'table'], 'top to bottom, then left to right');
  assert.equal(result.items[0].elements[0].text, 'Ready now');
  assert.equal(result.items[1].alt, 'The northern entrance');
  assert.deepEqual(result.items[2].rows, [['Door'], ['North']]);
  assert.deepEqual(result.pinned.map(item => item.panelId), ['pin']);
  assert.deepEqual(reference.readPage(2).items.map(item => item.text), ['Page two']);
  assert.throws(() => reference.readPage(3), /Unknown page 3/);
  assert.equal(reference.readBlock('table').chapterTitle, 'Plans');
  assert.throws(() => reference.readBlock('gone'), /Unknown block/);
});
