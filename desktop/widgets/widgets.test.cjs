const test = require('node:test');
const assert = require('node:assert/strict');
const { validateWidget, cleanValues, cleanPatch, describeResponse, registerWidgetCommands, RESPONDED } = require('./widgets.cjs');

const spec = {
  elements: [
    { kind: 'text', key: 'intro', text: 'Pick a plan' },
    { kind: 'field', key: 'name', label: 'Name', value: 'draft' },
    { kind: 'choice', key: 'plan', options: [{ id: 'a', label: 'Plan A' }, { id: 'b', label: 'Plan B' }] },
    { kind: 'checklist', key: 'todo', items: [{ id: 't1', label: 'Write', done: true }, { id: 't2', label: 'Review' }] },
    { kind: 'progress', key: 'index', value: 0.4, label: 'Indexing' },
    { kind: 'table', key: 'jobs', columns: ['Task', 'State'], rows: [['Index', 'running']] },
    { kind: 'actions', buttons: [{ id: 'go', label: 'Go', primary: true }, { id: 'later', label: 'Later' }] },
  ],
};

test('validateWidget accepts a full spec and rejects bad ones', () => {
  assert.deepEqual([...validateWidget(spec).keys()], ['intro', 'name', 'plan', 'todo', 'index', 'jobs']);
  assert.throws(() => validateWidget({ elements: [] }), /1 to 40/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'nope' }] }), /unknown kind/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'field', key: 'x', label: 'X' }, { kind: 'text', key: 'x', text: 'Y' }] }), /reuses/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'choice', key: 'c', options: [{ id: 'a', label: 'A' }], value: 'z' }] }), /not one of/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'table', columns: ['A'], rows: [['1', '2']] }] }), /does not match/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'progress', value: 2 }] }), /0 to 1/);
});

test('cleanValues keeps only values the spec can hold', () => {
  assert.deepEqual(cleanValues(spec, { name: 'x', plan: 'b', todo: ['t2', 'zzz'], bogus: 1 }), { name: 'x', plan: 'b', todo: ['t2'] });
  assert.deepEqual(cleanValues(spec, { plan: 'nope' }), {});
});

test('cleanPatch checks live updates against element keys and kinds', () => {
  const patch = cleanPatch(spec, { progress: { index: 0.9 }, rows: { jobs: [['Index', 'done'], ['Draft', 'running']] }, text: { intro: 'Done' }, status: 'ok', values: { plan: 'a' } });
  assert.deepEqual(patch, { values: { plan: 'a' }, progress: { index: 0.9 }, text: { intro: 'Done' }, rows: { jobs: [['Index', 'done'], ['Draft', 'running']] }, status: 'ok' });
  assert.throws(() => cleanPatch(spec, { progress: { name: 0.5 } }), /No progress element with key name/);
  assert.throws(() => cleanPatch(spec, { rows: { jobs: [['only one']] } }), /does not match/);
  assert.throws(() => cleanPatch(spec, { progress: { index: 3 } }), /Invalid progress/);
});

