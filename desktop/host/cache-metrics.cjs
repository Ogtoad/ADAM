// Prompt-cache measurements for every model route, kept with the book as a bounded ring of
// samples in one keyed document. A sample holds counts and timings only: no prompt text, tool
// arguments or results can enter it, since every field is copied by name and checked by type.
//
// createCacheMetrics({ docs, now }) -> { record(sample), summary({ route, since }), endpoint(key),
//   observe(key, seen), clear() }
// sample: { route: 'openai'|'codex'|'claude'|'realtime', model, kind: one of KINDS_, callId?,
//   step, inputTokens, cachedInputTokens, cacheWriteTokens, outputTokens, latencyMs, estimatedCost,
//   countersMissing, belowMinimum? }. Counts the provider did not report are null. countersMissing
//   says the response carried no cache counter at all; it is counted apart from a reported 0.
//   belowMinimum (optional) marks a request shorter than the model's minimum cacheable prefix.

const ROUTES = ['openai', 'codex', 'claude', 'realtime'];
const KINDS_ = ['tool-loop', 'follow-up', 'startup', 'control', 'fresh', 'fork', 'prime', 'continuation', 'first-answer'];
// Realtime usage breaks input down by text and audio; a voice session reports audio duration
// and how long it took to be ready. All optional.
const OPTIONAL = ['textInputTokens', 'audioInputTokens', 'cachedTextTokens', 'cachedAudioTokens', 'audioDurationMs', 'readyMs'];
// resumed: the helper continued the previous call's thread.
const FLAGS = ['resumed'];
const DOC = 'cache-metrics';
const LIMIT = 1000;
const ENDPOINTS = 64;

const num = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const short = (v, max = 120) => typeof v === 'string' ? v.slice(0, max) : '';

function clean(sample, at) {
  const s = sample && typeof sample === 'object' ? sample : {};
  if (!ROUTES.includes(s.route)) throw Error('Unknown cache-metrics route ' + JSON.stringify(s.route) + '; one of ' + ROUTES.join(', '));
  if (!KINDS_.includes(s.kind)) throw Error('Unknown cache-metrics kind ' + JSON.stringify(s.kind) + '; one of ' + KINDS_.join(', '));
  const cached = num(s.cachedInputTokens);
  const kept = {
    at, route: s.route, model: short(s.model), kind: s.kind,
    ...(short(s.callId) ? { callId: short(s.callId) } : {}),
    step: Number.isSafeInteger(s.step) && s.step >= 0 ? s.step : 0,
    inputTokens: num(s.inputTokens), cachedInputTokens: cached, cacheWriteTokens: num(s.cacheWriteTokens),
    outputTokens: num(s.outputTokens), latencyMs: num(s.latencyMs), estimatedCost: num(s.estimatedCost),
    countersMissing: s.countersMissing === true || cached === null,
    ...(s.belowMinimum === true ? { belowMinimum: true } : {}),
  };
  for (const key of OPTIONAL) if (num(s[key]) !== null) kept[key] = num(s[key]);
  for (const key of FLAGS) if (typeof s[key] === 'boolean') kept[key] = s[key];
  return kept;
}

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const sum = (values) => values.reduce((total, v) => total + v, 0);

// One group's figures. Hit rate and cached share are over the requests that reported counters and
// were long enough to be cached; the others are counted, not folded in as misses.
function figures(samples) {
  const reported = samples.filter((s) => !s.countersMissing);
  const measured = reported.filter((s) => !s.belowMinimum);
  const input = sum(measured.map((s) => s.inputTokens ?? 0));
  const cached = sum(measured.map((s) => s.cachedInputTokens ?? 0));
  const costs = samples.map((s) => s.estimatedCost).filter((v) => v !== null);
  const writes = measured.map((s) => s.cacheWriteTokens).filter((v) => v !== null);
  return {
    requests: samples.length,
    countersMissing: samples.length - reported.length,
    belowMinimum: reported.length - measured.length,
    measured: measured.length,
    hits: measured.filter((s) => s.cachedInputTokens > 0).length,
    hitRate: measured.length ? measured.filter((s) => s.cachedInputTokens > 0).length / measured.length : null,
    inputTokens: input,
    cachedInputTokens: cached,
    cacheWriteTokens: writes.length ? sum(writes) : null,
    cachedShare: input ? cached / input : null,
    outputTokens: sum(samples.map((s) => s.outputTokens ?? 0)),
    medianLatencyMs: median(samples.map((s) => s.latencyMs).filter((v) => v !== null)),
    estimatedCost: costs.length ? sum(costs) : null,
  };
}

