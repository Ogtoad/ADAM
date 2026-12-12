const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { MountRegistry } = require('../registry.cjs');
const { createBookMounts, registerBookMounts } = require('../book-mounts.cjs');
const { createDrawing, drawnBlock, svgSize } = require('../drawing.cjs');
const { watchTopics } = require('../guide/topics.cjs');
const { extension: guide } = require('../guide/index.cjs');
const { extension: dot } = require('./index.cjs');
const { Commands } = require('../../access/commands.cjs');
const { registerMountedTools } = require('../../access/mounted-tools.cjs');
const { Canvas } = require('../../canvas/blocks/canvas.cjs');
const { registerCanvasWrite } = require('../../canvas/editing/canvas-write.cjs');
const { validDrawn } = require('../../canvas/blocks/images.cjs');
const N = require('../../canvas/blocks/nodes.mjs');

const SVG = '<svg width="150pt" height="75pt" viewBox="0 0 150 75" xmlns="http://www.w3.org/2000/svg"><g/></svg>';
const CHAIN = (n, more = '') => 'digraph { ' + more + Array.from({ length: n }, (_, i) => 's' + i + ' -> s' + (i + 1)).join('; ') + ' }';
const all = { id: 'owner', grants: new Set(['diagram.write', 'guide.list', 'guide.read', 'extension.list', 'extension.mount', 'extension.unmount', 'canvas.write', 'page.read']) };

// A book as far as its mounts go: a registry, its commands, the guide, the mounts it may leave
// out (diagrams) and a real canvas to draw on. kept: what the book says it leaves out.
function book({ kept = null } = {}) {
  const registry = new MountRegistry();
  const cmds = new Commands();
  const add = (...args) => cmds.add(...args);
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  let stored = kept;
  const doc = { read: () => { if (!stored) throw Object.assign(Error('none'), { code: 'ENOENT' }); return stored; }, write: (value) => { stored = value; } };
  registerMountedTools({ registry, cmds });
  registry.mount('guide', guide, { extra: watchTopics(registry) });
  const write = registerCanvasWrite({ add, canvas, save: async (args) => canvas.save(args), templates: { read: () => ({ default: 'Blank' }), write() {} } });
  const mounts = createBookMounts({ registry, doc, optional: [
    { id: 'diagram', title: 'Diagrams (DOT)', summary: 'Graphs drawn from DOT.', extension: dot, inputs: () => ({ draw: createDrawing({ by: dot.id, canvas: () => write }) }) },
  ] });
  registerBookMounts({ add, mounts });
  return { registry, cmds, canvas, stored: () => stored, call: (name, args = {}, who = all) => cmds.call(name, args, who) };
}

test('a book that says nothing mounts diagrams: the tool is a command that needs its grant, and the topic is in the guide', async () => {
  const f = book();
  assert.equal(f.cmds.handlers.get('diagram.write').descriptor.inputSchema.required[0], 'dot');
  await assert.rejects(f.call('diagram.write', { dot: CHAIN(1) }, { id: 'other', grants: new Set() }), /No permission for diagram\.write/);
  assert.deepEqual((await f.call('extension.list')).extensions, [{ name: 'diagram', package: 'dot', title: 'Diagrams (DOT)', summary: 'Graphs drawn from DOT.', mounted: true, tools: ['diagram.write'], guide: ['diagrams'] }]);
  const topic = (await f.call('guide.list')).topics.find((item) => item.topic === 'diagrams');
  assert.ok(topic?.title && topic.summary, 'the diagrams topic has a title and a summary');
  assert.match((await f.call('guide.read', { topic: 'diagrams' })).markdown, /diagram\.write/);
  f.registry.close();
});

test('unmounting takes the tool and the topic away and is kept in the book; mounting brings them back', async () => {
  const f = book();
  const off = await f.call('extension.unmount', { name: 'diagram' });
  assert.deepEqual([off.mounted, off.tools, off.guide], [false, [], []]);
  await assert.rejects(f.call('diagram.write', { dot: CHAIN(1) }), /Unknown operation diagram\.write/);
  await assert.rejects(f.call('guide.read', { topic: 'diagrams' }), /no topic/);
  assert.deepEqual(f.stored(), { unmounted: ['diagram'] });
  // A book that left it out opens without it.
  const reopened = book({ kept: f.stored() });
  assert.ok(!reopened.cmds.handlers.has('diagram.write'));
  assert.equal((await f.call('extension.mount', { name: 'diagram' })).mounted, true);
  assert.ok(f.cmds.handlers.has('diagram.write'));
  assert.deepEqual(f.stored(), { unmounted: [] });
  await assert.rejects(f.call('extension.mount', { name: 'guide' }), /no extension "guide" to mount or unmount.*diagram/);
  // The package cannot be mounted without what it draws with.
  assert.throws(() => f.registry.mount('bare', dot), /needs draw/);
  f.registry.close();
  reopened.registry.close();
});

test('a drawing is an image block that keeps its source and its shape, as wide as it is at its own size', () => {
  assert.deepEqual(svgSize(SVG), { width: 200, height: 100 });
  assert.deepEqual(svgSize('<svg viewBox="0 0 40 10"></svg>'), { width: 40, height: 10 });
  assert.throws(() => svgSize('<svg></svg>'), /no size/);
  const { block, natural } = drawnBlock('dot', { svg: SVG, source: 'digraph { a -> b }', alt: ' Two nodes ' });
  assert.equal(block.kind, 'image');
  assert.match(block.src, /^data:image\/svg\+xml,/);
  assert.equal(block.alt, 'Two nodes');
  assert.deepEqual(block.drawn, { by: 'dot', source: 'digraph { a -> b }', ratio: 0.5 });
  assert.ok(validDrawn(block.drawn));
  assert.equal(natural, 200 / N.REFERENCE.width);
  // Its height at a width follows from its shape.
  assert.equal(N.estimateHeight({}, [block], 0.25, 'image'), N.round(0.25 * 1.6 * 0.5));
  assert.ok(!validDrawn({ by: 'dot', source: 'x', ratio: 0 }) && !validDrawn({ by: 'Dot', source: 'x', ratio: 1 }) && !validDrawn({ by: 'dot', source: 'x', ratio: 1, more: 1 }));
});

