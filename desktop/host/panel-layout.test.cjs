const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { arrangePlacement, registerPanelLayout, sizeSummary, validateSize } = require('./panel-layout.cjs');
const { validatePanel } = require('./layout.cjs');
const { createWorkspaceConfig, DEFAULTS } = require('./workspace-config.cjs');

test('placement size fields are checked with named errors', () => {
  assert.doesNotThrow(() => validateSize({ kind: 'page' }));
  assert.doesNotThrow(() => validateSize({ columnSpan: 2, height: 300, padding: 12 }));
  assert.throws(() => validateSize({ columnSpan: 9 }), /columnSpan must be/);
  assert.throws(() => validateSize({ columnSpan: 1.5 }), /columnSpan must be/);
  assert.throws(() => validateSize({ height: 10 }), /height must be/);
  assert.throws(() => validateSize({ padding: -1 }), /padding must be/);
  const pages = new Set(['p1']);
  const panel = (placement) => ({ kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page', pageId: 'p1', ...placement } });
  assert.doesNotThrow(() => validatePanel(panel({ column: 4, columnSpan: 2, height: 420 }), pages, []));
  assert.throws(() => validatePanel(panel({ height: 'tall' }), pages, []), /height must be/);
});

test('a placement patch keeps what it does not name and null clears to automatic', () => {
  const start = { kind: 'page', pageId: 'p1', column: 2, top: 0.2, columnSpan: 2, height: 300 };
  assert.deepEqual(arrangePlacement(start, { padding: 8 }), { ...start, padding: 8 });
  assert.deepEqual(arrangePlacement(start, { columnSpan: null, height: null }), { kind: 'page', pageId: 'p1', column: 2, top: 0.2 });
  assert.throws(() => arrangePlacement(start, { column: 0 }), /column must be/);
  assert.throws(() => arrangePlacement(start, { top: 2 }), /top must be/);
  assert.deepEqual(sizeSummary({}), { columnSpan: 1 });
  assert.deepEqual(sizeSummary(start), { columnSpan: 2, height: 300 });
});

test('panel.arrange saves the new placement, retries a conflict and names its errors', async () => {
  let doc = { revision: 1, pages: [{ id: 'p1', blocks: [] }], pageId: 'p1', panels: [
    { id: 'panel.a', kind: 'widget', config: {}, placement: { kind: 'page', pageId: 'p1', column: 4, top: 0 } },
    { id: 'panel.voice', kind: 'voice', config: {}, placement: { kind: 'workspace', column: 2 } },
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
  const result = await arrange({ panelId: 'panel.a', columnSpan: 2, height: 360 });
  assert.deepEqual(result.placement, { kind: 'page', pageId: 'p1', column: 4, top: 0, columnSpan: 2, height: 360 });
  assert.equal(doc.panels[0].placement.columnSpan, 2);
  await arrange({ panelId: 'panel.a', automatic: ['height'] });
  assert.equal(doc.panels[0].placement.height, undefined);
  await assert.rejects(arrange({ panelId: 'panel.x', columnSpan: 2 }), /Unknown panel/);
  await assert.rejects(arrange({ panelId: 'panel.voice', columnSpan: 2 }), /voice widget/);
  await assert.rejects(arrange({ panelId: 'panel.a', columnSpan: 9 }), /columnSpan must be/);
  await assert.rejects(arrange({ panelId: 'panel.a', automatic: ['column'] }), /automatic takes/);
});

test('layout container settings validate and persist with the workspace config', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-layout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const config = createWorkspaceConfig({ stateDir: dir });
  assert.equal(config.read().ctrlScrollAdjusts, 'size');
  config.set({ pageWidth: 80, pageMargin: 2, columnGap: 0.5, columnPadding: 12, ctrlScrollAdjusts: 'padding' });
  assert.throws(() => config.set({ ctrlScrollAdjusts: 'zoom' }), /ctrlScrollAdjusts must be one of: size, padding/);
  assert.throws(() => config.set({ pageWidth: 20 }), /pageWidth must be/);
  assert.deepEqual(createWorkspaceConfig({ stateDir: dir }).read(),
    { ...DEFAULTS, pageWidth: 80, pageMargin: 2, columnGap: 0.5, columnPadding: 12, ctrlScrollAdjusts: 'padding' });
});
