// widget.create against the real canvas store and live sources, wired the way the workspace
// wires them: saving the document runs the widgets' own reconcile, which is where a create used
// to report a failure after the widget already existed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LiveSources } = require('../sources/store.js');
const { Canvas } = require('../canvas/blocks/canvas.cjs');
const { validatePanel } = require('../canvas/layout/layout.cjs');
const { registerWidgetCommands, normalizeSpec } = require('./widgets.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };
const index = { elements: [
  { kind: 'text', text: 'Pages and their headings' },
  { kind: 'select', key: 'page', label: 'Page', options: [{ id: 'p1', label: '1 Roadmap' }, { id: 'p2', label: '2 Parking lot' }] },
  { kind: 'actions', buttons: [{ id: 'open', label: 'Open', primary: true }] },
] };

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-widget-create-'));
  const sources = new LiveSources(path.join(dir, 'workspace.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const canvas = new Canvas(sources.db);
  const commands = new Map();
  const afterSave = [];
  let failNextSave = null;
  const hooks = { saved: null };
  const save = async (args) => {
    const result = sources.transaction(() => {
      if (failNextSave) { const error = failNextSave; failNextSave = null; throw error; }
      const blocks = new Set((args.canvas.blocks ?? []).map((block) => block.id));
      for (const panel of args.canvas.panels) validatePanel(panel, blocks, sources.list(user, scope));
      const saved = canvas.save(args);
      for (const hook of afterSave) hook();
      return saved;
    });
    hooks.saved?.();
    return result;
  };
  const widgets = registerWidgetCommands({ add: (name, f, r, fn) => commands.set(name, fn), canvas, save, voice: { note: () => {}, active: () => false },
    send: () => {}, sources, scope, host: { id: 'node-host', kind: 'host' }, user });
  afterSave.push(() => widgets.reconcile());
  const panels = () => canvas.read().panels.filter((panel) => panel.kind === 'widget');
  const rows = () => sources.entries('workspace.widgets');
  return { call: (name, args, principal) => commands.get(name)(args, principal), canvas, sources, panels, rows, hooks, failSave: (error) => { failNextSave = error; } };
}

test('a successful create reports the panel id, and the widget and its live state exist exactly once', async (t) => {
  const w = workspace(t);
  const made = await w.call('widget.create', { title: 'Workspace index', spec: index, pinned: true });
  assert.equal(made.created, true);
  assert.match(made.panelId, /^panel\.widget\./);
  assert.deepEqual(w.panels().map((panel) => panel.id), [made.panelId]);
  assert.deepEqual(w.rows().map((row) => row.id), [made.panelId]);
  assert.equal((await w.call('widget.read', { panelId: made.panelId })).title, 'Workspace index');
});

test('a widget made with a place is a block of the page there, where what is in its way makes way; with none it goes where there is room', async (t) => {
  const w = workspace(t);
  const made = await w.call('widget.create', { title: 'Workspace index', spec: index, place: { x: 0, y: -0.25, width: 0.4 } });
  const nodeOf = (id) => w.canvas.read().nodes.find((node) => node.id === id);
  assert.deepEqual(w.panels().find((panel) => panel.id === made.panelId).placement, { kind: 'page' });
  assert.deepEqual([nodeOf(made.panelId).x, nodeOf(made.panelId).y, nodeOf(made.panelId).width], [0, -0.25, 0.4]);
  assert.deepEqual(made.rect, { x: 0, y: -0.25, width: 0.4, height: 0.25 });
  await assert.rejects(w.call('widget.create', { title: 'Too wide', spec: index, place: { x: 0.3, y: 0, width: 0.5 } }), /reach past the right edge/);
  await assert.rejects(w.call('widget.create', { title: 'Hundredths', spec: index, place: { x: 50, y: 25 } }), /x is from -0.5 to 0.5/);
  assert.equal(w.panels().length, 1, 'refused: nothing made');
  // Another view of it, over the first: the first makes way. (The window's New ▸ Widget gives x and y alone.)
  const again = await w.call('widget.mount', { panelId: made.panelId, place: { x: 0.05, y: -0.2 } });
  assert.deepEqual(again.madeWay.map((item) => item.id), [made.panelId]);
  assert.equal(require('../canvas/blocks/nodes.mjs').pageRefusal(w.canvas.read().nodes), '');
  // With no place: where there is room on the page showing.
  const plain = await w.call('widget.create', { title: 'Where there is room', spec: index });
  assert.equal(nodeOf(plain.panelId).page, w.canvas.read().pageId);
  // Pinned: over every page, at a place it is given at once.
  const pinned = await w.call('widget.create', { title: 'Pinned', spec: index, pinned: true });
  assert.equal(w.panels().find((panel) => panel.id === pinned.panelId).placement.kind, 'workspace');
  assert.equal(nodeOf(pinned.panelId), undefined);
});

test('an invalid spec leaves the canvas and the live state untouched', async (t) => {
  const w = workspace(t);
  const before = w.canvas.read().revision;
  await assert.rejects(w.call('widget.create', { title: 'Bad', spec: { elements: [{ kind: 'slider', key: 'x' }] } }), /unknown kind "slider"\. Kinds: .*buttons go in an actions element/);
  await assert.rejects(w.call('widget.create', { title: 'Bad', spec: { elements: [{ kind: 'select', key: 's', label: 'S', options: [{ label: 'no id or value' , id: '9bad' }] }] } }), /invalid option .*give each one an id/);
  await assert.rejects(w.call('widget.create', { title: 'Bad', spec: { elements: [] } }), /1 to 40 elements/);
  await assert.rejects(w.call('widget.create', { title: 'x'.repeat(300), spec: index }), /title is too long/);
  assert.equal(w.canvas.read().revision, before, 'no document revision');
  assert.deepEqual(w.panels(), []);
  assert.deepEqual(w.rows(), []);
});

test('retrying a create makes at most one widget, with or without an id', async (t) => {
  const w = workspace(t);
  const first = await w.call('widget.create', { title: 'Workspace index', spec: index, panelId: 'panel.widget.index' });
  const again = await w.call('widget.create', { title: 'Workspace index', spec: index, panelId: 'panel.widget.index' });
  assert.deepEqual([first.created, again.created, again.existing, again.panelId], [true, false, true, 'panel.widget.index']);
  await assert.rejects(w.call('widget.create', { title: 'Something else', spec: index, panelId: 'panel.widget.index' }), /already exists with a different title or spec\. Nothing was created/);
  const anonymous = await w.call('widget.create', { title: 'Notes', spec: index });
  const repeat = await w.call('widget.create', { title: 'Notes', spec: index });
  assert.equal(repeat.panelId, anonymous.panelId, 'the same request sent twice');
  assert.equal(repeat.created, false);
  assert.equal(w.panels().length, 2);
  assert.equal(w.rows().length, 2);
  assert.notEqual((await w.call('widget.create', { title: 'Notes (second)', spec: index })).panelId, anonymous.panelId, 'a different widget is still created');
});

test('when the save fails nothing exists and a retry creates it once; a failure after the save still reports the widget', async (t) => {
  const w = workspace(t);
  w.failSave(Error('disk is full'));
  await assert.rejects(w.call('widget.create', { title: 'Workspace index', spec: index, panelId: 'panel.widget.index' }), /disk is full/);
  assert.deepEqual(w.panels(), [], 'an error means it was not created');
  assert.equal((await w.call('widget.create', { title: 'Workspace index', spec: index, panelId: 'panel.widget.index' })).created, true);
  assert.equal(w.panels().length, 1);

  // The document is saved, then the live state turns out to be missing and cannot be written:
  // still a created widget, with a warning.
  const realApply = w.sources.apply.bind(w.sources);
  const realEntries = w.sources.entries.bind(w.sources);
  w.hooks.saved = () => {
    w.sources.entries = (id) => realEntries(id).filter((row) => row.id !== 'panel.widget.late');
    w.sources.apply = () => { throw Error('Change disagrees with current source state'); };
  };
  const late = await w.call('widget.create', { title: 'Late', spec: index, panelId: 'panel.widget.late' });
  w.hooks.saved = null;
  w.sources.entries = realEntries;
  w.sources.apply = realApply;
  assert.equal(late.created, true);
  assert.equal(late.panelId, 'panel.widget.late');
  assert.match(late.warning, /was created, but its live state could not be set up: Change disagrees/);
  assert.equal(w.panels().filter((panel) => panel.id === 'panel.widget.late').length, 1);
});

test('common ways of writing buttons and options are accepted', async (t) => {
  const w = workspace(t);
  const spec = normalizeSpec({ elements: [
    { kind: 'select', key: 'page', label: 'Page', options: ['Roadmap', '2 Parking lot'], value: 'Roadmap' },
    { kind: 'choice', key: 'heading', options: [{ value: 'intro', label: 'Introduction' }, { value: 12, text: 'Twelve' }] },
    { kind: 'button', id: 'open', label: 'Open page', primary: true },
    { kind: 'button', id: 'jump', label: 'Jump to heading' },
    { kind: 'text', text: 'between' },
    { kind: 'button', value: 'refresh', label: 'Refresh' },
  ] });
  assert.deepEqual(spec.elements[0].options, [{ id: 'Roadmap', label: 'Roadmap' }, { id: 'option-2-2-Parking-lot', label: '2 Parking lot' }]);
  assert.equal(spec.elements[0].value, 'Roadmap');
  assert.deepEqual(spec.elements[1].options, [{ id: 'intro', label: 'Introduction' }, { id: 'option-2-12', label: 'Twelve' }]);
  assert.deepEqual(spec.elements.map((element) => element.kind), ['select', 'choice', 'actions', 'text', 'actions']);
  assert.deepEqual(spec.elements[2].buttons, [{ id: 'open', label: 'Open page', primary: true }, { id: 'jump', label: 'Jump to heading' }]);
  assert.deepEqual(spec.elements[4].buttons, [{ id: 'refresh', label: 'Refresh' }]);
  const made = await w.call('widget.create', { title: 'Index', spec: { elements: [{ kind: 'select', key: 'page', label: 'Page', options: ['Roadmap'] }, { kind: 'button', id: 'open', label: 'Open' }] } });
  assert.equal(made.created, true);
  assert.equal(w.panels()[0].config.spec.elements[1].kind, 'actions', 'stored in the one shape the widget uses');
});

test('a widget in another chapter is refused by name instead of being changed in a copy that is never saved', async (t) => {
  const w = workspace(t);
  const made = await w.call('widget.create', { title: 'Index', spec: index }, user);
  // The same widget as another chapter holds it: known to the book, absent from the open document.
  const elsewhere = { ...structuredClone(w.panels()[0]), id: 'panel.widget.elsewhere' };
  w.canvas.panels = () => [...w.canvas.read().panels, elsewhere];
  assert.equal((await w.call('widget.read', { panelId: elsewhere.id }, user)).panelId, elsewhere.id, 'it can still be read');
  await assert.rejects(w.call('widget.replace', { panelId: elsewhere.id, title: 'Renamed' }, user), { code: 'WIDGET_IN_OTHER_CHAPTER' });
  await assert.rejects(w.call('widget.close', { panelId: elsewhere.id }, user), { code: 'WIDGET_IN_OTHER_CHAPTER' });
  assert.equal(elsewhere.config.title, 'Index', 'nothing was changed');
  assert.equal((await w.call('widget.replace', { panelId: made.panelId, title: 'Renamed' }, user)).title, 'Renamed', 'a widget of the open chapter still changes');
});

test('a widget acts for whoever wrote its spec: an outside client by its id, and a new spec re-stamps it', async (t) => {
  const w = workspace(t);
  const client = { id: 'client:c1', kind: 'client', clientId: 'c1' };
  const made = await w.call('widget.create', { title: 'Shared', spec: index }, client);
  assert.deepEqual({ by: w.panels()[0].config.by, clientId: w.panels()[0].config.clientId }, { by: 'client', clientId: 'c1' });
  // The voice writes a new spec: the widget is now the voice's, not the client's.
  await w.call('widget.replace', { panelId: made.panelId, spec: { elements: [{ kind: 'text', text: 'rewritten' }] } }, { id: 'voice', kind: 'voice' });
  assert.deepEqual({ by: w.panels()[0].config.by, clientId: w.panels()[0].config.clientId }, { by: 'voice', clientId: undefined });
  // A title alone changes nobody's authorship.
  await w.call('widget.replace', { panelId: made.panelId, title: 'Renamed' }, client);
  assert.equal(w.panels()[0].config.by, 'voice');
});
