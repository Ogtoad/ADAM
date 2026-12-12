const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { arrangePlacement, registerPanelLayout, registerPlacementCommands } = require('./panel-layout.cjs');
const { validatePanel } = require('./layout.cjs');

test('a placement keeps padding and scale, and no columns', () => {
  const page = { kind: 'page' };
  assert.deepEqual(arrangePlacement(page, { padding: 12, scale: 1.5 }), { kind: 'page', padding: 12, scale: 1.5 });
  assert.deepEqual(arrangePlacement({ ...page, padding: 4 }, { padding: null }), page, 'null clears to automatic');
  assert.throws(() => arrangePlacement(page, { padding: 400 }), /padding must be a number of pixels from 0 to 120/);
  assert.throws(() => arrangePlacement(page, { scale: 9 }), /scale must be a number from 0.5 to 3/);
  const widget = (placement) => ({ id: 'w', kind: 'browser', config: { url: 'https://example.com' }, placement });
  validatePanel(widget({ kind: 'page', padding: 4 }), new Set(), []);
  validatePanel(widget({ kind: 'workspace', x: 0.1, y: 0.1, width: 0.3, height: 0.2 }), new Set(), []);
  assert.throws(() => validatePanel(widget({ kind: 'page', column: 2 }), new Set(), []), /column is not kept/);
  assert.throws(() => validatePanel(widget({ kind: 'page', blockId: 'b' }), new Set(), []), /blockId is not kept/);
  assert.throws(() => validatePanel(widget({ kind: 'elsewhere' }), new Set(), []), /Invalid panel placement/);
});

test('panel.arrange saves padding and scale, retries a conflict and names its errors', async () => {
  let doc = { revision: 1, panels: [
    { id: 'panel.a', kind: 'widget', config: {}, placement: { kind: 'page' } },
    { id: 'panel.voice', kind: 'voice', config: {}, placement: { kind: 'workspace' } },
  ] };
  let conflicts = 1;
  const commands = new Map();
  registerPanelLayout({
    add: (name, fields, required, fn) => commands.set(name, fn),
    canvas: { read: () => structuredClone(doc) },
    save: async ({ baseRevision, canvas }) => {
      if (conflicts-- > 0) { doc.revision++; throw Error('Revision conflict'); }
      assert.equal(baseRevision, doc.revision);
      doc = { ...canvas, revision: baseRevision + 1 };
      return doc;
    },
  });
  const arrange = commands.get('panel.arrange');
  assert.deepEqual((await arrange({ panelId: 'panel.a', padding: 12 })).placement, { kind: 'page', padding: 12 });
  await arrange({ panelId: 'panel.a', automatic: ['padding'] });
  assert.equal(doc.panels[0].placement.padding, undefined);
  await assert.rejects(arrange({ panelId: 'panel.a', automatic: ['columnSpan'] }), /automatic takes padding or scale/);
  await assert.rejects(arrange({ panelId: 'panel.x', padding: 2 }), /Unknown panel/);
  await assert.rejects(arrange({ panelId: 'panel.voice', padding: 2 }), /voice card/);
});

test('an outside client puts a panel on a page as a block of it, or pins it over every page, where the blocks under it make way', async () => {
  const { Canvas } = require('../blocks/canvas.cjs');
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const commands = new Map();
  const change = (revision, edit) => { const doc = canvas.read(); if (doc.revision !== revision) throw Error('Revision conflict'); edit(doc); return canvas.save({ baseRevision: revision, canvas: doc }); };
  registerPlacementCommands({ add: (name, f, r, fn) => commands.set(name, fn), change });
  const place = (panel) => commands.get('canvas.placePanel')({ baseRevision: canvas.read().revision, panel });
  place({ id: 'b1', kind: 'browser', config: { url: 'https://example.com' }, placement: { kind: 'page' } });
  let doc = canvas.read();
  assert.deepEqual(doc.panels[0].placement, { kind: 'page' });
  assert.deepEqual(doc.nodes.map((node) => [node.id, node.type, node.x, node.y]), [['b1', 'widget', -0.488, -0.488]]);
  place({ id: 'b2', kind: 'browser', config: { url: 'https://example.com' }, placement: { kind: 'page', x: 0.1, y: 0.1, width: 0.3 } });
  assert.deepEqual(canvas.read().nodes.find((node) => node.id === 'b2').x, 0.1);
  // Pinned where it stood: the block under it makes way.
  place({ id: 'b3', kind: 'browser', config: { url: 'https://example.com' }, placement: { kind: 'page', x: -0.488, y: 0.2, width: 0.3 } });
  commands.get('canvas.pin')({ baseRevision: canvas.read().revision, panelId: 'b2' });
  doc = canvas.read();
  assert.equal(doc.panels.find((panel) => panel.id === 'b2').placement.kind, 'workspace');
  assert.ok(!doc.nodes.some((node) => node.id === 'b2'), 'a pinned panel is on no page');
  assert.throws(() => place({ kind: 'browser', config: { url: 'https://example.com' }, placement: { kind: 'elsewhere' } }), /placement.kind is page/);
  canvas.close();
});
