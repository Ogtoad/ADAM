// Widgets as rows of the book: definition, placement, settings and live state survive turning
// chapters and a restart of the workspace, all in the one book file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { LiveSources } = require('../sources/index.js');
const { Canvas } = require('./canvas.cjs');
const { Commands } = require('./commands.cjs');
const { validatePanel } = require('./layout.cjs');
const { registerWidgetCommands } = require('./widgets.cjs');
const { registerBookCommands } = require('./books-commands.cjs');
const { keepWidgetRows } = require('./widget-rows.cjs');
const bookFile = require('./librorum-file.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };

function open(dir) {
  const db = bookFile.openBook(path.join(dir, 'test.librorum'), { create: true, title: 'Test' });
  const sources = new LiveSources(db, { authorize: () => true });
  const canvas = new Canvas(db);
  const commands = new Commands();
  const add = (...args) => commands.add(...args);
  const owner = { id: 'local-owner', grants: new Set() };
  const afterSave = [];
  const save = async (args) => sources.transaction(() => {
    const pages = new Set(args.canvas.pages.map((page) => page.id));
    for (const panel of args.canvas.panels) validatePanel(panel, pages, sources.list(user, scope));
    const saved = canvas.save(args);
    for (const hook of afterSave) hook();
    return saved;
  });
  const widgets = registerWidgetCommands({ add, canvas, save, voice: { note: async () => true, active: () => false }, send: () => {}, sources, scope,
    host: { id: 'node-host', kind: 'host' }, user, types: new Map(), grantsFor: () => new Set(), runAction: () => {} });
  afterSave.push(() => widgets.reconcile());
  canvas.onChange = () => { for (const hook of afterSave) hook(); };
  const rows = keepWidgetRows({ canvas, sources, user, scope, sourceId: widgets.SOURCE_ID, delayMs: 5 });
  registerBookCommands({ add, canvas });
  owner.grants = new Set(commands.handlers.keys());
  return {
    canvas, sources, rows, live: () => sources.entries(widgets.SOURCE_ID),
    call: (name, args = {}) => commands.call(name, args, owner),
    close() { rows.close(); canvas.close(); sources.close(); bookFile.closeBook(db); },
  };
}
const spec = { elements: [{ kind: 'field', key: 'note', label: 'Note' }, { kind: 'checklist', key: 'steps', items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }] };

test('a widget is a row: its definition, placement, settings and state are kept and restored', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-widget-rows-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  let w = open(dir);
  const made = await w.call('widget.create', { title: 'Plan', spec, column: 3, top: 0.25 });
  await w.call('widget.set', { panelId: made.panelId, values: { note: 'remember this', steps: ['b'] } });
  // The row holds it all, in the book's file.
  w.rows.snapshot();
  const row = w.canvas.db.prepare('SELECT * FROM widget WHERE id = ?').get(made.panelId);
  assert.equal(row.kind, 'widget');
  assert.deepEqual(JSON.parse(row.definition).elements.map((element) => element.key), ['note', 'steps']);
  assert.equal(JSON.parse(row.placement).column, 3);
  assert.equal(JSON.parse(row.settings).title, 'Plan');
  assert.equal(JSON.parse(row.state).values.note, 'remember this');

  // Turning chapters keeps the widget's state.
  await w.call('chapter.create', { title: 'Two' });
  assert.deepEqual(w.live().find((entry) => entry.id === made.panelId).values, { note: 'remember this', steps: ['b'] });

  // A restart: the workspace opens again with the widget where it was, with its state.
  await w.call('chapter.open', { number: 1 });
  await w.call('widget.set', { panelId: made.panelId, values: { note: 'changed before closing' } });
  w.close();
  w = open(dir);
  const panel = w.canvas.read().panels.find((item) => item.id === made.panelId);
  assert.equal(panel.config.title, 'Plan');
  assert.equal(panel.placement.top, 0.25);
  assert.equal(w.live().find((entry) => entry.id === made.panelId).values.note, 'changed before closing');
  // Even if the live store lost it, the row brings it back.
  w.sources.apply('workspace.widgets', { batchId: 'wipe', changes: [{ op: 'remove', entryId: made.panelId }] });
  w.rows.restore();
  assert.equal(w.live().find((entry) => entry.id === made.panelId).values.note, 'changed before closing');
  w.close();
});