function createCacheMetrics({ docs = null, now = Date.now, limit = LIMIT } = {}) {
  let memory = { samples: [], endpoints: {} };
  const load = () => {
    if (!docs) return memory;
    try {
      const saved = docs.read(DOC);
      return { samples: Array.isArray(saved?.samples) ? saved.samples : [], endpoints: saved?.endpoints && typeof saved.endpoints === 'object' ? saved.endpoints : {} };
    } catch { return { samples: [], endpoints: {} }; }
  };
  const store = (state) => { if (docs) docs.write(DOC, state); else memory = state; };

  function record(sample) {
    const state = load();
    const kept = clean(sample, now());
    state.samples.push(kept);
    if (state.samples.length > limit) state.samples.splice(0, state.samples.length - limit);
    store(state);
    return kept;
  }

  // Per route and kind, newest data only when `since` (a time in ms) is given.
  function summary({ route, since } = {}) {
    const state = load();
    const samples = state.samples.filter((s) => (!route || s.route === route) && (!Number.isFinite(since) || s.at >= since));
    const groups = new Map();
    const calls = new Map();
    for (const s of samples) {
      if (s.callId) {
        if (!calls.has(s.callId)) calls.set(s.callId, []);
        calls.get(s.callId).push(s);
      }
      if (s.kind === 'first-answer') continue;
      const key = s.route + ' ' + s.kind;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return {
      samples: samples.length, kept: state.samples.length, limit,
      groups: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([, list]) => ({ route: list[0].route, kind: list[0].kind,
        models: [...new Set(list.map((s) => s.model).filter(Boolean))], ...figures(list) })),
      calls: [...calls].map(([callId, list]) => {
        const requests = list.filter((s) => s.kind !== 'first-answer');
        // A missing counter makes the total unknown. A reported zero remains zero.
        const total = (key) => requests.length && requests.every((s) => num(s[key]) !== null)
          ? sum(requests.map((s) => s[key])) : null;
        const inputTokens = total('inputTokens'), cachedInputTokens = total('cachedInputTokens');
        const byKind = {};
        for (const { kind } of requests) byKind[kind] = (byKind[kind] || 0) + 1;
        return { callId, requests: requests.length, byKind, inputTokens, cachedInputTokens,
          uncachedInputTokens: inputTokens !== null && cachedInputTokens !== null ? inputTokens - cachedInputTokens : null,
          cacheWriteTokens: total('cacheWriteTokens'), outputTokens: total('outputTokens'), estimatedCost: total('estimatedCost'),
          firstAnswerMs: list.find((s) => s.kind === 'first-answer')?.latencyMs ?? null };
      }),
      endpoints: Object.entries(state.endpoints).filter(([, e]) => !route || e.route === route).map(([key, e]) => ({ key, ...e })),
    };
  }

  // What an endpoint (base URL and model) has shown of its cache counters, learned per response.
  const endpoint = (key) => load().endpoints[key] ?? null;
  function observe(key, { route = 'openai', profile, reportsCached, reportsWrites }) {
    const state = load();
    const before = state.endpoints[key] ?? { route, profile, responses: 0, withCounters: 0, withWrites: 0 };
    const next = { ...before, route, profile, responses: before.responses + 1,
      withCounters: before.withCounters + (reportsCached ? 1 : 0), withWrites: before.withWrites + (reportsWrites ? 1 : 0),
      reportsCounters: before.withCounters + (reportsCached ? 1 : 0) > 0, lastSeen: now() };
    delete state.endpoints[key];
    state.endpoints[key] = next;
    const keys = Object.keys(state.endpoints);
    for (const old of keys.slice(0, Math.max(0, keys.length - ENDPOINTS))) delete state.endpoints[old];
    store(state);
    return next;
  }

  const clear = () => store({ samples: [], endpoints: load().endpoints });
  return { record, summary, endpoint, observe, clear };
}

function registerCacheMetrics({ add, metrics }) {
  add('cache.metrics', { route: { type: 'string', enum: ROUTES }, since: { type: 'string' } }, [], (a) => {
    const since = a.since === undefined ? undefined : Date.parse(a.since);
    if (a.since !== undefined && !Number.isFinite(since)) throw Error('since must be an ISO date');
    return metrics.summary({ route: a.route, since });
  }, 'Read prompt-cache measurements per model route and request kind: requests, hit rate, cached share of input tokens, median latency, estimated input cost, and requests whose provider reported no cache counters. Call totals include helper priming, uncached input and handoff-to-answer delivery time when observed.');
}

module.exports = { createCacheMetrics, registerCacheMetrics, KINDS: KINDS_ };
