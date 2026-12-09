const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { LiveSources } = require('../sources/store.js');
const { Commands } = require('./commands.cjs');
const { createAccess, registerAccess } = require('./access.cjs');
const { registerSourceWatch } = require('../agents/voice/source-watch.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };
const shape = { fields: { item: { required: ['label'], optional: [] } }, validateEntry: (entry) => typeof entry.label === 'string' };

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-access-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const commands = new Commands();
  const add = (...args) => commands.add(...args);
  const notes = [];
  let active = true;
  const voice = { active: () => active, note: (text) => notes.push(text) };
  const watching = registerSourceWatch({ add, sources, user, scope, voice, delayMs: 5 });
  t.after(() => watching.close());
  add('sources.snapshot', {}, [], () => ({}));
  add('canvas.write', {}, [], () => ({}));
  add('secret.thing', {}, [], () => ({}));
  const denied = (why) => ({ permitted: false, why });
  const access = createAccess({
    commands,
    listSources: () => sources.list(user, scope),
    sourceWarnings: () => ({ 'workspace.good': 'CI runs could not be read: gh missing' }),
    profiles: {
      voice: () => ({ description: 'voice', tools: { write_canvas: 'canvas.write', read_source: 'sources.snapshot', watch_source: 'sources.watch', gone_tool: 'not.registered' },
        files: { read: { permitted: true, scope: '/w' }, create: { permitted: true, scope: '/w' }, edit: { permitted: true, scope: '/w' } },
        commands: { permitted: true, scope: '/w' }, network: denied('none') }),
      worker: () => ({ description: 'worker', tools: { 'canvas.write': 'canvas.write' },
        files: { read: denied('sandbox'), create: denied('sandbox'), edit: denied('sandbox') }, commands: denied('sandbox'), network: denied('sandbox') }),
      client: () => ({ description: 'client', tools: {}, files: {}, commands: denied('none'), network: denied('none') }),
    },
  });
  registerAccess({ add, access });
  const owner = { id: 'local-owner', grants: new Set(commands.handlers.keys()) };
  return { sources, commands, access, notes, owner, setActive: (value) => { active = value; } };
}

test('the report says per agent which tools, files, commands and sources it can use, and why a source is failing', async (t) => {
  const { sources, commands, owner } = setup(t);
  const good = sources.registerSource({ id: 'workspace.good', scope, schemaId: 'item/v1', ...shape });
  sources.registerSource({ id: 'workspace.broken', scope, schemaId: 'item/v1', ...shape, intervalMs: 3_600_000,
    fetch: async () => { throw Error('fatal: not a git repository'); } });
  sources.apply('workspace.good', { batchId: 'b1', changes: [{ op: 'add', entry: { id: 'a', kind: 'item', label: 'A' } }] });
  await sleep(30);
  const voice = await commands.call('access.report', { agent: 'voice' }, owner);
  assert.deepEqual(voice.tools.find((tool) => tool.tool === 'write_canvas'), { tool: 'write_canvas', operation: 'canvas.write', available: true, permitted: true });
  assert.equal(voice.tools.find((tool) => tool.tool === 'gone_tool').available, false, 'a granted tool that is not registered is unavailable');
  assert(voice.notPermitted.includes('secret.thing'));
  assert.equal(voice.files.create.permitted, true);
  assert.equal(voice.canvas.write, true);
  const broken = voice.sources.find((source) => source.sourceId === 'workspace.broken');
  assert.equal(broken.status, 'unavailable');
  assert.equal(broken.available, false);
  assert.match(broken.error, /not a git repository/);
  const ready = voice.sources.find((source) => source.sourceId === 'workspace.good');
  assert.deepEqual([ready.status, ready.available, ready.read, ready.subscribe], ['ready', true, true, true]);
  assert.match(ready.warning, /CI runs could not be read/);

  // A worker gets its own report whatever it asks for, and cannot subscribe.
  const worker = await commands.call('access.report', { agent: 'voice' }, { id: 'run-1', kind: 'worker', grants: new Set(['access.report']) });
  assert.equal(worker.agent, 'worker');
  assert.equal(worker.files.read.permitted, false);
  assert.equal(worker.sources[0].subscribe, false);
  good();
});

test('failures name the operation and whether it is missing or not permitted', async (t) => {
  const { commands, owner } = setup(t);
  await assert.rejects(commands.call('nope.tool', {}, owner), /Unknown operation nope\.tool/);
  await assert.rejects(commands.call('secret.thing', {}, { id: 'run-7', grants: new Set(['canvas.write']) }), /No permission for secret\.thing \(caller run-7\)/);
  await assert.rejects(commands.call('sources.watch', {}, owner), /sources\.watch: Missing sourceId/);
  await assert.rejects(commands.call('sources.watch', { sourceId: 'workspace.none' }, owner), /Unknown source workspace\.none\. Registered sources: none/);
  await assert.rejects(commands.call('sources.unwatch', { sourceId: 'workspace.none' }, owner), /not being watched/);
});

test('a watched source delivers its changes to the voice as one signal note, and reports what was dropped', async (t) => {
  const { sources, commands, notes, owner, setActive } = setup(t);
  sources.registerSource({ id: 'workspace.feed', scope, schemaId: 'item/v1', ...shape });
  const made = await commands.call('sources.watch', { sourceId: 'workspace.feed' }, owner);
  assert.equal(made.subscribed, true);
  assert.equal(made.sourceId, 'workspace.feed');
  sources.apply('workspace.feed', { batchId: 'b1', changes: [{ op: 'add', entry: { id: 'a', kind: 'item', label: 'First' } }, { op: 'add', entry: { id: 'b', kind: 'item', label: 'Second' } }] });
  await sleep(40);
  assert.equal(notes.length, 1, 'a burst is one note');
  const signal = JSON.parse(notes[0].replace(/^ADAM_SIGNAL /, ''));
  assert.equal(signal.sourceId, 'workspace.feed');
  assert.deepEqual(signal.changes.filter((change) => change.op === 'add').map((change) => change.entry.label), ['First', 'Second']);
  setActive(false);
  sources.apply('workspace.feed', { batchId: 'b2', changes: [{ op: 'remove', entryId: 'a' }] });
  await sleep(40);
  assert.equal(notes.length, 1);
  const [watch] = await commands.call('sources.watches', {}, owner);
  assert.equal(watch.sourceId, 'workspace.feed');
  assert(watch.delivered >= 2 && watch.dropped >= 1);
  assert.deepEqual(await commands.call('sources.unwatch', { sourceId: 'workspace.feed' }, owner), { subscribed: false, sourceId: 'workspace.feed' });
});