// A tiny stand-in for LiveSources: one projection, a signal log, synchronous batches.
function fixture() {
  let doc = { revision: 3, pageId: null, pages: [], nodes: [], blocks: [], panels: [] };
  const rows = new Map();
  const signals = [];
  const batches = [];
  const sources = {
    registerSource: (def) => { sources.def = def; },
    registerSignal: (type, validate) => { sources.validate = validate; },
    entries: () => [...rows.values()].map((e) => structuredClone(e)),
    apply: (_id, batch) => {
      batches.push(batch);
      for (const change of batch.changes) {
        if (change.op === 'remove') rows.delete(change.entryId);
        else { assert.ok(sources.def.validateEntry(change.entry), 'entry must validate'); rows.set(change.entry.id, structuredClone(change.entry)); }
      }
    },
    replace: () => { throw Error('replace is not used'); },
    publish: (actor, fact) => {
      assert.ok(sources.validate(fact), 'signal must validate');
      const event = { ...fact, eventId: 'e' + (signals.length + 1), utcTime: new Date().toISOString() };
      signals.push({ actor, fact, event });
      for (const sub of subscribers) if (!sub.selector.subject || sub.selector.subject.id === event.subject.id) sub.send({ kind: 'event', event: { ...event, cursor: 'c' + signals.length } });
    },
    transaction: (fn) => fn(),
    recent: (_actor, { selector, since }) => signals.map((s) => s.event).filter((e) => e.type === selector.types[0] &&
      (!selector.subject || selector.subject.id === e.subject.id) && Date.parse(e.utcTime) >= Date.parse(since)).reverse(),
    subscribe: (_actor, request, send) => { const sub = { selector: request.selector, send }; subscribers.add(sub); return () => subscribers.delete(sub); },
  };
  const subscribers = new Set();
  const commands = new Map();
  const notes = [];
  let conflicts = 0;
  const widgets = registerWidgetCommands({
    add: (name, fields, required, fn) => commands.set(name, fn),
    canvas: { read: () => structuredClone(doc) },
    save: async ({ baseRevision, canvas }) => {
      if (conflicts > 0) { conflicts--; throw Error('Revision conflict. Reload current canvas.'); }
      assert.equal(baseRevision, doc.revision);
      doc = { ...canvas, revision: baseRevision + 1 };
    },
    voice: { note: (text) => notes.push(text) },
    send: () => {},
    sources, scope: { workspaceId: 'workspace' }, host: { id: 'node-host', kind: 'host' },
  });
  return { call: (name, args, principal) => commands.get(name)(args, principal), notes, signals, batches, rows, widgets, subscribers,
    doc: () => doc, setDoc: (next) => { doc = next; }, conflict: (n) => { conflicts = n; } };
}

test('a widget has a document definition and a projection row', async () => {
  const f = fixture();
  const { panelId } = await f.call('widget.create', { title: 'Plans', spec, place: { x: 0, y: 0, width: 0.4 } });
  assert.match(panelId, /^panel\.widget\./);
  assert.deepEqual(f.doc().panels[0].placement, { kind: 'page' });
  assert.deepEqual(f.doc().nodes.map((node) => [node.id, node.type, node.x, node.y, node.width]), [[panelId, 'widget', 0, 0, 0.4]], 'a block of the page, with the panel\'s id');
  assert.deepEqual(Object.keys(f.doc().panels[0].config), ['title', 'spec', 'by'], 'no live state in the document, only what it is and who made it');
  const row = f.rows.get(panelId);
  assert.deepEqual(row.values, { name: 'draft', plan: null, todo: ['t1'] });
  assert.equal(row.title, 'Plans');
});

test('widget.set updates the projection without a document revision', async () => {
  const f = fixture();
  const { panelId } = await f.call('widget.create', { title: 'Plans', spec });
  const revision = f.doc().revision;
  f.call('widget.set', { panelId, progress: { index: 0.75 }, rows: { jobs: [['Index', 'done']] }, status: 'Indexing done' });
  assert.equal(f.doc().revision, revision);
  const row = f.rows.get(panelId);
  assert.equal(row.progress.index, 0.75);
  assert.deepEqual(row.rows.jobs, [['Index', 'done']]);
  assert.equal(row.status, 'Indexing done');
  assert.throws(() => f.call('widget.set', { panelId, progress: { nope: 1 } }), /No progress element/);
});

test('responses update values, commit a durable signal, and reach the voice agent', async () => {
  const f = fixture();
  const { panelId } = await f.call('widget.create', { title: 'Plans', spec });
  f.call('widget.respond', { panelId, action: 'change', values: { plan: 'a' } });
  assert.equal(f.signals.length, 0);
  assert.equal(f.notes.length, 0);
  f.call('widget.respond', { panelId, action: 'go', values: { name: 'final', todo: ['t1', 't2'] } });
  assert.equal(f.signals.length, 1);
  assert.equal(f.signals[0].fact.type, RESPONDED);
  assert.deepEqual(f.signals[0].fact.subject, { kind: 'panel', id: panelId });
  assert.deepEqual(f.signals[0].fact.payload.values, { name: 'final', plan: 'a', todo: ['t1', 't2'] });
  assert.match(f.notes[0], /pressed "Go"/);
  assert.match(f.notes[0], /Name: final; plan: Plan A; todo: Write, Review done/);
  const read = f.call('widget.read', { panelId });
  assert.equal(read.responses.length, 1);
  assert.equal(read.values.name, 'final');
});

