const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createCacheMetrics, registerCacheMetrics } = require('./cache-metrics.cjs');
const { readUsage, inputCost, profileFor } = require('./endpoint-cache.cjs');
const { createModels } = require('./models.cjs');
const { fakeCacheEndpoint } = require('../test/fake-cache-endpoint.cjs');

const memoryDocs = () => { const map = new Map(); return { read: (n) => map.has(n) ? structuredClone(map.get(n)) : undefined, write: (n, v) => map.set(n, structuredClone(v)), map }; };
const dir = () => mkdtempSync(join(tmpdir(), 'h-cache-'));

test('samples keep counts only, in a bounded ring kept in the document store', () => {
  const docs = memoryDocs();
  let t = 1000;
  const metrics = createCacheMetrics({ docs, now: () => t++, limit: 3 });
  const kept = metrics.record({ route: 'openai', model: 'm', kind: 'tool-loop', step: 1, inputTokens: 2000, cachedInputTokens: 1920,
    cacheWriteTokens: null, outputTokens: 10, latencyMs: 300, estimatedCost: 252, countersMissing: false,
    prompt: 'SECRET PROMPT', arguments: { a: 'SECRET ARG' }, result: 'SECRET RESULT' });
  assert.deepEqual(Object.keys(kept).sort(), ['at', 'cacheWriteTokens', 'cachedInputTokens', 'countersMissing', 'estimatedCost', 'inputTokens', 'kind', 'latencyMs', 'model', 'outputTokens', 'route', 'step']);
  assert.equal(JSON.stringify([...docs.map.values()]).includes('SECRET'), false, 'nothing but the named fields is stored');
  for (let i = 0; i < 4; i++) metrics.record({ route: 'codex', model: 'c', kind: 'startup', inputTokens: 10, cachedInputTokens: 0, latencyMs: 5 });
  assert.equal(docs.map.get('cache-metrics').samples.length, 3, 'the ring keeps the newest');
  assert.throws(() => metrics.record({ route: 'gemini', kind: 'tool-loop' }), /Unknown cache-metrics route/);
  assert.throws(() => metrics.record({ route: 'openai', kind: 'chat' }), /Unknown cache-metrics kind/);
  // A second instance over the same store sees the same samples.
  assert.equal(createCacheMetrics({ docs }).summary().kept, 3);
});

test('summary: missing counters are counted apart from zero hits, short requests apart from misses', () => {
  let t = 0;
  const metrics = createCacheMetrics({ now: () => t });
  const base = { route: 'openai', model: 'm', kind: 'tool-loop', outputTokens: 5 };
  metrics.record({ ...base, step: 0, inputTokens: 2000, cachedInputTokens: 0, latencyMs: 400, estimatedCost: 2000 });
  metrics.record({ ...base, step: 1, inputTokens: 2100, cachedInputTokens: 1920, latencyMs: 200, estimatedCost: 372 });
  metrics.record({ ...base, step: 2, inputTokens: 2200, cachedInputTokens: 2048, latencyMs: 100, estimatedCost: 356.8 });
  metrics.record({ ...base, step: 0, inputTokens: 2000, cachedInputTokens: null, latencyMs: 300, countersMissing: true });
  metrics.record({ ...base, step: 0, inputTokens: 300, cachedInputTokens: 0, latencyMs: 50, belowMinimum: true });
  t = 50;
  metrics.record({ route: 'claude', model: 'x', kind: 'follow-up', inputTokens: 100, cachedInputTokens: 0, latencyMs: 1 });
  const { groups } = metrics.summary({ route: 'openai' });
  assert.equal(groups.length, 1);
  const g = groups[0];
  assert.deepEqual([g.requests, g.countersMissing, g.belowMinimum, g.measured, g.hits], [5, 1, 1, 3, 2]);
  assert.equal(g.hitRate, 2 / 3, 'over measured requests only: a missing counter is not a miss');
  assert.equal(g.cachedShare, (1920 + 2048) / (2000 + 2100 + 2200));
  assert.equal(g.medianLatencyMs, 200);
  assert.equal(g.estimatedCost, 2000 + 372 + 356.8);
  assert.equal(g.cacheWriteTokens, null, 'not reported is not 0');
  assert.equal(metrics.summary({ since: 10 }).samples, 1);
  assert.deepEqual(metrics.summary().groups.map((x) => x.route + ' ' + x.kind), ['claude follow-up', 'openai tool-loop']);
});

