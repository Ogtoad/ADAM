const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { LiveSources } = require('./store.js');
const { Scheduler, compileCron } = require('../schedules.js');
const { installWorkspaceSources, parseFeed } = require('./connectors/adapters.js');

const actor = { kind: 'host', id: 'test' };
const scope = { workspaceId: 'test' };
const config = { authorize: () => true, validateTarget: () => true };
const definition = { id: 'test.feed', scope, schemaId: 'test/v1', fields: {},
  validateEntry: (entry) => typeof entry.label === 'string' };
const row = (label) => ({ id: 'entry', kind: 'item', label });
const selector = { scope, sourceIds: [definition.id], types: ['source.entry.changed'] };
const subscription = { selector, projectionSourceIds: [definition.id], start: { mode: 'snapshot' } };
const changes = (messages) => messages.filter((message) => message.kind === 'event')
  .map((message) => message.event.payload.entry?.label ?? message.event.payload.op);

async function until(condition) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (condition()) return;
    await delay(10);
  }
  assert.fail('Condition did not become true');
}

test('atomic projection, idempotent batch and scoped cursor survive restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'adam-live-'));
  try {
    const path = join(dir, 'journal.sqlite');
    const live = new LiveSources(path, config);
    live.registerSource(definition);
    live.replace(definition.id, { batchId: 'before', entries: [row('first')] });
    const first = [];
    const unsubscribe = live.subscribe(actor, subscription, (message) => first.push(message));
    assert.deepEqual(first[0].projections, { 'test.feed': [row('first')] });
    unsubscribe();
    const changed = { batchId: 'after', changes: [{ op: 'update', entry: row('second') }] };
    assert.equal(live.apply(definition.id, changed), live.apply(definition.id, changed));
    assert.throws(() => live.apply(definition.id, { ...changed, changes: [] }), /different input/);
    assert.throws(() => live.apply(definition.id, { batchId: 'invalid', changes: [
      { op: 'update', entry: row('discard') }, { op: 'remove', entryId: 'missing' },
    ] }), /current source state/);
    live.close();

    const resumed = new LiveSources(path, config);
    try {
      resumed.registerSource(definition);
      const request = { ...subscription, start: { mode: 'resume', after: first[0].cursor } };
      const messages = [];
      resumed.subscribe(actor, request, (message) => messages.push(message));
      assert.deepEqual(changes(messages), ['second']);
      assert.equal(messages.at(-1).kind, 'checkpoint');
      const other = [];
      resumed.subscribe({ ...actor, id: 'other' }, request, (message) => other.push(message));
      assert.equal(other[0].kind, 'reset');
      assert.deepEqual(other[0].projections[definition.id], [row('second')]);
      assert.equal(resumed.recent(actor, { selector, text: 'discard' }).length, 0);
    } finally {
      resumed.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('two subscribers share polling, stale state preserves rows and reconnect replays changes', async () => {
  const live = new LiveSources(':memory:', config);
  let active = 0;
  let polls = 0;
  let release;
  const waitForRetry = new Promise((resolve) => { release = resolve; });
  try {
    live.registerSource({ ...definition, intervalMs: 10, async fetch() {
      active += 1;
      assert.equal(active, 1);
      try {
        polls += 1;
        if (polls === 2) throw Object.assign(new Error('provider limited'), { retryAfterMs: 25 });
        if (polls === 3) await waitForRetry;
        return [row(polls === 1 ? 'first' : 'second')];
      } finally {
        active -= 1;
      }
    } });
    await until(() => live.status(definition.id) === 'ready');
    const first = [];
    const second = [];
    const stop = live.subscribe(actor, subscription, (message) => first.push(message));
    live.subscribe(actor, subscription, (message) => second.push(message));
    stop();
    await until(() => live.status(definition.id) === 'stale');
    assert.deepEqual(live.entries(definition.id), [row('first')]);
    release();
    await until(() => live.status(definition.id) === 'ready' && polls >= 3);
    const reconnect = [];
    live.subscribe(actor, { ...subscription, start: { mode: 'resume', after: first[0].cursor } },
      (message) => reconnect.push(message));
    assert.deepEqual(changes(second), ['second']);
    assert.deepEqual(changes(reconnect), ['second']);
  } finally {
    live.close();
  }
});

test('a push source runs under its registration lifetime', async t => {
  const cancel = require('../runtime/cancel.cjs');
  const live = new LiveSources(':memory:', config);
  t.after(() => live.close());
  const started = Promise.withResolvers();
  const stop = await cancel.within(new AbortController().signal, 'connect', () =>
    live.registerSource({ ...definition, start(sink) {
      started.resolve({ sink, commandScope: cancel.current() });
    } }));
  const { sink, commandScope } = await started.promise;
  assert.equal(commandScope, undefined);
  assert.equal(sink.signal.aborted, false);
  stop();
  assert.equal(sink.signal.aborted, true);
  assert.throws(() => sink.replace({ batchId: 'late', entries: [] }), /unavailable/);
});

test('access revocation stops delivery and effect acknowledgement stays live-only', async () => {
  let allowed = true;
  const live = new LiveSources(':memory:', {
    authorize: (_actor, operation) => allowed || operation !== 'source.read',
    validateTarget: () => true,
  });
  try {
    live.registerSource(definition);
    live.registerSignal('test.fact', ({ payload }) => typeof payload.message === 'string');
    const received = [];
    live.subscribe(actor, subscription, (message) => received.push(message));
    allowed = false;
    live.replace(definition.id, { batchId: 'now', entries: [row('secret')] });
    assert.equal(received.at(-1).kind, 'revoked');
    assert.equal(changes(received).length, 0);
    const view = (message) => live.acknowledge(actor, 'view', message.event.eventId);
    live.registerView(actor, 'view', view);
    const result = await live.effect(actor, { scope, target: { canvasId: 'canvas', viewId: 'view' },
      action: 'highlight', ack: true });
    assert.equal(result.outcome, 'applied');
    assert.equal(live.recent(actor, { selector: { scope } }).length, 0);
  } finally {
    live.close();
  }
});

test('schedule occurrence identity and due/started/finished signals across repeated ticks', async () => {
  const live = new LiveSources(':memory:', config);
  let clock = 1000;
  const calls = [];
  const scheduler = new Scheduler(live, { now: () => clock, checkMs: 999_999,
    dispatch: async (command, context) => calls.push([command, context]) });
  try {
    const matches = compileCron('*/5 9 * * 1-5');
    assert.equal(matches(Date.parse('2026-11-30T09:10:00Z')), true);
    assert.equal(matches(Date.parse('2026-11-29T09:10:00Z')), false);
    scheduler.add({ scope, id: 'daily', everyMs: 100, command: { kind: 'test' } });
    clock = 1100;
    scheduler.tick();
    scheduler.tick();
    await until(() => live.recent(actor, { selector: { scope, types: ['schedule.finished'] } }).length);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1].dueTime, new Date(clock).toISOString());
    const events = live.recent(actor, { selector: { scope } });
    assert.deepEqual(events.map(({ type }) => type), ['schedule.finished', 'schedule.started', 'schedule.due']);
    assert.equal(new Set(events.map(({ subject }) => subject.id)).size, 1);
  } finally {
    scheduler.close();
    live.close();
  }
});

test('workspace contracts index a real Git tree, retain diff content and merge process state', async () => {
  const root = mkdtempSync(join(tmpdir(), 'adam-adapters-'));
  const live = new LiveSources(':memory:', config);
  try {
    const git = (...args) => execFileSync('git', ['-C', root, ...args]);
    git('init', '-b', 'main');
    writeFileSync(join(root, 'file.txt'), 'initial\n');
    git('add', 'file.txt');
    git('-c', 'user.name=Adam Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'initial');
    writeFileSync(join(root, 'file.txt'), 'changed\n');
    const workspace = installWorkspaceSources(live, { workspaceId: 'test', root });
    workspace.upsertProcess({ id: 'run', label: 'Worker', kind: 'subagent', runState: 'running', cleanup: 'pending' });
    workspace.upsertProcess({ id: 'run', runState: 'exited' });
    await until(() => live.status(workspace.ids.git) === 'ready' && live.status(workspace.ids.files) === 'ready');
    assert.deepEqual(live.entries(workspace.ids.files).map(({ path }) => path), ['file.txt']);
    const file = live.entries(workspace.ids.git).find(({ kind }) => kind === 'changedFile');
    assert.equal(file.area, 'worktree');
    assert.match(await workspace.resolveContent(actor, file.diff), /^\+changed$/m);
    assert.equal(live.entries(workspace.ids.processes)[0].cleanup, 'pending');
    assert.equal(live.entries(workspace.ids.processes)[0].runState, 'exited');
  } finally {
    live.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('mounted Git worktrees project independently, authorize their diff refs and clear rows on rebind', async (t) => {
  const { mkdirSync } = require('node:fs');
  const { MountRegistry } = require('../extensions/registry.cjs');
  const root = mkdtempSync(join(tmpdir(), 'adam-git-mounts-'));
  const extensions = new MountRegistry();
  const live = new LiveSources(':memory:', {
    authorize: (actor, op, resource) => op !== 'content.read' ||
      actor.id !== 'legacy-only' || resource.sourceId === 'test.git',
  });
  const workspace = installWorkspaceSources(live, { workspaceId: 'test', root, extensions });
  t.after(() => {
    workspace.close();
    extensions.close();
    live.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args]);
  const init = (dir) => {
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'file.txt'), 'original\n');
    git(dir, 'add', 'file.txt');
    git(dir, '-c', 'user.name=Adam Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial');
    writeFileSync(join(dir, 'file.txt'), 'changed\n');
  };
  init(root);
  const second = join(root, 'second');
  mkdirSync(second);
  init(second);
  const cancel = require('../runtime/cancel.cjs');
  cancel.install();
  const secondId = await cancel.within(new AbortController().signal, 'connections.connect',
    () => workspace.mountGit('second', second));
  const rejectFresh = extensions.watch({ mountId: 'test.rejected', kind: 'state' }, {
    add() { throw Error('A source consumer rejected the mount'); },
  });
  assert.throws(() => workspace.mountGit('rejected', second), /rejected the mount/);
  rejectFresh();
  assert.equal(live.db.prepare('SELECT source_id FROM live_source_meta WHERE source_id=?').get('test.rejected'), undefined);
  assert.equal(secondId, 'test.second');
  assert.deepEqual(extensions.ports({ kind: 'state', type: 'adam.source/v1' }).map(port => port.mountId),
    ['test.git', 'test.second']);
  await until(() => live.status('test.git') === 'ready' && live.status(secondId) === 'ready');
  const diff = (id) => live.entries(id).find(row => row.kind === 'changedFile' && row.diff).diff;
  const legacyDiff = diff('test.git');
  const secondDiff = diff(secondId);
  assert.equal(secondDiff.id, secondId + ':' + legacyDiff.id, 'identical patches have mount-specific references');
  assert.equal(await workspace.resolveContent(actor, secondDiff), await workspace.resolveContent(actor, legacyDiff));
  await assert.rejects(workspace.resolveContent({ ...actor, id: 'legacy-only' }, secondDiff), /unauthorized/);
  assert.equal(await workspace.resolveContent(actor, { ...secondDiff, revision: legacyDiff.id }), undefined);

  const frames = [];
  live.subscribe(actor, {
    selector: { scope, sourceIds: [secondId] }, projectionSourceIds: [secondId], start: { mode: 'snapshot' },
  }, (frame) => frames.push(frame));
  assert(workspace.disconnect('second'));
  assert.equal(frames.at(-1).kind, 'revoked');
  assert.equal(await workspace.resolveContent(actor, secondDiff), undefined);

  const unrelated = join(root, 'plain-subdirectory');
  mkdirSync(unrelated);
  const rejectMount = extensions.watch({ mountId: secondId, kind: 'state' }, {
    add() { throw Error('A source consumer rejected the mount'); },
  });
  assert.throws(() => workspace.mountGit('second', unrelated), /rejected the mount/);
  rejectMount();
  workspace.mountGit('second', second);
  assert.equal(diff(secondId).id, secondDiff.id, 'failed activation leaves the prior worktree projection intact');
  assert.match(await workspace.resolveContent(actor, secondDiff), /\+changed/);
  workspace.disconnect('second');

  workspace.mountGit('second', unrelated);
  assert.deepEqual(live.entries(secondId), [], 'rebind removes the previous worktree projection synchronously');
  assert(live.recent(actor, { selector: { scope, sourceIds: [secondId], types: ['source.entry.changed'] } })
    .some(event => event.payload.op === 'remove' && event.payload.entryId === 'worktree:file.txt'));
  live.subscribe(actor, {
    selector: { scope, sourceIds: [secondId] }, projectionSourceIds: [secondId], start: { mode: 'snapshot' },
  }, (frame) => frames.push(frame))();
  assert.deepEqual(frames.at(-1).projections[secondId], []);
  assert.equal(await workspace.resolveContent(actor, secondDiff), undefined, 'old worktree content remains inaccessible');
  await until(() => live.list(actor, scope).find(source => source.id === secondId)?.error);
  assert.equal(live.status(secondId), 'unavailable', 'a subdirectory cannot silently select its parent Git worktree');
  assert.equal(live.status('test.git'), 'ready');

  // A different package can use the same source consumer, without knowing about Git.
  const projected = extensions.mount('test.another-package', {
    id: 'test.source-package',
    activate(ctx) { ctx.provide('items', { kind: 'state', type: 'adam.source/v1', value: definition }); },
  });
  assert(live.list(actor, scope).some(source => source.id === definition.id));
  projected.dispose();
  assert(!live.list(actor, scope).some(source => source.id === definition.id));
});

test('a scoped CI mount preserves Git on failure and fences late rows on detach', async (t) => {
  const { mkdirSync } = require('node:fs');
  const { MountRegistry } = require('../extensions/registry.cjs');
  const { extension: githubActions } = require('../extensions/github-actions/index.cjs');
  const root = mkdtempSync(join(tmpdir(), 'adam-ci-mounts-'));
  const other = join(root, 'other');
  mkdirSync(other);
  for (const dir of [root, other]) execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main']);
  const extensions = new MountRegistry();
  const live = new LiveSources(':memory:', config);
  t.after(() => {
    extensions.close();
    live.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  // Exercise cleanup after CI has bound, before the rest of the adapter setup succeeds.
  const conflicting = live.registerSource({ ...definition, id: 'test.processes' });
  assert.throws(() => installWorkspaceSources(live, {
    workspaceId: 'test', root, extensions, readWorkflow: () => [],
  }), /Invalid source registration/);
  assert.deepEqual(extensions.ports(), []);
  conflicting();
  // Use a clean store because source definitions are permanent even after source removal.
  const book = new LiveSources(':memory:', config);
  const workspace = installWorkspaceSources(book, {
    workspaceId: 'test', root, extensions, intervalMs: 20,
    readWorkflow: async () => { throw Error('Fixture CI outage'); },
  });
  t.after(() => { workspace.close(); book.close(); });
  const otherId = workspace.mountGit('other', other);
  const entries = (sourceId) => book.entries(sourceId);
  const workflows = (sourceId) => entries(sourceId).filter(({ kind }) => kind === 'workflow');
  await until(() => book.status('test.git') === 'ready' && book.status(otherId) === 'ready');
  assert.match(workspace.warnings()['test.git'], /Fixture CI outage/);
  assert.equal(workspace.setWorkflow(null), 'test.git');
  assert.deepEqual(workspace.warnings(), {});

  const row = { id: 'fixture', name: 'CI', branch: 'main', head: 'hash', status: 'failed' };
  const attached = extensions.mount('test.other-ci', githubActions, {
    repository: otherId, readRuns: async ({ root: repo }) => { assert.equal(repo, other); return [row]; },
  });
  await until(() => workflows(otherId).length === 1);
  assert.deepEqual(workflows('test.git'), []);
  assert.throws(() => workspace.disconnect('other'), /depends on/);
  attached.dispose();
  await until(() => workflows(otherId).length === 0);

  let signal;
  const late = Promise.withResolvers();
  const pending = extensions.mount('test.other-ci', githubActions, {
    repository: otherId, readRuns(context) { signal = context.signal; return late.promise; },
  });
  await until(() => signal);
  pending.dispose();
  assert(signal.aborted);
  writeFileSync(join(other, 'after-ci.txt'), 'Git keeps polling');
  await until(() => entries(otherId).some(({ path }) => path === 'after-ci.txt'));
  late.resolve([row]);
  await delay(50);
  assert.deepEqual(workflows(otherId), []);

  extensions.close();
  assert.doesNotThrow(() => workspace.close());
});

test('RSS and Atom feed parsing uses upstream identities and rejects incomplete XML', () => {
  assert.deepEqual(parseFeed('<rss><channel><item><guid>1</guid><title>A &amp; B</title></item></channel></rss>'),
    [{ id: '1', kind: 'article', title: 'A & B' }]);
  assert.deepEqual(parseFeed('<feed><entry><id>atom</id><title>Release</title><link href="https://example.org/"/></entry></feed>'),
    [{ id: 'atom', kind: 'article', title: 'Release', url: 'https://example.org/' }]);
  assert.throws(() => parseFeed('<rss><channel>'), /Incomplete/);
});

test('committed AHP actions reconcile once without replaying UI output', () => {
  const { ManagedAgents } = require('../agents/helpers/agents.cjs');
  const { createManagedProjector } = require('./connectors/managed-projector.js');
  const root = mkdtempSync(join(tmpdir(), 'adam-projector-'));
  const live = new LiveSources(':memory:', config);
  const agents = new ManagedAgents({ stateDir: root });
  try {
    for (const name of ['agent.changed', 'worker.result.ready']) {
      live.registerSignal(name, ({ subject }) => subject.kind === 'run');
    }
    const work = installWorkspaceSources(live, { workspaceId: 'test', root });
    const output = [];
    const { project, reconcile } = createManagedProjector({
      sources: live, adapters: work, agents, scope, host: actor, onOutput: (frame) => output.push(frame),
    });
    const run = { runId: 'r', commandId: 'c', turnId: 't', chatUri: 'ahp-chat:/r', sessionUri: 'ahp-session:/r', created: new Date().toISOString(), tools: [], prompt: 'Test work',
      state: 'running', output: '' };
    agents.change(run, { type: 'chat/turnStarted', turnId: 't' });
    agents.change({ ...run, output: 'streamed' }, { type: 'chat/delta', turnId: 't', content: 'streamed' });
    reconcile();
    assert.equal(live.entries(work.ids.processes)[0].runState, 'running');
    assert.equal('cleanup' in live.entries(work.ids.processes)[0], false, 'a run has no process tree to clean up');
    agents.change({ ...agents.get('r'), state: 'complete', output: 'complete' }, { type: 'chat/turnComplete', turnId: 't' });
    reconcile();
    assert.equal(output.length, 0);
    assert.equal(live.entries(work.ids.processes)[0].runState, 'exited');
    assert.equal(live.recent(actor, { selector: { scope, types: ['worker.result.ready'] } }).length, 1);
    agents.on('changed', project);
    agents.change({ ...agents.get('r') });
    reconcile();
    const events = live.recent(actor, { selector: { scope, types: ['worker.result.ready'] } });
    assert.equal(events.length, 1, 'reconciling again publishes nothing twice');
    assert.equal(events[0].payload.origin.sequence, 5);
    assert.equal(live.recent(actor, { selector: { scope }, text: 'streamed' }).length, 0);
  } finally {
    live.close();
    agents.db.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('directory index honors Git ignores, retains tracked ignored files, and supports plain folders', async () => {
  const { mkdirSync } = require('node:fs');
  const root = mkdtempSync(join(tmpdir(), 'adam-index-'));
  const live = new LiveSources(':memory:', config);
  try {
    const worktree = join(root, 'git');
    const plain = join(root, 'plain');
    mkdirSync(join(worktree, '.claude', 'worktrees', 'clone'), { recursive: true });
    mkdirSync(join(worktree, 'empty', 'nested'), { recursive: true });
    mkdirSync(join(worktree, 'excluded'));
    mkdirSync(join(plain, 'empty'), { recursive: true });
    const git = (...args) => execFileSync('git', ['-C', worktree, ...args]);
    git('init', '-q', '-b', 'main');
    writeFileSync(join(worktree, '.gitignore'), '.claude/worktrees/\n*.log\n');
    writeFileSync(join(worktree, 'tracked.log'), 'deliberately tracked');
    writeFileSync(join(worktree, 'loose.log'), 'ignored');
    writeFileSync(join(worktree, '.claude', 'settings.json'), '{}');
    writeFileSync(join(worktree, '.claude', 'worktrees', 'clone', 'file.txt'), 'ignored');
    writeFileSync(join(worktree, 'excluded', 'file.txt'), 'explicitly excluded');
    git('add', '-f', 'tracked.log', 'excluded/file.txt');
    writeFileSync(join(plain, 'note.txt'), 'plain');
    const workspace = installWorkspaceSources(live, { workspaceId: 'git', root: worktree,
      directoryIgnore: ['excluded', '.git'], intervalMs: 25 });
    const local = installWorkspaceSources(live, { workspaceId: 'plain', root: plain });
    await until(() => live.status(workspace.ids.files) === 'ready' && live.status(local.ids.files) === 'ready');
    assert.deepEqual(live.entries(workspace.ids.files).map(({ path }) => path),
      ['.claude', '.claude/settings.json', '.gitignore', 'empty', 'empty/nested', 'tracked.log']);
    assert.deepEqual(live.entries(local.ids.files).map(({ path }) => path), ['empty', 'note.txt']);
    assert.equal(live.db.prepare('SELECT COUNT(*) AS count FROM live_batches').get().count, 0);
    const eventCount = live.recent(actor, { selector: { scope: { workspaceId: 'git' }, sourceIds: [workspace.ids.files] } }).length;
    await delay(70);
    assert.equal(live.recent(actor, { selector: { scope: { workspaceId: 'git' }, sourceIds: [workspace.ids.files] } }).length, eventCount);
  } finally {
    live.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('the store stays bounded: old events, their batches and unreferenced content are pruned, cursors before them reset', () => {
  const { RETENTION } = require('./store.js');
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const day = 24 * 3600_000;
  const RealDate = Date;
  // Events are stamped with the wall clock; the test moves it.
  global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [clock])); } static now() { return clock; } };
  const live = new LiveSources(':memory:', { ...config, now: () => clock, retention: { ...RETENTION, eventRows: 5, contentBytes: 40 } });
  try {
    assert.equal(RETENTION.eventAgeMs, 14 * day);
    const count = (table) => live.db.prepare('SELECT COUNT(*) AS count FROM ' + table).get().count;
    const content = () => live.db.prepare('SELECT ref_id FROM live_content ORDER BY rowid').all().map((r) => r.ref_id);
    const store = (ref, text) => live.db.prepare('INSERT INTO live_content VALUES (?,?,?,?)').run('test', 'doc', ref, text);
    live.registerSource({ ...definition, validateEntry: (entry) => entry.kind === 'item' });
    const put = (label, ref) => live.replace(definition.id, { batchId: 'b-' + label, entries: [{ ...row(label), ...(ref ? { body: { kind: 'doc', id: ref } } : {}) }] });
    const seen = [];
    const unsubscribe = live.subscribe(actor, subscription, (message) => seen.push(message));
    unsubscribe();
    store('old', 'x'.repeat(10));
    put('one', 'old');            // events 1 (add) and 2 (status ready)
    const early = seen.at(-1).cursor;   // position 0
    clock += 15 * day;
    store('mid', 'y'.repeat(10));
    put('two', 'mid');            // event 3
    store('orphan', 'z'.repeat(10));
    assert.deepEqual(live.prune(), { events: 2, batches: 1, content: 2 }, 'what is older than the window goes, with content nothing refers to');
    assert.deepEqual(content(), ['mid']);
    assert.equal(count('live_events'), 1);
    assert.equal(live.entries(definition.id)[0].label, 'two', 'current entries are untouched');
    // A cursor from before the oldest kept event cannot be resumed: a reset with the current state.
    const resumed = [];
    live.subscribe(actor, { ...subscription, start: { mode: 'resume', after: early } }, (message) => resumed.push(message))();
    assert.equal(resumed[0].kind, 'reset');
    // A batch id older than the window applies anew instead of being answered from the record.
    assert.equal(count('live_batches'), 1);
    // The row cap: only the newest stay, and positions go on from where they were.
    for (const label of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) put(label);
    const before = live.position();
    const had = count('live_events');
    assert.equal(live.prune().events, had - 5);
    assert.equal(count('live_events'), 5);
    assert.equal(live.db.prepare('SELECT MIN(position) AS p FROM live_events').get().p, before - 4);
    put('after');
    assert.equal(live.position(), before + 1);
    // Content over its byte limit: the oldest goes unless a current entry refers to it.
    store('big1', 'p'.repeat(20)); store('big2', 'q'.repeat(20));
    put('keeps-big1', 'big1');
    live.db.prepare("INSERT INTO live_events VALUES (?,?,?)").run(live.position() + 1, 'evt-ref', JSON.stringify({ utcTime: new RealDate(clock).toISOString(), scope, subject: { kind: 'x' }, payload: { body: { kind: 'doc', id: 'big2' } } }));
    store('big3', 'r'.repeat(20));
    live.db.prepare("INSERT INTO live_events VALUES (?,?,?)").run(live.position() + 1, 'evt-ref2', JSON.stringify({ utcTime: new RealDate(clock).toISOString(), scope, subject: { kind: 'x' }, payload: { body: { kind: 'doc', id: 'big3' } } }));
    live.prune();
    assert.deepEqual(content(), ['big1', 'big3'], 'referenced by a current entry, or by a kept event within the byte limit');
    // Nothing a connected subscriber has yet to receive is removed, and the newest event always stays.
    clock += 30 * day;
    live.prune();
    assert.equal(count('live_events'), 1);
    assert.equal(live.db.prepare('SELECT MAX(position) AS p FROM live_events').get().p, live.position());
  } finally {
    global.Date = RealDate;
    live.close();
  }
});

test('a store prunes when it opens and on its timer, and stops when closed', async () => {
  const { RETENTION } = require('./store.js');
  const dir = mkdtempSync(join(tmpdir(), 'adam-live-'));
  try {
    const file = join(dir, 'journal.sqlite');
    const first = new LiveSources(file, config);
    first.registerSource(definition);
    for (const label of ['a', 'b', 'c', 'd']) first.replace(definition.id, { batchId: label, entries: [row(label)] });
    first.close();
    const second = new LiveSources(file, { ...config, retention: { ...RETENTION, eventRows: 2, everyMs: 20 } });
    const count = () => second.db.prepare('SELECT COUNT(*) AS count FROM live_events').get().count;
    assert.equal(count(), 2, 'pruned on open');
    second.registerSource(definition);
    for (const label of ['e', 'f', 'g']) second.replace(definition.id, { batchId: label, entries: [row(label)] });
    assert(count() > 2);
    await until(() => count() === 2);
    second.close();
    assert.throws(() => new LiveSources(':memory:', { ...config, retention: { ...RETENTION, eventRows: 0 } }), /Invalid retention/);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('file entry ids use forward slashes on every system, in a git tree and in a plain folder', async () => {
  const { mkdirSync } = require('node:fs');
  const { entryPath } = require('./connectors/adapters.js');
  assert.equal(entryPath('', 'src'), 'src');
  assert.equal(entryPath('.', 'src'), 'src');
  assert.equal(entryPath('src', 'lib'), 'src/lib');
  assert.equal(entryPath('src/lib', 'deep'), 'src/lib/deep');
  const root = mkdtempSync(join(tmpdir(), 'adam-index-'));
  const live = new LiveSources(':memory:', config);
  try {
    for (const name of ['git', 'plain']) {
      mkdirSync(join(root, name, 'src', 'lib', 'empty'), { recursive: true });
      writeFileSync(join(root, name, 'src', 'lib', 'a.txt'), 'a');
    }
    execFileSync('git', ['-C', join(root, 'git'), 'init', '-q', '-b', 'main']);
    const tracked = installWorkspaceSources(live, { workspaceId: 'git', root: join(root, 'git') });
    const plain = installWorkspaceSources(live, { workspaceId: 'plain', root: join(root, 'plain') });
    await until(() => live.status(tracked.ids.files) === 'ready' && live.status(plain.ids.files) === 'ready');
    const expected = ['src', 'src/lib', 'src/lib/a.txt', 'src/lib/empty'];
    // The same ids from both walks, each folder once.
    assert.deepEqual(live.entries(tracked.ids.files).map(({ id }) => id), expected);
    assert.deepEqual(live.entries(plain.ids.files).map(({ id }) => id), expected);
  } finally {
    live.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('a session is journaled as session.* signals, and its streaming text is told coalesced and unjournaled', async () => {
  const { ManagedAgents } = require('../agents/helpers/agents.cjs');
  const { createManagedProjector } = require('./connectors/managed-projector.js');
  const root = mkdtempSync(join(tmpdir(), 'adam-session-signals-'));
  const live = new LiveSources(':memory:', config);
  const agents = new ManagedAgents({ stateDir: root });
  try {
    for (const name of ['agent.changed', 'worker.result.ready']) live.registerSignal(name, ({ subject }) => subject.kind === 'run');
    const work = installWorkspaceSources(live, { workspaceId: 'test', root });
    const output = [];
    const { project } = createManagedProjector({ sources: live, adapters: work, agents, scope, host: actor, onOutput: (frame) => output.push(frame), outputEvery: 30 });
    agents.on('changed', project);
    const run = { runId: 'r', commandId: 'c', turnId: 't', chatUri: 'ahp-chat:/r', sessionUri: 'ahp-session:/r', created: new Date().toISOString(), tools: [],
      prompt: 'Find the figures', role: 'helper', origin: 'dispatch-1', state: 'running', output: '' };
    agents.change(run, { type: 'chat/turnStarted', turnId: 't' });
    agents.change(run, { type: 'chat/toolCallStart', turnId: 't', toolCallId: 'k', toolName: 'shell.run', displayName: 'Run a command' });
    agents.change(run, { type: 'chat/toolCallReady', turnId: 't', toolCallId: 'k', confirmationTitle: 'Run make' });
    agents.change(run, { type: 'chat/toolCallConfirmed', turnId: 't', toolCallId: 'k', approved: true });
    agents.change(run, { type: 'chat/toolCallComplete', turnId: 't', toolCallId: 'k', result: { success: true, pastTenseMessage: 'Ran make' } });
    for (const piece of ['secret ', 'words ', 'here']) agents.change({ ...agents.get('r'), output: (agents.get('r').output ?? '') + piece }, { type: 'chat/delta', turnId: 't', content: piece });
    agents.change({ ...agents.get('r'), state: 'complete' }, { type: 'chat/turnComplete', turnId: 't' });
    const said = live.recent(actor, { selector: { scope, types: ['session.started', 'session.tool', 'session.child', 'session.ended'] } }).reverse();
    assert.deepEqual(said.map((event) => event.type + (event.payload.event ? ':' + event.payload.event : '')),
      ['session.started', 'session.tool:started', 'session.tool:waiting', 'session.tool:approved', 'session.tool:finished', 'session.ended']);
    assert.deepEqual(said[0].payload, { runId: 'r', role: 'helper', sequence: said[0].payload.sequence, origin: 'dispatch-1', title: 'Find the figures' });
    assert.equal(said[2].payload.title, 'Run make');
    assert.equal(said[1].payload.tool, 'Run a command');
    assert.equal(said.at(-1).payload.outcome, 'completed');
    assert.ok(said.every((event) => event.subject.kind === 'run' && event.subject.id === 'r'));
    assert.equal(output.length, 1, 'the first text is told at once, what follows within the interval is held');
    assert.equal(output[0].type, 'session.output');
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(output.length, 2, 'the rest is told once, together');
    assert.equal(output[0].payload.chars + output[1].payload.chars, 'secret words here'.length);
    assert.equal(output[1].payload.tail, 'secret words here');
    assert.equal(live.recent(actor, { selector: { scope }, text: 'secret' }).length, 0, 'what a session writes is not in the journal');
  } finally {
    live.close();
    agents.db.close();
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