test('definition edits retry on revision conflicts and keep live values', async () => {
  const f = fixture();
  const { panelId } = await f.call('widget.create', { title: 'Plans', spec });
  f.call('widget.set', { panelId, values: { name: 'kept' } });
  f.conflict(2);
  const updated = await f.call('widget.replace', { panelId, title: 'Plans v2', spec: { elements: [{ kind: 'field', key: 'name', label: 'Name' }, { kind: 'progress', value: 1 }] } });
  assert.equal(updated.title, 'Plans v2');
  assert.deepEqual(updated.values, { name: 'kept' });
  assert.equal(f.rows.get(panelId).title, 'Plans v2');
  f.conflict(5);
  await assert.rejects(f.call('widget.replace', { panelId, title: 'x' }), /conflict/);
});

test('close removes the row and reconcile follows the document', async () => {
  const f = fixture();
  const { panelId } = await f.call('widget.create', { title: 'Plans', spec });
  await f.call('widget.set', { panelId, status: 'Working' });
  assert.deepEqual(await f.call('widget.list', {}), [{ panelId, widgetId: panelId, title: 'Plans', status: 'Working' }]);
  assert.ok((await f.call('widget.read', { panelId })).spec.elements.length);
  await f.call('widget.close', { panelId });
  assert.equal(f.rows.size, 0);
  assert.throws(() => f.call('widget.read', { panelId }), /Unknown widget/);
  // A panel added by another path (the renderer saving the document) gets a row on reconcile; a removed one loses it.
  const doc = f.doc();
  doc.panels.push({ id: 'panel.widget.x', kind: 'widget', config: { title: 'X', spec }, placement: { kind: 'page' } });
  f.setDoc(doc);
  assert.equal(f.widgets.reconcile(), 1);
  assert.equal(f.rows.get('panel.widget.x').title, 'X');
  f.setDoc({ ...doc, panels: [] });
  assert.equal(f.widgets.reconcile(), 1);
  assert.equal(f.rows.size, 0);
  assert.equal(f.widgets.reconcile(), 0);
});

test('describeResponse names labels rather than ids', () => {
  const panel = { id: 'w', config: { title: 'T', spec } };
  const text = describeResponse(panel, 'later', { plan: 'b', todo: [] });
  assert.match(text, /pressed "Later"/);
  assert.match(text, /plan: Plan B; todo: nothing done/);
});

test('workers own their widgets and are capped', async () => {
  const f = fixture();
  const alice = { id: 'run-a', kind: 'worker', runId: 'run-a', parentRunId: null };
  const bob = { id: 'run-b', kind: 'worker', runId: 'run-b', parentRunId: 'run-a' };
  const carol = { id: 'run-c', kind: 'worker', runId: 'run-c', parentRunId: null };
  const { panelId } = await f.call('widget.create', { title: 'A', spec }, alice);
  assert.equal(f.doc().panels[0].config.runId, 'run-a');
  f.call('widget.set', { panelId, status: 'from the helper' }, bob);
  assert.throws(() => f.call('widget.set', { panelId, status: 'x' }, carol), /another assignment/);
  await assert.rejects(f.call('widget.close', { panelId }, carol), /another assignment/);
  f.call('widget.set', { panelId, status: 'owner is fine' }, { id: 'local-owner', kind: 'user' });
  await f.call('widget.create', { title: 'A2', spec }, alice);
  await f.call('widget.create', { title: 'A3', spec }, alice);
  await assert.rejects(f.call('widget.create', { title: 'A4', spec }, alice), /already has 3 widgets/);
  await f.call('widget.close', { panelId }, bob);
  assert.equal(f.rows.size, 2);
});

