// Widget methods and event bindings, against the real canvas store and live sources.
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
const { registerCanvasWrite } = require('../canvas/editing/canvas-write.cjs');
const { fill } = require('../value-template.cjs');
// What this test's author may call, as the workspace would say for a real one.
const CALLS = ['canvas.goto', 'page.new', 'page.show', 'canvas.write', 'widget.set', 'widget.read'];
const styles = require('../ui/style-classes.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-widget-actions-'));
  const sources = new LiveSources(path.join(dir, 'workspace.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const canvas = new Canvas(sources.db);
  const commands = new Commands();
  const add = (...args) => commands.add(...args);
  const owner = { id: 'local-owner', grants: new Set() };
  const call = (name, args = {}) => commands.call(name, args, owner);
  const afterSave = [];
  const effects = [];
  const save = async (args) => sources.transaction(() => {
    const blocks = new Set((args.canvas.blocks ?? []).map((block) => block.id));
    for (const panel of args.canvas.panels) validatePanel(panel, blocks, sources.list(user, scope));
    const saved = canvas.save(args);
    for (const hook of afterSave) hook();
    return saved;
  });
  const asked = [];
  const types = new Map();
  // The pages the window reports, as the block each begins with; none reported: one page.
  const report = [];
  const geometry = () => ({ pages: report });
  const widgets = registerWidgetCommands({ add, canvas, save, geometry, voice: { note: async () => true, active: () => false }, send: () => {}, sources, scope, host: { id: 'node-host', kind: 'host' }, user, types,
    grantsFor: () => new Set(CALLS),
    runAction: (name, args, panel) => { asked.push([name, args, panel.id]); return commands.call(name, args, { id: 'widget:' + panel.id, kind: 'widget', grants: new Set(CALLS) }); } });
  afterSave.push(() => widgets.reconcile());
  registerCanvasWrite({ add, canvas, save, geometry, effect: (element, action) => effects.push([element, action]) });
  owner.grants = new Set(commands.handlers.keys());
  const showing = async () => (await call('page.list')).find((page) => page.current)?.number;
  return { call, canvas, effects, asked, types, report, showing };
}

test('an index widget opens pages and jumps to headings by itself, through bound methods and built-in actions', async (t) => {
  const w = workspace(t);
  await w.call('canvas.write', { markdown: '# Roadmap\n\nFirst page text.' });
  await w.call('page.new');
  const written = await w.call('canvas.write', { markdown: '# Parking lot\n\n## Later\n\nSecond page text.' });
  const doc = w.canvas.read();
  const laterId = doc.blocks.find((block) => block.kind === 'heading2').id;
  assert(written.blockIds.includes(laterId));
  // The window shows the chapter on two pages: the second begins with "Parking lot".
  w.report.push({ first: doc.blocks[0].id }, { first: written.blockIds[0] });
  const made = await w.call('widget.create', { title: 'Index', pinned: true, panelId: 'panel.widget.index', spec: {
    methods: { go: [{ call: 'canvas.goto', args: { page: '$item.data.page', blockId: '$item.data.blockId' } }, { set: { status: 'Opened {{item.label}}' } }] },
    elements: [
      { kind: 'list', label: 'Pages', class: 'h-left', on: { click: 'go' }, items: [
        { id: 'p1', label: 'Roadmap', data: { page: 1 } },
        { id: 'p2', label: 'Parking lot', data: { page: 2 } },
        { id: 'p2-later', label: 'Later', indent: 1, class: 'h-quiet', data: { blockId: laterId } }] },
      { kind: 'button', id: 'new', label: 'New page', on: { click: { call: 'page.new' } } },
      { kind: 'button', id: 'tell', label: 'Tell the assistant' },
    ] } });
  assert.equal(made.created, true);

  // A page title: opens that page.
  assert.equal(await w.showing(), 2);
  const opened = await w.call('widget.invoke', { panelId: made.panelId, element: 0, event: 'click', itemId: 'p1' });
  assert.deepEqual(opened, { ran: 2, steps: [{ step: 1, call: 'canvas.goto' }, { step: 2, set: true }] });
  assert.equal(await w.showing(), 1);
  assert.deepEqual(w.asked.at(-1), ['canvas.goto', { page: 1 }, 'panel.widget.index'], 'an argument the item does not have is left out');
  assert.equal((await w.call('widget.read', { panelId: made.panelId })).status, 'Opened Roadmap', 'the method wrote to its own widget state');

  // A heading: opens its page and scrolls to the block.
  await w.call('widget.invoke', { panelId: made.panelId, element: 0, event: 'click', itemId: 'p2-later' });
  assert.equal(await w.showing(), 2);
  assert.deepEqual(w.effects.at(-1), [{ kind: 'block', id: laterId }, 'highlight']);

  // A button bound straight to a built-in action; an unbound one has nothing to invoke.
  const before = (await w.call('page.list')).length;
  await w.call('widget.invoke', { panelId: made.panelId, element: 1, event: 'click', itemId: 'new' });
  assert.ok(w.canvas.read().blocks.at(-1).canvas, 'the window is on a fresh page: a new canvas');
  assert.equal(await w.showing(), before + 1);
  await assert.rejects(w.call('widget.invoke', { panelId: made.panelId, element: 1, event: 'click', itemId: 'tell' }), /nothing is bound to click/);
  await assert.rejects(w.call('widget.invoke', { panelId: made.panelId, element: 0, event: 'click', itemId: 'gone' }), /has no item gone/);
});

test('a failing step names the method, the step and the action; bad bindings are refused when the widget is made', async (t) => {
  const w = workspace(t);
  const made = await w.call('widget.create', { title: 'Broken', spec: { methods: { jump: [{ call: 'canvas.goto', args: { blockId: '$item.data.blockId' } }] },
    elements: [{ kind: 'list', on: { click: 'jump' }, items: [{ id: 'x', label: 'Nowhere', data: { blockId: 'no-such-block' } }] }] } });
  await assert.rejects(w.call('widget.invoke', { panelId: made.panelId, element: 0, event: 'click', itemId: 'x' }), /Widget method jump step 1 \(canvas\.goto\) failed: Unknown block no-such-block/);
  const spec = (extra) => ({ title: 'Bad', spec: { elements: [{ kind: 'text', text: 'x', ...extra }], ...(extra.methods ? { methods: extra.methods } : {}) } });
  await assert.rejects(w.call('widget.create', spec({ on: { click: 'missing' } })), /bound to the method missing, which the widget does not define/);
  await assert.rejects(w.call('widget.create', spec({ on: { hover: { call: 'page.new' } } })), /unknown event hover\. Events: click, change/);
  await assert.rejects(w.call('widget.create', spec({ on: { click: { call: 'shell.run', args: { command: 'rm -rf /' } } } })), /calls "shell\.run", which is not among the tools of this widget's author\. Available: canvas\.goto/);
  await assert.rejects(w.call('widget.create', spec({ on: { click: { call: 'page.new', set: {} } } })), /exactly one of call, set or report/);
  await assert.rejects(w.call('widget.create', spec({ class: 'h-title made-up' })), /unknown class made-up\. Shared classes: .*h-title/);
  assert.equal(w.canvas.read().panels.filter((panel) => panel.config.title === 'Bad').length, 0);
});

test('a widget type lends its methods; a widget means itself unless it names another', async (t) => {
  const w = workspace(t);
  await w.call('widget.define', { type: 'navigator', methods: { go: [{ call: 'canvas.goto', args: { page: '$item.data.page' } }],
    mark: [{ call: 'widget.set', args: { status: 'seen {{item.id}}' } }, { call: 'widget.set', args: { panelId: 'panel.widget.other', status: 'told by {{widget.title}}' } }] } });
  const other = await w.call('widget.create', { title: 'Other', panelId: 'panel.widget.other', spec: { elements: [{ kind: 'text', text: 'a second widget' }] } });
  const made = await w.call('widget.create', { title: 'Typed', spec: { type: 'navigator', elements: [{ kind: 'list', on: { click: 'mark' }, items: [{ id: 'a', label: 'A' }] }] } });
  await w.call('widget.invoke', { panelId: made.panelId, element: 0, event: 'click', itemId: 'a' });
  assert.equal((await w.call('widget.read', { panelId: made.panelId })).status, 'seen a', 'without a panelId, widget.set is about the widget itself');
  assert.equal((await w.call('widget.read', { panelId: other.panelId })).status, 'told by Typed', 'it can update another widget its author could');
  assert.deepEqual((await w.call('widget.actions')).types, [{ type: 'navigator', methods: ['go', 'mark'] }]);
  await assert.rejects(w.call('widget.create', { title: 'T', spec: { type: 'nope', elements: [{ kind: 'text', text: 'x' }] } }), /Unknown widget type "nope"\. Types: navigator/);
  assert.deepEqual(fill({ a: '$item.id', b: 'n={{item.n}}', c: ['$state.k'] }, { item: { id: 7, n: 2 }, state: { k: true } }), { a: 7, b: 'n=2', c: [true] });
});

test('every shared class is documented and defined in the stylesheet agents are shown', async (t) => {
  const w = workspace(t);
  const { css, classes } = styles.shared();
  assert(classes.length >= 30);
  for (const { name, purpose } of classes) {
    assert(new RegExp('\\.' + name + '\\b[^{]*\\{').test(css), name + ' has no rule');
    assert(purpose.length > 8, name + ' has no purpose');
  }
  assert.deepEqual((await w.call('widget.classes')).map((entry) => entry.name), classes.map((entry) => entry.name));
  for (const needed of ['h-title', 'h-label', 'h-stack', 'h-indent-1', 'h-left', 'h-nav', 'h-nav-item', 'h-link', 'is-active', 'is-disabled'])
    assert(classes.some((entry) => entry.name === needed), needed);
});

test('a scripted widget calls the workspace with its author\'s tools, and nothing more', async (t) => {
  const w = workspace(t);
  const made = await w.call('widget.create', { title: 'Scripted', spec: { elements: [{ kind: 'html', html: '<ul id="pages"></ul>', script: 'const pages = await adam.call("page.list"); root.textContent = pages.length;' }] } });
  assert.equal(w.canvas.read().panels[0].config.by, 'owner', 'the author is recorded with the widget');
  const before = (await w.call('page.list')).length;
  assert.equal((await w.call('widget.call', { panelId: made.panelId, name: 'page.new', args: {} })).number, before + 1);
  await w.call('widget.call', { panelId: made.panelId, name: 'widget.set', args: { status: 'ready' } });
  assert.equal((await w.call('widget.read', { panelId: made.panelId })).status, 'ready', 'its own state by default');
  await assert.rejects(w.call('widget.call', { panelId: made.panelId, name: 'widget.define', args: { type: 'x', methods: {} } }), /No permission for widget\.define \(caller widget:/);
  const plain = await w.call('widget.create', { title: 'Plain', spec: { elements: [{ kind: 'text', text: 'no script' }] } });
  await assert.rejects(w.call('widget.call', { panelId: plain.panelId, name: 'page.new', args: {} }), /has no script/);
  await assert.rejects(w.call('widget.create', { title: 'Bad', spec: { elements: [{ kind: 'html', html: '<p>x</p>', script: 7 }] } }), /script must be JavaScript/);
});

test('the frame for a scripted element carries the script, the bridge and a policy of its own', () => {
  const { serve, frameDocument, CSP } = require('./widget-frame.cjs');
  const doc = { panels: [{ id: 'panel.widget.x', kind: 'widget', config: { title: 'X', spec: { elements: [
    { kind: 'text', text: 'plain' },
    { kind: 'html', html: '<p id="out"></p>', script: 'out.textContent = "</script><script>alert(1)"; await adam.call("page.list");' }] } } }] };
  const served = serve('adam-widget://frame/panel.widget.x/1', () => doc);
  assert.equal(served.status, 200);
  assert.equal(served.headers['content-security-policy'], CSP);
  assert.match(CSP, /default-src 'none'/, 'no network from a widget frame');
  assert.match(served.body, /<div id="root"><p id="out"><\/p><\/div>/);
  assert.match(served.body, /window, 'adam'/, 'the bridge defines adam');
  assert.match(served.body, /\(async function \(adam, root, libraries\) \{/);
  assert.equal(served.body.match(/<script>/g).length, 2, 'text in the author\'s script cannot open or close a script element');
  assert(served.body.includes('.h-nav-item'), 'the shared classes are available in the frame');
  assert.equal(serve('adam-widget://frame/panel.widget.x/0', () => doc).status, 404, 'an element without a script has no frame');
  assert.equal(serve('adam-widget://frame/panel.widget.nope/1', () => doc).status, 404);
  assert.match(frameDocument({ panelId: 'p', html: '', script: '1' }), /"p"\)<\/script>/);
});
