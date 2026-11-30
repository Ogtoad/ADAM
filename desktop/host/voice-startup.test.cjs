const test = require('node:test');
const assert = require('node:assert/strict');
const { helperPrefix, fingerprint, startupNote, helperStart, CONTINUE } = require('../voice/startup.cjs');
const { createCacheMetrics } = require('./cache-metrics.cjs');

const MIN = 60_000;
const saved = (over = {}) => ({ threadId: 'th', fingerprint: 'f', created: 0, lastActive: 0, ended: 'user', ...over });
const decide = (over, now) => helperStart({ saved: saved(over), fingerprint: 'f', now });

test('the stable prefix depends on settings and tools only, in a fixed order', () => {
  const tools = [{ name: 'b', inputSchema: { type: 'object', properties: { y: {}, x: {} } } }, { name: 'a', description: 'A.' }];
  const one = helperPrefix({ thread: { model: 'gpt', developerInstructions: 'Be brief.' }, tools, workspaceRoot: '/w', sandbox: { cwd: '/w', sandbox: 'workspace-write' } });
  const two = helperPrefix({ thread: { developerInstructions: 'Be brief.', model: 'gpt' }, tools: [...tools].reverse(), workspaceRoot: '/w', sandbox: { sandbox: 'workspace-write', cwd: '/w' } });
  assert.equal(JSON.stringify(one), JSON.stringify(two));
  assert.equal(fingerprint(one), fingerprint(two));
  assert.deepEqual(one.dynamicTools.map((tool) => tool.name), ['a', 'b']);
  assert.match(one.developerInstructions, /^Be brief\.\n\nYou are the helper behind the voice/);
  assert.notEqual(fingerprint(helperPrefix({ thread: { model: 'other' }, tools })), fingerprint(helperPrefix({ thread: { model: 'gpt' }, tools })));
  assert.equal(helperPrefix({ thread: {}, guided: false }).developerInstructions, undefined, 'not the voice helper: nothing added');
  assert.equal(helperPrefix({ thread: {}, role: 'Custom role.' }).developerInstructions.split('\n\n')[0], 'Custom role.');
  assert.equal(startupNote({ linked: 'L', recap: 'R', snapshot: 'S' }), 'R\n\nS\n\nL', 'always recap, workspace, links');
  assert.equal(startupNote({ snapshot: 'S' }), 'S');
});

test('a start continues the helper thread only when it continues the same task', () => {
  assert.deepEqual(decide({}, 3 * MIN), { resume: true, threadId: 'th', reason: 'quick reconnect' });
  assert.equal(decide({}, CONTINUE.afterUserStopMs).resume, true, 'up to the window');
  assert.deepEqual(decide({}, 11 * MIN), { resume: false, persist: true, discard: 'th', reason: 'the last call ended 11 min ago' });
  for (const ended of [null, 'interrupted']) {
    assert.deepEqual(decide({ ended }, 45 * MIN), { resume: true, threadId: 'th', reason: 'the last call was cut off' }, 'Adam quit or crashed mid-call');
    assert.equal(decide({ ended }, 61 * MIN).reason, 'the last call was cut off 61 min ago');
  }
  assert.equal(decide({ ended: null, lastActive: 13 * 60 * MIN - MIN }, 13 * 60 * MIN).reason, 'the earlier thread is older than 720 min');
  assert.equal(decide({ fingerprint: 'g' }, MIN).reason, 'the helper settings or tools changed');
  assert.equal(decide({ discard: true }, MIN).reason, 'the memory was cleared');
  assert.equal(decide({ lastActive: undefined }, MIN).resume, false, 'a damaged record is not continued');
  assert.deepEqual(helperStart({ saved: null, fingerprint: 'f', now: 0 }), { resume: false, persist: true, discard: null, reason: 'no earlier helper thread' });
  assert.deepEqual(helperStart({ saved: saved(), fingerprint: 'f', now: MIN, remember: false }), { resume: false, persist: false, discard: 'th', reason: 'memory is off' });
  assert.deepEqual(helperStart({ saved: saved(), fingerprint: 'f', now: MIN, protectedBook: true }), { resume: false, persist: false, discard: 'th', reason: 'the book is password-protected' });
});

test('cache metrics keep counts by name only, with the optional breakdown, and sum them per route and kind', () => {
  const store = new Map();
  const docs = { read: (name) => store.get(name), write: (name, value) => store.set(name, JSON.parse(JSON.stringify(value))) };
  let clock = 10;
  const metrics = createCacheMetrics({ docs, now: () => clock++ });
  metrics.record({ route: 'codex', model: 'gpt', kind: 'startup', inputTokens: 20000, cachedInputTokens: 0, resumed: false, prompt: 'never kept' });
  metrics.record({ route: 'codex', model: 'gpt', kind: 'startup', inputTokens: 20030, cachedInputTokens: 19968, resumed: true });
  const voice = metrics.record({ route: 'realtime', kind: 'startup', latencyMs: 1450, audioDurationMs: 14400, cachedAudioTokens: 'x', countersMissing: true });
  assert.equal('prompt' in store.get('cache-metrics').samples[0], false);
  assert.deepEqual(voice, { at: 12, route: 'realtime', model: '', kind: 'startup', step: 0, inputTokens: null, cachedInputTokens: null, cacheWriteTokens: null,
    outputTokens: null, latencyMs: 1450, estimatedCost: null, countersMissing: true, audioDurationMs: 14400 });
  assert.throws(() => metrics.record({ route: 'other', kind: 'startup' }), /Unknown cache-metrics route/);
  assert.throws(() => metrics.record({ route: 'codex', kind: 'warmup' }), /Unknown cache-metrics kind/);
  const summary = createCacheMetrics({ docs }).summary({ route: 'codex' });
  const [group] = summary.groups;
  assert.equal(summary.groups.length, 1);
  assert.deepEqual([group.route, group.kind, group.requests, group.countersMissing, group.hitRate, group.inputTokens, group.cachedInputTokens, group.cachedShare],
    ['codex', 'startup', 2, 0, 0.5, 40030, 19968, 19968 / 40030]);
  assert.equal(metrics.summary({ since: 12 }).samples, 1);
  assert.equal(metrics.summary({ route: 'realtime' }).groups[0].countersMissing, 1);
});