test('widget.await returns an earlier response via since, or the next live one, or times out', async () => {
  const f = fixture();
  const created = await f.call('widget.create', { title: 'Q', spec });
  const { panelId } = created;
  // nothing yet: a short live wait times out and releases its subscription
  const empty = await f.call('widget.await', { panelId, timeoutMs: 100 });
  assert.deepEqual(empty, { response: null, timedOut: true });
  assert.equal(f.subscribers.size, 0);
  // a response that lands while waiting resolves the wait
  const waiting = f.call('widget.await', { panelId, timeoutMs: 5000 });
  f.call('widget.respond', { panelId, action: 'go', values: { name: 'x' } });
  const live = await waiting;
  assert.equal(live.timedOut, false);
  assert.equal(live.response.panelId, panelId);
  assert.equal(live.response.action, 'go');
  assert.equal(live.response.values.name, 'x');
  assert.equal(f.subscribers.size, 0);
  // the same response is found again through since
  const again = await f.call('widget.await', { panelId, since: created.createdAt, timeoutMs: 100 });
  assert.equal(again.response.eventId, live.response.eventId);
  // workers only see their own widgets
  const alice = { id: 'run-a', kind: 'worker', runId: 'run-a', parentRunId: null };
  const bob = { id: 'run-b', kind: 'worker', runId: 'run-b', parentRunId: null };
  const own = await f.call('widget.create', { title: 'Mine', spec }, alice);
  await assert.rejects(Promise.resolve().then(() => f.call('widget.await', { panelId: own.panelId, timeoutMs: 100 }, bob)), /another assignment/);
  const anyOfBobs = f.call('widget.await', { timeoutMs: 300 }, bob);
  f.call('widget.respond', { panelId: own.panelId, action: 'go', values: {} });
  assert.deepEqual(await anyOfBobs, { response: null, timedOut: true }, 'another run\'s response is invisible');
  const anyOfAlices = await f.call('widget.await', { since: own.createdAt, timeoutMs: 100 }, alice);
  assert.equal(anyOfAlices.response.panelId, own.panelId);
});

test('bindings and html elements are validated against the source catalog', () => {
  const catalog = [{ id: 'workspace.processes', fields: { process: { required: ['label', 'runState'], optional: ['cleanup'] } } }];
  const bound = { elements: [
    { kind: 'table', key: 'jobs', columns: ['Job', 'State'], bind: { sourceId: 'workspace.processes', fields: ['label', 'runState'], where: [{ field: 'runState', equals: 'running' }], order: [{ field: 'label' }] } },
    { kind: 'checklist', key: 'done', bind: { sourceId: 'workspace.processes', fields: ['label'], entryKinds: ['process'] } },
    { kind: 'html', html: '<svg viewBox="0 0 10 10"><circle r="5" cx="5" cy="5"/></svg>', height: 120 },
  ] };
  assert.deepEqual([...validateWidget(bound, catalog).keys()], ['jobs', 'done']);
  assert.doesNotThrow(() => validateWidget(bound), 'without a catalog, binding shape is checked only');
  assert.throws(() => validateWidget({ elements: [{ kind: 'table', columns: ['A'], bind: { sourceId: 'nope', fields: ['x'] } }] }, catalog), /unknown source nope/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'table', columns: ['A'], bind: { sourceId: 'workspace.processes', fields: ['secret'] } }] }, catalog), /unknown source field secret/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'table', columns: ['A', 'B'], bind: { sourceId: 'workspace.processes', fields: ['label'] } }] }, catalog), /one field per column/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'table', columns: ['A'], rows: [['x']], bind: { sourceId: 'workspace.processes', fields: ['label'] } }] }, catalog), /cannot also list rows/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'checklist', key: 'c', bind: { sourceId: 'workspace.processes', fields: ['label', 'runState'] } }] }, catalog), /exactly one label field/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'table', columns: ['A'], bind: { sourceId: 'workspace.processes', fields: ['label'], entryKinds: ['ghost'] } }] }, catalog), /unknown entry kind/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'html', html: '' }] }), /needs html/);
  assert.throws(() => validateWidget({ elements: [{ kind: 'html', html: '<b>x</b>', height: 5 }] }), /height must be/);
  assert.throws(() => cleanPatch(bound, { rows: { jobs: [['a', 'b']] } }), /bound to a source/);
  assert.deepEqual(cleanValues(bound, { done: ['run-1', 'run-2', 7] }), { done: ['run-1', 'run-2'] });
});