test('a diagram is written on the page as a picture that keeps its DOT, and reads back as it', async () => {
  const f = book();
  const source = 'digraph { rankdir=LR; q0 -> q1 [label="a"]; q1 [shape=doublecircle] }';
  const written = await f.call('diagram.write', { dot: source, alt: 'Two states' });
  const doc = f.canvas.read();
  const node = doc.nodes.find((item) => item.id === written.nodes[0].id);
  const block = doc.blocks.find((item) => item.id === written.blockIds[0]);
  assert.equal(node.type, 'image');
  assert.deepEqual([block.kind, block.alt, block.drawn.by, block.drawn.source], ['image', 'Two states', 'dot', source]);
  const svg = decodeURIComponent(block.src.slice('data:image/svg+xml,'.length));
  assert.ok(svg.startsWith('<svg') && svg.includes('q0') && svg.includes('ellipse'), 'the picture is Graphviz\'s SVG, and only that');
  assert.ok(!/fill="white"/.test(svg.slice(0, svg.indexOf('q0'))), 'it has no background of its own');
  assert.equal(written.scale, 1);
  assert.equal(written.small, undefined);
  assert.equal(node.height, N.estimateHeight(N.typeAt(), [block], node.width, 'image'), 'as tall as its shape makes it at its width');
  const read = (await f.call('page.read')).nodes.find((item) => item.id === node.id).blocks[0];
  assert.deepEqual(read.drawn, { by: 'dot', source });
  // A width given is kept; one far under its own size is said to be small.
  const narrow = await f.call('diagram.write', { dot: CHAIN(30, 'rankdir=LR; '), width: 0.2, page: 2 });
  assert.equal(narrow.nodes[0].width, 0.2);
  assert.ok(narrow.scale < 0.6 && /rankdir/.test(narrow.small));
  f.registry.close();
});

test('a diagram too tall for its room is made smaller, keeping its shape: under a place given, and on a page', async () => {
  const f = book();
  // Twelve nodes one under another: taller than a page at its own size.
  const tall = await f.call('diagram.write', { dot: CHAIN(12) });
  const page = f.canvas.read().nodes.find((item) => item.id === tall.nodes[0].id);
  assert.ok(page.height <= 1 - 2 * N.GAP + N.EPS && page.y + page.height <= 0.5 + N.EPS, 'it fits the page');
  assert.ok(tall.scale < 1, 'and says how much smaller it is: ' + tall.scale);
  // With a place: as tall as the room from there to the foot of the page.
  const low = await f.call('diagram.write', { dot: CHAIN(3), x: 0.2, y: 0.2, page: 2 });
  const node = f.canvas.read().nodes.find((item) => item.id === low.nodes[0].id);
  assert.deepEqual([node.x, node.y], [0.2, 0.2]);
  assert.ok(node.y + node.height <= 0.5 + N.EPS, 'it ends at the foot of the page');
  assert.ok(low.scale < 1);
  const block = f.canvas.read().blocks.find((item) => item.id === low.blockIds[0]);
  assert.ok(Math.abs(node.height - node.width * 1.6 * block.drawn.ratio) < 0.002, 'in its own shape');
  // One so tall and narrow that it fits at no width a block may have is refused, with what to do.
  await assert.rejects(f.call('diagram.write', { dot: CHAIN(40) }), /too tall and narrow to fit.*rankdir=LR/);
  f.registry.close();
});

test('a diagram is drawn anew where it stands, keeping its id and place, narrower when its new shape is too tall there', async () => {
  const f = book();
  const first = await f.call('diagram.write', { dot: CHAIN(2, 'rankdir=LR; '), x: -0.4, y: 0.1, width: 0.3 });
  const again = await f.call('diagram.write', { dot: CHAIN(4), replace: first.blockIds[0] });
  assert.deepEqual(again.blockIds, first.blockIds);
  const doc = f.canvas.read();
  const node = doc.nodes.find((item) => item.id === first.nodes[0].id);
  assert.deepEqual([node.x, node.y], [-0.4, 0.1]);
  assert.ok(node.width < 0.3 && node.y + node.height <= 0.5 + N.EPS, 'narrower, and on the page');
  assert.equal(doc.blocks.find((item) => item.id === first.blockIds[0]).drawn.source, CHAIN(4));
  // Text is not a diagram to draw anew, and a place is not given with replace.
  const text = await f.call('canvas.write', { markdown: 'Words', page: 2 });
  await assert.rejects(f.call('diagram.write', { dot: CHAIN(1), replace: text.blockIds[0] }), /not a dot drawing/);
  await assert.rejects(f.call('diagram.write', { dot: CHAIN(1), replace: first.blockIds[0], width: 0.2 }), /replace rewrites a block where it stands/);
  // DOT that Graphviz cannot read is refused with what it said, and nothing is written.
  const before = f.canvas.read().blocks.length;
  await assert.rejects(f.call('diagram.write', { dot: 'digraph { a -> ' }), /Graphviz could not read this DOT: syntax error in line 1/);
  await assert.rejects(f.call('diagram.write', { dot: '  ' }), /dot is the graph/);
  assert.equal(f.canvas.read().blocks.length, before);
  f.registry.close();
});
