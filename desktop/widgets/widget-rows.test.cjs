// Widgets as rows of the book: definition, placement, settings and live state survive turning
// chapters and a restart of the workspace, all in the one book file.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LiveSources } = require('../sources/store.js');
const { Canvas } = require('../canvas/blocks/canvas.cjs');
const { Commands } = require('../access/commands.cjs');
const { validatePanel } = require('../canvas/layout/layout.cjs');
const { registerWidgetCommands } = require('./widgets.cjs');
const { registerBookCommands } = require('../books/books-commands.cjs');
const bookFile = require('../books/librorum-file.cjs');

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
    const blocks = new Set((args.canvas.blocks ?? []).map((block) => block.id));
    for (const panel of args.canvas.panels) validatePanel(panel, blocks, sources.list(user, scope));
    const saved = canvas.save(args);
    for (const hook of afterSave) hook();
    return saved;
  });
  const widgets = registerWidgetCommands({ add, canvas, save, voice: { note: async () => true, active: () => false }, send: () => {}, sources, scope,
    host: { id: 'node-host', kind: 'host' }, user, types: new Map(), grantsFor: () => new Set(), runAction: () => {} });
  afterSave.push(() => widgets.reconcile());
  canvas.onChange = () => { for (const hook of afterSave) hook(); };
  registerBookCommands({ add, canvas });
  owner.grants = new Set(commands.handlers.keys());
  return {
    canvas, sources, live: () => sources.entries(widgets.SOURCE_ID),
    call: (name, args = {}) => commands.call(name, args, owner),
    close() { canvas.close(); sources.close(); bookFile.closeBook(db); },
  };
}
const spec = { elements: [{ kind: 'field', key: 'note', label: 'Note' }, { kind: 'checklist', key: 'steps', items: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }] };

test('a widget is a row: its definition, placement, settings and state are kept and restored', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-widget-rows-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  let w = open(dir);
  const made = await w.call('widget.create', { title: 'Plan', spec, column: 3, top: 0.25 });
  await w.call('widget.set', { panelId: made.panelId, values: { note: 'remember this', steps: ['b'] } });
  // The read view joins placement and resource. Live values are stored separately.
  const row = w.canvas.db.prepare('SELECT * FROM placed_widget WHERE id = ?').get(made.panelId);
  assert.equal(row.kind, 'widget');
  assert.deepEqual(JSON.parse(row.definition).elements.map((element) => element.key), ['note', 'steps']);
  assert.equal(JSON.parse(row.placement).column, 3);
  assert.equal(JSON.parse(row.settings).title, 'Plan');
  assert.equal(row.state, null);
  assert.equal(w.live()[0].values.note, 'remember this');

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
  w.close();
});

test('a legacy widget can gain a placement in another chapter and releases its state with the last placement', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-widget-placements-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  let w = open(dir);
  const { panelId } = await w.call('widget.create', { title: 'Plan', spec });
  await w.call('widget.set', { panelId, values: { note: 'from an existing book' } });
  // A format-4 placement can be the only portable copy left.
  w.canvas.db.prepare('UPDATE widget SET state = ? WHERE id = ?').run(JSON.stringify(w.live()[0]), panelId);
  w.canvas.db.prepare('UPDATE widget SET extra = NULL WHERE id = ?').run(panelId);
  w.sources.apply('workspace.widgets', { batchId: 'legacy', changes: [{ op: 'remove', entryId: panelId }] });
  w.close();

  w = open(dir);
  assert.equal((await w.call('widget.read', { panelId })).values.note, 'from an existing book');
  await w.call('chapter.create', { title: 'Other chapter' });
  const mounted = await w.call('widget.mount', { panelId, newPanelId: 'panel.widget.second' });
  assert.equal(mounted.widgetId, panelId);
  const resources = () => w.canvas.db.prepare('SELECT id FROM widget_resource ORDER BY id').all().map(row => row.id);
  assert.deepEqual(resources(), [panelId]);
  assert.equal(w.canvas.db.prepare("SELECT count(*) AS n FROM widget WHERE kind='widget' AND definition IS NOT NULL").get().n, 0);
  assert.equal((await w.call('widget.mount', { panelId, newPanelId: mounted.panelId })).created, false);
  await w.call('widget.replace', { panelId: mounted.panelId, title: 'Revised plan' });
  assert.equal((await w.call('widget.read', { panelId })).title, 'Revised plan');
  await w.call('widget.set', { panelId: mounted.panelId, values: { steps: ['a'] } });
  await w.call('chapter.open', { number: 1 });
  await w.call('widget.close', { panelId });
  assert.deepEqual(w.live().map(entry => entry.id), [mounted.widgetId]);
  assert.deepEqual(resources(), [panelId]);
  await w.call('chapter.open', { number: 2 });
  await w.call('widget.close', { panelId: mounted.panelId });
  assert.deepEqual(w.live(), []);
  assert.deepEqual(resources(), []);
  w.close();
});
