const test = require('node:test');
const assert = require('node:assert/strict');
const { pageReference } = require('./page-reference.cjs');

test('rendered columns interleave content and panels, count spans once, and keep pins separate', () => {
  const blocks = [
    { id: 'photo', kind: 'image', alt: 'The northern entrance' },
    { id: 'table', kind: 'table', rows: [[[{ text: 'Door' }]], [[{ text: 'North' }]]] },
  ];
  const doc = { bookId: 'b', chapterId: 'c', chapters: [{ id: 'c', number: 2, title: 'Plans' }],
    revision: 6, blocks, blockId: null, panels: [
      { id: 'w', kind: 'widget', placement: { kind: 'page', blockId: 'photo' },
        config: { title: 'Status', spec: { elements: [{ kind: 'text', key: 'note', text: 'Earlier' }] } } },
      { id: 'pin', kind: 'processes', placement: { kind: 'workspace' } },
    ] };
  const layout = { revision: 6, pages: [{ first: 'photo' }], columns: [
    { column: 1, items: [{ id: 'w' }, { id: 'photo' }, { id: 'table' }] },
    { column: 2, items: [{ id: 'table' }, { id: 'pin' }] },
  ] };
  const result = pageReference(doc, layout, [{ id: 'w', text: { note: 'Ready now' } }]).readPage(1);
  assert.deepEqual(result.items.map(item => item.blockId ?? item.panelId), ['w', 'photo', 'table']);
  assert.equal(result.items[0].elements[0].text, 'Ready now');
  assert.equal(result.items[1].alt, 'The northern entrance');
  assert.deepEqual(result.items[2].rows, [['Door'], ['North']]);
  assert.deepEqual(result.pinned.map(item => item.panelId), ['pin']);
  const unmeasured = pageReference(doc, { ...layout, revision: 5 }).readPage();
  assert.equal(unmeasured.layout, 'chapter-page');
  assert.equal(unmeasured.blockId, 'photo');
  assert.deepEqual(unmeasured.items.map(item => item.blockId ?? item.panelId), ['photo', 'table', 'w']);
  assert.equal(pageReference(doc, layout).readBlock('table').chapterTitle, 'Plans');
  assert.throws(() => pageReference(doc, layout).readBlock('gone'), /Unknown block/);
});