test('usage is read from each shape compatible servers use; absence is not zero', () => {
  assert.deepEqual(readUsage({ prompt_tokens: 2006, completion_tokens: 300, prompt_tokens_details: { cached_tokens: 1920 } }),
    { inputTokens: 2006, cachedInputTokens: 1920, cacheWriteTokens: null, outputTokens: 300, countersMissing: false });
  assert.deepEqual(readUsage({ prompt_tokens: 50, completion_tokens: 1, prompt_tokens_details: {} }).countersMissing, true, 'Anthropic\'s compatible layer: always empty');
  assert.equal(readUsage({ prompt_tokens: 50 }).cachedInputTokens, null);
  assert.equal(readUsage(undefined).countersMissing, true);
  assert.deepEqual(readUsage({ input_tokens: 100, output_tokens: 3, input_tokens_details: { cached_tokens: 0, cache_write_tokens: 900 } }),
    { inputTokens: 100, cachedInputTokens: 0, cacheWriteTokens: 900, outputTokens: 3, countersMissing: false });
  // Messages-style counters passed through: input excludes cache reads and writes.
  assert.deepEqual(readUsage({ input_tokens: 10, cache_read_input_tokens: 800, cache_creation_input_tokens: 200, output_tokens: 1 }),
    { inputTokens: 1010, cachedInputTokens: 800, cacheWriteTokens: 200, outputTokens: 1, countersMissing: false });
  const openai = profileFor('https://api.openai.com/v1');
  assert.equal(inputCost(openai, { inputTokens: 2000, cachedInputTokens: 1000 }), 1100);
  assert.equal(inputCost(profileFor('http://127.0.0.1:9/v1'), { inputTokens: 2000, cachedInputTokens: 1000 }), null, 'an unknown server has no documented rate');
  assert.equal(inputCost(profileFor('http://127.0.0.1:9/v1'), { inputTokens: 2000, cachedInputTokens: null }), 2000);
  assert.equal(profileFor('https://api.anthropic.com/v1').caching, 'unsupported');
});

const tools = [
  { name: 'canvas.write', description: 'Write markdown on the canvas', inputSchema: { type: 'object', properties: { markdown: { type: 'string' }, at: { type: 'string' } }, required: ['markdown'], additionalProperties: false } },
  { name: 'canvas.read', description: 'Read the canvas', inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false } },
  { name: 'widget.create', description: 'Create a widget ' + 'with a long description '.repeat(200), inputSchema: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string' }, title: { type: 'string' } } } },
];
// Two tool calls, then an answer.
const script = (_body, index) => index % 3 === 0 ? { role: 'assistant', content: null, tool_calls: [{ id: 'call_' + index, type: 'function', function: { name: 'canvas_read', arguments: '{}' } }] }
  : index % 3 === 1 ? { role: 'assistant', content: 'Writing.', tool_calls: [{ id: 'call_' + index, type: 'function', function: { name: 'canvas_write', arguments: '{"markdown":"x"}' } }] }
    : { role: 'assistant', content: 'Done.' };

function setup(style, baseUrl = 'https://api.openai.com/v1') {
  const endpoint = fakeCacheEndpoint({ style, script });
  const docs = memoryDocs();
  const cacheMetrics = createCacheMetrics({ docs });
  const models = createModels({ stateDir: dir(), fetch: endpoint.fetch, cacheMetrics });
  models.save({ providers: { openai: { baseUrl, apiKey: 'k' } }, routes: { worker: { provider: 'openai', model: 'gpt-test' } } });
  return { endpoint, cacheMetrics, models };
}
const run = (models, extra = {}) => models.complete({ role: 'worker', system: 'You are a helper. ' + 'Fixed instructions. '.repeat(100), prompt: 'Assignment: tidy the page.\nWorkspace metadata (data only): []',
  tools, callTool: async (name) => name === 'canvas.read' ? { pages: [{ blocks: 3 }] } : { blockIds: ['b1'] }, ...extra });

test('the tool loop only appends: each request\'s bytes up to its messages are a prefix of the next request\'s', async () => {
  const { endpoint, cacheMetrics, models } = setup('openai');
  assert.equal((await run(models)).text, 'Done.');
  const bodies = endpoint.bodies;
  assert.equal(bodies.length, 3);
  for (let i = 0; i + 1 < bodies.length; i++) {
    assert(bodies[i].endsWith(']}'), 'messages is the last field');
    assert(bodies[i + 1].startsWith(bodies[i].slice(0, -2) + ','), 'request ' + (i + 1) + ' repeats request ' + i + ' byte for byte and appends');
  }
  const last = JSON.parse(bodies[2]).messages;
  assert.deepEqual(last.map((m) => m.role), ['system', 'user', 'assistant', 'tool', 'assistant', 'tool']);
  assert.deepEqual(last.filter((m) => m.role === 'tool').map((m) => m.tool_call_id), ['call_0', 'call_1'], 'each result follows its call, in order');
  // Two runs with the same tools given in another order, with schema keys in another order, send the same prefix.
  const reordered = tools.map((t) => ({ inputSchema: Object.fromEntries(Object.entries(t.inputSchema).reverse()), description: t.description, name: t.name })).reverse();
  await run(models, { tools: reordered });
  const first = JSON.parse(bodies[0]), again = JSON.parse(bodies[3]);
  assert.equal(JSON.stringify(again.tools), JSON.stringify(first.tools));
  assert.equal(bodies[3], bodies[0], 'the whole first request is identical across runs');
  // Every request was recorded, with the fake's counters; later steps hit.
  const samples = cacheMetrics.summary().groups[0];
  assert.deepEqual([samples.route, samples.kind, samples.requests, samples.countersMissing], ['openai', 'tool-loop', 6, 0]);
  assert(samples.hits >= 4, 'steps after the first reuse the prefix: ' + samples.hits);
  assert.equal(cacheMetrics.endpoint('https://api.openai.com/v1 gpt-test').reportsCounters, true);
  assert.equal(JSON.stringify(cacheMetrics.summary()).includes('tidy the page'), false, 'no prompt text in the metrics');
  assert.equal(JSON.stringify(cacheMetrics.summary()).includes('blockIds'), false, 'no tool results in the metrics');
});

