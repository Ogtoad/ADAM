const test = require('node:test');
const assert = require('node:assert/strict');
const { registerCanvasView, overviewOf, selectionOf } = require('./canvas-view.cjs');

const block = (id, text, kind = 'paragraph') => ({ id, kind, align: 'left', runs: [{ text, marks: [] }] });
const doc = {
  id: 'workspace', revision: 7, blockId: null,
  blocks: [block('b1', 'Working notes', 'heading1'), block('b2', 'A long paragraph about the adam.'), block('b3', 'Second paragraph.'), block('b4', 'Later page')],
  panels: [
    { id: 'panel.processes', kind: 'source', config: { title: 'Processes', sourceId: 'x' }, placement: { kind: 'workspace', column: 1, top: 0 } },
    { id: 'panel.widget.1', kind: 'widget', config: { title: 'Plan', spec: { elements: [] } }, placement: { kind: 'page', blockId: 'b2', column: 3, top: 0.2 } },
  ],
};
const geometry = {
  revision: 7, height: 700,
  // The window shows the chapter as two pages, the second beginning with b4.
  pages: [{ first: 'b1' }, { first: 'b4' }],
  columns: [
    { column: 1, height: 700, occupied: 300, available: 400, overflow: false, items: [{ kind: 'panel', id: 'panel.processes', top: 0, height: 120 }, { kind: 'block', id: 'b1', top: 130, height: 40 }, { kind: 'block', id: 'b2', top: 180, height: 110 }] },
    { column: 2, height: 700, occupied: 60, available: 640, overflow: false, items: [{ kind: 'block', id: 'b3', top: 0, height: 50 }] },
  ],
};

test('overview merges document, measured layout and a suggested placement', () => {
  const view = overviewOf(doc, geometry, null, 'primary');
  assert.deepEqual(view.pages.map((page) => [page.number, page.blockId, page.current]), [[1, 'b1', true], [2, 'b4', false]]);
  assert.equal(view.pages[0].blocks[1].text, 'A long paragraph about the adam.');
  assert.deepEqual(view.pages[0].panels.map((p) => p.id), ['panel.processes', 'panel.widget.1']);
  assert.deepEqual(view.pages[1].panels.map((p) => p.id), ['panel.processes'], 'pinned panels appear on every page');
  assert.equal(view.view.measured, true);
  assert.equal(view.view.columns[0].items[1].preview, 'Working notes');
  assert.equal(view.view.columns[0].items[0].title, 'Processes');
  assert.deepEqual(view.view.suggestedPlacement, { column: 2, top: 0.086 });
  assert.equal(view.selection, null);
});

test('overview gives each page\'s text block, and the place of each free node on it', () => {
  const plain = overviewOf(doc, geometry, null, 'primary');
  assert.deepEqual([plain.pages[0].canvas, plain.pages[0].textBlock], [1, { x: 0, y: 0, width: 100, height: 100, textColumns: 2 }]);
  assert.equal(plain.pages[0].blocks[0].place, undefined, 'in the text: its place is its place in the order of the text');
  const placed = { ...doc, canvases: { '': { columns: 3, frame: { x: 0, w: .6667, at: 0, h: 1 } } },
    blocks: [{ ...doc.blocks[0], place: { x: .6667, w: .3333 }, at: .1 }, ...doc.blocks.slice(1)],
    panels: [doc.panels[0], { ...doc.panels[1], placement: { kind: 'page', blockId: 'b2', flow: 'after', place: { x: .6667, w: .3333 }, at: .5 } }] };
  const page = overviewOf(placed, geometry, null, 'primary').pages[0];
  assert.deepEqual(page.textBlock, { x: 0, y: 0, width: 66.67, height: 100, textColumns: 3 });
  assert.deepEqual(page.blocks[0].place, { x: 66.7, y: 10, width: 33.3 });
  assert.equal(page.blocks[1].place, undefined);
  assert.deepEqual(page.panels.map((panel) => panel.place), [undefined, { x: 66.7, y: 50, width: 33.3 }], 'a pinned panel is the view\'s');
});

test('stale geometry is reported as unmeasured', () => {
  const view = overviewOf({ ...doc, revision: 8 }, geometry, null, 'primary');
  assert.equal(view.view.measured, false);
  assert.deepEqual(view.view.columns, []);
  assert.equal(view.view.suggestedPlacement, null);
});

test('selection resolves ranges to text and clamps offsets', () => {
  const selection = { blocks: [{ id: 'b2', start: 2, end: 999 }, { id: 'b3', start: 0, end: 6 }], text: '', at: 't' };
  const resolved = selectionOf(doc, selection, geometry.pages);
  assert.equal(resolved.pageNumber, 1);
  assert.equal(selectionOf(doc, { blocks: [{ id: 'b4', start: 0, end: 5 }] }, geometry.pages).pageNumber, 2, 'the page is the window\'s');
  assert.equal(resolved.collapsed, false);
  assert.equal(resolved.blocks[0].text, 'long paragraph about the adam.');
  assert.equal(resolved.blocks[1].text, 'Second');
  assert.equal(resolved.text, 'long paragraph about the adam.\nSecond');
  const caret = selectionOf(doc, { blocks: [{ id: 'b1', start: 3, end: 3 }], text: '' });
  assert.equal(caret.collapsed, true);
  assert.equal(caret.text, '');
  assert.equal(selectionOf(doc, { blocks: [{ id: 'nope', start: 0, end: 1 }] }), null);
});

test('commands record and read the selection', () => {
  const commands = new Map();
  registerCanvasView({ add: (name, f, r, fn) => commands.set(name, fn), canvas: { read: () => doc }, geometry: () => geometry, viewId: 'primary' });
  assert.equal(commands.get('canvas.selection')(), null);
  commands.get('canvas.selectionReport')({ blocks: [{ id: 'b3', start: 0, end: 6 }], text: 'Second' });
  assert.equal(commands.get('canvas.selection')().text, 'Second');
  assert.equal(commands.get('canvas.overview')().selection.blocks[0].id, 'b3');
  commands.get('canvas.selectionReport')({ blocks: [] });
  assert.equal(commands.get('canvas.selection')(), null);
  assert.throws(() => commands.get('canvas.selectionReport')({ blocks: [{ id: 1 }] }), /Invalid selection/);
});

test('the overview can be narrowed to a page, to kinds of block, and to shorter previews', () => {
  const headings = overviewOf(doc, geometry, null, 'primary', { kinds: ['heading1', 'heading2'] });
  assert.deepEqual(headings.pages.map((page) => page.blocks.map((b) => b.text)), [['Working notes'], []]);
  const second = overviewOf(doc, geometry, null, 'primary', { page: 2 });
  assert.deepEqual(second.pages.map((page) => [page.number, page.blocks.length]), [[2, 1]]);
  assert.deepEqual(overviewOf(doc, geometry, null, 'primary', { page: 1, preview: 6 }).pages[0].blocks.map((b) => b.text), ['Worki…', 'A lon…', 'Secon…']);
  assert.equal(overviewOf(doc, geometry, null, 'primary', { preview: 0 }).pages[0].blocks[0].text, undefined);
  assert.throws(() => overviewOf(doc, geometry, null, 'primary', { page: 9 }), /unknown page 9\. The chapter showing has 2 pages/);
});
