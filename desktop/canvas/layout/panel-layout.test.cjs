const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { arrangePlacement, registerPanelLayout, sizeSummary, suggestedPlacement } = require('./panel-layout.cjs');
const { validatePanel } = require('./layout.cjs');
const { createWorkspaceConfig, DEFAULTS } = require('../../app/workspace-config.cjs');

test('full saves and patches use the same numeric bounds and preserve their errors', () => {
  const blocks = new Set(['b1']);
  const start = { kind: 'page', blockId: 'b1' };
  const save = placement => validatePanel({
    kind: 'browser', config: { url: 'https://example.com/' }, placement: { ...start, ...placement },
  }, blocks, []);
  const cases = [
    ['column', 1, 8, 1.5, 'Invalid column selection', 'column must be a whole number from 1 to 8'],
    ['columnSpan', 1, 8, 1.5, 'Invalid column selection', 'columnSpan must be a whole number from 1 to 8'],
    ['top', 0, 1, '0.5', 'Invalid panel offset', 'top must be a number from 0 to 1'],
    ['padding', 0, 120, '12', 'padding must be a number of pixels from 0 to 120'],
  ];
  assert.doesNotThrow(() => save({}));
  for (const [field, min, max, wrongType, saveError, patchError = saveError] of cases) {
    for (const n of [min, max]) {
      assert.doesNotThrow(() => save({ [field]: n }));
      assert.equal(arrangePlacement(start, { [field]: n })[field], n);
    }
    for (const n of [min - 1, max + 1, wrongType, NaN, Infinity]) {
      assert.throws(() => save({ [field]: n }), { message: saveError });
      assert.throws(() => arrangePlacement(start, { [field]: n }), { message: patchError });
    }
  }
  assert.doesNotThrow(() => save({ columnStart: 8 }));
  assert.throws(() => save({ columnStart: 9 }), { message: 'Invalid column selection' });
  assert.throws(() => save({ blockId: 7 }), { message: 'Invalid panel block' });
  assert.doesNotThrow(() => save({ blockId: 'gone' }), 'a block that is gone is re-anchored by the save, not refused');
  assert.doesNotThrow(() => save({ blockId: undefined }), 'a panel with no block is at the chapter start');
  assert.throws(() => save({ columnSpan: 9, top: 2 }), { message: 'Invalid column selection' });
  assert.throws(() => arrangePlacement(start, { columnSpan: 9, top: 2 }), { message: 'top must be a number from 0 to 1' });
});

test('helper placement uses the largest contiguous measured gap above or below a pin', () => {
  const { columnSpace } = require('./chapter-flow.mjs');
  const column = { column: 1, height: 1000, occupied: 750, ...columnSpace([{ top: 500, height: 250 }], 1000) };
  assert.equal(column.available, 750);
  assert.deepEqual(suggestedPlacement({ columns: [column] }), { column: 1, top: 0 });
  const other = { column: 2, height: 1000, ...columnSpace([{ top: 0, height: 300 }], 1000) };
  assert.deepEqual(suggestedPlacement({ columns: [column, other] }), { column: 2, top: .3 });
});

test('a placement patch keeps what it does not name and null clears to automatic', () => {
  const start = { kind: 'page', blockId: 'b1', column: 2, top: 0.2, columnSpan: 2 };
  assert.deepEqual(arrangePlacement({ ...start, columnStart: 1 }, { padding: 8 }), { ...start, columnStart: 1, padding: 8 });
  assert.deepEqual(arrangePlacement({ ...start, height: 300 }, {}), start, 'a height an older book kept goes');
  assert.deepEqual(arrangePlacement(start, { columnSpan: null }), { kind: 'page', blockId: 'b1', column: 2, top: 0.2 });
  assert.throws(() => arrangePlacement(start, { column: null }), { message: 'column must be a whole number from 1 to 8' });
  assert.throws(() => arrangePlacement(start, { top: 2 }), /top must be/);
  assert.deepEqual(sizeSummary({}), { columnSpan: 1 });
  assert.deepEqual(sizeSummary({ ...start, padding: 4 }), { columnSpan: 2, padding: 4 });
});

test('panel.arrange saves the new placement, retries a conflict and names its errors', async () => {
  let doc = { revision: 1, blocks: [{ id: 'b1', kind: 'paragraph', runs: [] }], blockId: null, panels: [
    { id: 'panel.a', kind: 'widget', config: {}, placement: { kind: 'page', blockId: 'b1', column: 4, top: 0 } },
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
  const result = await arrange({ panelId: 'panel.a', columnSpan: 2, padding: 12 });
  assert.deepEqual(result.placement, { kind: 'page', blockId: 'b1', column: 4, top: 0, columnSpan: 2, padding: 12 });
  assert.equal(doc.panels[0].placement.columnSpan, 2);
  await arrange({ panelId: 'panel.a', automatic: ['padding'] });
  assert.equal(doc.panels[0].placement.padding, undefined);
  await assert.rejects(arrange({ panelId: 'panel.a', automatic: ['height'] }), /automatic takes/);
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