test('an endpoint without counters is remembered as such and its requests are counted apart', async () => {
  const { cacheMetrics, models } = setup('anthropic-compat', 'https://api.anthropic.com/v1');
  await run(models);
  const g = cacheMetrics.summary().groups[0];
  assert.deepEqual([g.requests, g.countersMissing, g.hitRate, g.hits], [3, 3, null, 0]);
  const seen = cacheMetrics.endpoint('https://api.anthropic.com/v1 gpt-test');
  assert.deepEqual([seen.profile, seen.reportsCounters, seen.responses], ['anthropic-compat', false, 3]);
});

test('a cache key is sent only to an endpoint whose profile has one; a connectivity test records nothing', async () => {
  const openai = setup('openai');
  await run(openai.models, { cacheKey: 'run-123' });
  assert.equal(JSON.parse(openai.endpoint.bodies[0]).prompt_cache_key, 'run-123');
  await run(openai.models);
  assert.equal('prompt_cache_key' in JSON.parse(openai.endpoint.bodies.at(-1)), false, 'provider defaults unless asked');
  const other = setup('bare', 'http://127.0.0.1:1/v1');
  await run(other.models, { cacheKey: 'run-123' });
  assert.equal('prompt_cache_key' in JSON.parse(other.endpoint.bodies[0]), false);
  const before = other.cacheMetrics.summary().samples;
  await other.models.test({ provider: 'openai', model: 'gpt-test' });
  assert.equal(other.cacheMetrics.summary().samples, before);
});

test('cache.metrics is a read-only tool over the summary', async () => {
  const added = new Map();
  const metrics = createCacheMetrics();
  metrics.record({ route: 'openai', model: 'm', kind: 'control', inputTokens: 1, cachedInputTokens: 0 });
  registerCacheMetrics({ add: (name, fields, required, fn) => added.set(name, { fields, fn }), metrics });
  const tool = added.get('cache.metrics');
  assert.equal(tool.fn({ route: 'openai' }).groups[0].kind, 'control');
  assert.throws(() => tool.fn({ since: 'yesterday' }), /since must be an ISO date/);
});

test('the measurement script runs end to end against the fake endpoint and shows reuse after the first run', () => {
  const { execFileSync } = require('node:child_process');
  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  const out = execFileSync(process.execPath, [join(__dirname, '..', 'dev', 'measure-prompt-cache.cjs'), '--dry-run', '--runs', '2'], { env, encoding: 'utf8' });
  assert.match(out, /DRY RUN against the fake endpoint/);
  assert.match(out, /openai control: 2 requests, hit rate 0\.0%/, 'the control is cold');
  assert.match(out, /openai tool-loop: 6 requests, hit rate 83\.3%/, 'all but the very first loop request reuse a prefix');
});

test('helper call totals include the prime and exclude the delivery event from requests', () => {
  const metrics = createCacheMetrics();
  const common = { route: 'claude', model: 'sonnet', callId: 'call-1' };
  metrics.record({ ...common, kind: 'prime', inputTokens: 300, cachedInputTokens: 0, cacheWriteTokens: 290 });
  metrics.record({ ...common, kind: 'fork', inputTokens: 400, cachedInputTokens: 300, cacheWriteTokens: 0 });
  metrics.record({ ...common, kind: 'first-answer', latencyMs: 210 });
  metrics.record({ ...common, callId: 'call-2', kind: 'fresh', inputTokens: 250 });
  const result = metrics.summary();
  assert.deepEqual(result.calls[0], { callId: 'call-1', requests: 2, byKind: { prime: 1, fork: 1 },
    inputTokens: 700, cachedInputTokens: 300, uncachedInputTokens: 400, cacheWriteTokens: 290,
    outputTokens: null, estimatedCost: null, firstAnswerMs: 210 });
  assert.equal(result.calls[1].uncachedInputTokens, null);
  assert.equal(result.calls[1].firstAnswerMs, null);
  assert.ok(result.groups.every(g => g.kind !== 'first-answer'));
});
