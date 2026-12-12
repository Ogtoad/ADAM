const test = require('node:test');
const assert = require('node:assert/strict');
const { registerCanvasView, overviewOf, selectionOf } = require('./canvas-view.cjs');

const block = (id, node, text, kind = 'paragraph') => ({ id, node, kind, align: 'left', runs: [{ text, marks: [] }] });
const doc = {
  id: 'workspace', revision: 7, pageId: 'p1',
  pages: [{ id: 'p1', number: 1 }, { id: 'p2', number: 2 }],
  nodes: [
    { id: 'n1', type: 'text', page: 'p1', x: -0.488, y: -0.488, width: 0.482, height: 0.3 },
    { id: 'panel.widget.1', type: 'widget', page: 'p1', x: 0.006, y: -0.488, width: 0.482, height: 0.25 },
    { id: 'n2', type: 'text', page: 'p2', x: -0.488, y: -0.488, width: 0.482, height: 0.1, columns: 2 },
  ],
  blocks: [block('b1', 'n1', 'Working notes', 'heading1'), block('b2', 'n1', 'A long paragraph about the adam.'), block('b3', 'n1', 'Second paragraph.'), block('b4', 'n2', 'Later page')],
  panels: [
    { id: 'panel.processes', kind: 'source', config: { title: 'Processes', sourceId: 'x' }, placement: { kind: 'workspace', x: 0.1, y: 0.2, width: 0.3, height: 0.2 } },
    { id: 'panel.widget.1', kind: 'widget', config: { title: 'Plan', spec: { elements: [] } }, placement: { kind: 'page' } },
  ],
};
const geometry = { revision: 7, pageId: 'p1', viewport: { width: 1600, height: 900 }, nodes: [] };

test('the overview gives every page with its blocks in reading order, their boxes and the free room', () => {
  const view = overviewOf(doc, geometry, null, 'primary');
  assert.deepEqual(view.pages.map((page) => [page.number, page.id, page.current, page.title]), [[1, 'p1', true, 'Working notes'], [2, 'p2', false, 'Later page']]);
  assert.deepEqual(view.pages[0].nodes.map((node) => [node.id, node.type]), [['n1', 'text'], ['panel.widget.1', 'widget']]);
  assert.deepEqual(view.pages[0].nodes[0].blocks.map((b) => b.text), ['Working notes', 'A long paragraph about the adam.', 'Second paragraph.']);
  assert.equal(view.pages[0].nodes[1].panel.title, 'Plan');
  assert.equal(view.pages[1].nodes[0].columns, 2, 'a text block\'s own columns');
  assert.ok(view.pages[0].freeRoom.every((box) => box.y >= -0.5));
  assert.ok(!view.pages[0].freeRoom.some((box) => box.x <= 0.1 && box.y <= 0.2 && box.x + box.width >= 0.4 && box.y + box.height >= 0.4), 'a pinned widget takes its room');
  assert.deepEqual(view.pinned.map((panel) => [panel.id, panel.pinned, panel.x]), [['panel.processes', true, 0.1]]);
  assert.deepEqual(view.view, { measured: true, pageId: 'p1', viewport: { width: 1600, height: 900 } });
  assert.equal(overviewOf({ ...doc, revision: 8 }, geometry, null, 'primary').view.measured, false);
  assert.equal(view.selection, null);
});

test('selection resolves ranges to text and clamps offsets, with the page its first block is on', () => {
  const selection = { blocks: [{ id: 'b2', start: 2, end: 999 }, { id: 'b3', start: 0, end: 6 }], text: '', at: 't' };
  const resolved = selectionOf(doc, selection);
  assert.equal(resolved.pageNumber, 1);
  assert.equal(selectionOf(doc, { blocks: [{ id: 'b4', start: 0, end: 5 }] }).pageNumber, 2);
  assert.equal(resolved.collapsed, false);
  assert.equal(resolved.blocks[0].text, 'long paragraph about the adam.');
  assert.equal(resolved.text, 'long paragraph about the adam.\nSecond');
  const caret = selectionOf(doc, { blocks: [{ id: 'b1', start: 3, end: 3 }], text: '' });
  assert.equal(caret.collapsed, true);
  assert.equal(selectionOf(doc, { blocks: [{ id: 'nope', start: 0, end: 1 }] }), null);
});

test('commands record and read the selection', () => {
  const commands = new Map();
  registerCanvasView({ add: (name, f, r, fn) => commands.set(name, fn), canvas: { read: () => doc }, geometry: () => geometry, viewId: 'primary' });
  assert.equal(commands.get('canvas.selection')(), null);
  commands.get('canvas.selectionReport')({ blocks: [{ id: 'b3', start: 0, end: 6 }], text: 'Second' });
  assert.equal(commands.get('canvas.selection')().text, 'Second');
  assert.equal(commands.get('canvas.overview')({}).selection.blocks[0].id, 'b3');
  commands.get('canvas.selectionReport')({ blocks: [] });
  assert.equal(commands.get('canvas.selection')(), null);
  assert.throws(() => commands.get('canvas.selectionReport')({ blocks: [{ id: 1 }] }), /Invalid selection/);
});

test('the overview can be narrowed to a page, to kinds of block, and to shorter previews', () => {
  const headings = overviewOf(doc, geometry, null, 'primary', { kinds: ['heading1', 'heading2'] });
  assert.deepEqual(headings.pages.map((page) => page.nodes.filter((node) => node.blocks).map((node) => node.blocks.map((b) => b.text))), [[['Working notes']], []]);
  const second = overviewOf(doc, geometry, null, 'primary', { page: 2 });
  assert.deepEqual(second.pages.map((page) => [page.number, page.nodes.length]), [[2, 1]]);
  assert.deepEqual(overviewOf(doc, geometry, null, 'primary', { page: 1, preview: 6 }).pages[0].nodes[0].blocks.map((b) => b.text), ['Worki…', 'A lon…', 'Secon…']);
  assert.equal(overviewOf(doc, geometry, null, 'primary', { preview: 0 }).pages[0].nodes[0].blocks[0].text, undefined);
  assert.throws(() => overviewOf(doc, geometry, null, 'primary', { page: 9 }), /unknown page 9\. The chapter showing has 2 pages/);
});

test('the window\'s measure is kept for the tools: the page, the viewport, the type and the heights', () => {
  const { registerMeasurements } = require('./canvas-view.cjs');
  const commands = new Map();
  let kept = null;
  registerMeasurements({ add: (name, f, r, fn) => commands.set(name, fn), canvas: { read: () => doc }, viewId: 'primary', getGeometry: () => kept, setGeometry: (value) => { kept = value; } });
  const type = { size: 16, line: 1.58, spacing: 0.8, lineHeight: 0.0253, lettersPerWidth: 200 };
  assert.deepEqual(commands.get('canvas.measure')({ revision: 7, pageId: 'p1', viewport: { width: 1200, height: 800 }, type, nodes: [{ id: 'n1', height: 0.31, content: 0.31 }] }), { authority: true, revision: 7 });
  assert.deepEqual(kept, { revision: 7, pageId: 'p1', viewport: { width: 1200, height: 800 }, type, nodes: [{ id: 'n1', height: 0.31, content: 0.31 }], chapterId: undefined });
  assert.equal(commands.get('canvas.measure')({ revision: 6, nodes: [] }).authority, false, 'an old measure is not kept');
  assert.equal(commands.get('canvas.geometry')({}).measured, true);
});
