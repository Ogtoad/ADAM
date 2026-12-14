// Model providers and routing. The host is the credential broker: the API key is kept in the
// Secrets Wallet (a 0600 file when there is none) and never leaves this process. A dispatched helper's assignment is completed
// here, by the provider and model chosen for the helper's role.
//
// Providers: Codex (the signed-in app-server, as used for voice), Claude (the signed-in Claude
// Code CLI in print mode) and one OpenAI-compatible chat-completions endpoint with an API key,
// which covers OpenAI, Anthropic's compatible endpoint, and servers of the user's own.
const { failed } = require('../helpers/tool-feedback.cjs');
const fs = require('node:fs');
const path = require('node:path');
const processes = require('../../runtime/processes.cjs');
const crypto = require('node:crypto');
const { detached } = require('../../runtime/cancel.cjs');
const endpointCache = require('./endpoint-cache.cjs');

const KINDS = ['codex', 'claude', 'openai'];
// The routes: which provider and model a job runs on. worker: dispatched helpers. wake: the
// turns a trigger or a waking signal starts. assistant: the model that thinks for a voice call
// (which providers it can be depends on who opens the call's session, voice/session.cjs).
const ROLES = ['worker', 'wake', 'assistant'];
// The kinds of task a session can be started for (helpers/call-roles.cjs SCOPES) that may have a model of their own.
const SCOPES = ['canvas', 'widgets', 'research', 'browser', 'system'];
// The routes whose runs are dispatched: these must be usable for dispatch to be on.
const DISPATCHED = ['worker', 'wake'];
// The roles that run at low effort unless the user chose one (Settings, Models): the helper of a
// call and the workers it starts. At the model's own default most of what they wrote was
// thinking nobody reads (about 700 of a coordinator turn's 1,100 tokens, and 2,700 before a
// worker's first step, in calls of 2026-12-13), and the user waits for it.
const LOW_BY_DEFAULT = ['assistant', 'worker'];
// How long a run waits to learn whether its model takes low effort, the first time it is asked.
const EFFORTS_WAIT_MS = 1500;
const LABELS = { codex: 'Codex', claude: 'Claude', openai: 'OpenAI-compatible endpoint' };
const CLAUDE_MODELS = [
  { id: '', label: 'Claude Code default' },
  { id: 'opus', label: 'Opus (latest)' }, { id: 'sonnet', label: 'Sonnet (latest)' }, { id: 'haiku', label: 'Haiku (latest)' },
  { id: 'claude-fable-5-2', label: 'Claude Fable 5.2' }, { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' }, { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
];
// A turn that uses tools takes longer.
// How long the answer to who thinks for a call is kept before the providers are asked again.
const THINKING_KEPT_MS = 60000;
// The small models (createModels, small): Claude's, and the words that name one elsewhere.
const SMALL_CLAUDE = 'claude-haiku-5-5';
const SMALL_NAME = /(?:^|[-./:])(?:nano|mini|haiku|flash|lite|small|spark)(?=$|[-.:])/i;
const LIMITS = { prompt: 64000, system: 48000, output: 16000, timeoutMs: 120000, toolTimeoutMs: 480000, toolCalls: 40, toolResult: 200000 };
// How long Codex waits for one Adam tool call: longer than Adam takes to answer any call.
const MCP_TOOL_TIMEOUT_SEC = 180;
const str = (v, max = 200) => typeof v === 'string' && v.length <= max;

// What the claude CLI is started with. ENABLE_TOOL_SEARCH false: Adam's tools are in the session
// from its first turn. By default the CLI holds a server's tools back and the model fetches them
// with a ToolSearch call first, which was a model turn of 1.4 to 3.4 s at the start of five of six
// workers in a call of 2026-12-13, with the user waiting.
function claudeEnv() {
  const env = { ...process.env, ENABLE_TOOL_SEARCH: 'false' };
  delete env.CLAUDECODE;
  return env;
}

// Runs the claude CLI with stdin input, as a process tree under the process law (processes.cjs): it
// belongs to the run whose completion started it (its scope), and an abort ends the whole tree. Resolves with what it printed and its exit code: the CLI
// reports failures (an expired login, a quota) as JSON with is_error and a non-zero exit.
function defaultClaudeRunner({ args, input = '', cwd, signal }) {
  return new Promise((resolve, reject) => {
    const env = claudeEnv();
    const child = processes.launch('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env, scope: true });
    const stop = () => processes.killTree(child);
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    child.once('close', () => signal?.removeEventListener('abort', stop));
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ stdout, stderr, code }));
    // A CLI can exit before it reads stdin. Its close event still carries the exit status.
    child.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
    child.stdin.end(input);
  });
}

// Runs the claude CLI as a stream: what it is told is written to it line by line while it works,
// and what it does comes back message by message. A message written while it is working is
// taken in at its next step (after the tool result it is waiting for), not at once; the CLI
// says so by sending the message back (--replay-user-messages). Same process law as above.
// Answers { send(message), end(), closed }: closed resolves with { code, stderr, stray } (stray:
// what it printed that was not a message).
// owner: a process kept past the run that started it belongs to that owner (processes.cjs).
function defaultClaudeStream({ args, cwd, signal, onMessage, owner = null }) {
  const env = claudeEnv();
  const child = processes.launch('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env, scope: true, ...(owner ? { owner } : {}) });
  const stop = () => processes.killTree(child);
  if (signal?.aborted) stop();
  signal?.addEventListener('abort', stop, { once: true });
  let buffer = '';
  let stray = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
      const line = buffer.slice(0, at);
      let message = null;
      try { message = JSON.parse(line); } catch { stray = (stray + line + '\n').slice(-2000); }
      if (message && typeof message === 'object') try { onMessage(message); } catch {}
    }
  });
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  child.stdin.on('error', () => {});
  const closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => { signal?.removeEventListener('abort', stop); resolve({ code, stderr, stray: stray + buffer }); });
  });
  return {
    send: (message) => { if (child.stdin.writable) child.stdin.write(JSON.stringify(message) + '\n'); },
    end: () => { if (child.stdin.writable) child.stdin.end(); },
    closed,
  };
}

// stateDir: a folder for Claude's scratch working directory (the book's runtime folder). doc: where
// the settings are kept (the book's "models" document); without one, models.json in stateDir.
function createModels({ stateDir, doc, fetch: fetchImpl = globalThis.fetch, codexClient = null,
  claudeRunner = defaultClaudeRunner, claudeStream = defaultClaudeStream, openUrl = null, notify = () => {}, keyStore = null, cacheMetrics = null, forgetClaude = null, callSessions = null, forgetCodex = null }) {
  // keyStore { read(), write(value) }: where the endpoint’s API key lives instead of this file
  // (the Secrets Wallet).
  const store = require('../../books/librorum-file.cjs').documentOf({ doc, file: path.join(stateDir, 'models.json') });
  let config = load();
  // The endpoint's key as it is now: with a keyStore (the Secrets Wallet) it is read there each
  // time, so a key added, replaced or removed in the wallet counts at once.
  const keyNow = () => { if (!keyStore) return config.providers.openai.apiKey; try { return keyStore.read() || ''; } catch { return ''; } };

  function load() {
    try {
      return normalize(store.read());
    } catch (error) {
      if (error.code !== 'ENOENT') notify({ kind: 'mark', label: 'Model settings could not be read' });
      return normalize({});
    }
  }
  // A route that names no known provider goes to Codex, the default.
  function normalize(saved) {
    const openai = saved.providers?.openai ?? {};
    const providers = { openai: {
      baseUrl: str(openai.baseUrl, 400) && openai.baseUrl ? openai.baseUrl : 'https://api.openai.com/v1',
      apiKey: str(openai.apiKey, 4096) ? openai.apiKey : '',
    } };
    const routes = {};
    for (const role of ROLES) {
      // A book from before waking had a route of its own runs those turns where its helpers run.
      const given = saved.routes?.[role] ?? (role === 'wake' ? saved.routes?.worker : undefined);
      const known = KINDS.includes(given?.provider);
      routes[role] = { provider: known ? given.provider : 'codex', model: known && str(given.model, 200) ? given.model : '',
        // Who runs the steps between tool calls on Codex or Claude: that tool's own agent, or Adam
        // (completeOwnLoop). On the endpoint it is always Adam.
        ...(known && typeof given.effort === 'string' && /^[a-z0-9_-]{1,40}$/i.test(given.effort) ? { effort: given.effort } : {}),
        ...(known && given.provider !== 'openai' && given.loop === 'own' ? { loop: 'own' } : {}) };
    }
    // A scope's workers (sessions.dispatch scope) may run on a model of their own; a scope not
    // named here runs on the dispatch model (routes.worker).
    const scopes = {};
    for (const scope of SCOPES) {
      // (canvas was saved as page until 2026-12-13: a choice made under that name is kept.)
      const given = saved.scopes?.[scope] ?? (scope === 'canvas' ? saved.scopes?.page : undefined);
      if (!given || !KINDS.includes(given.provider)) continue;
      scopes[scope] = { provider: given.provider, model: str(given.model, 200) ? given.model : '', ...(typeof given.effort === 'string' && /^[a-z0-9_-]{1,40}$/i.test(given.effort) ? { effort: given.effort } : {}) };
    }
    return { providers, routes, scopes };
  }
  function persist() {
    const stored = keyStore ? { ...config, providers: { openai: { baseUrl: config.providers.openai.baseUrl } } } : config;
    store.write(stored);
  }

  // What the renderer may see: no key material, only whether a key is set.
  function read() {
    return {
      routes: structuredClone(config.routes),
      providers: { openai: { baseUrl: config.providers.openai.baseUrl, hasKey: Boolean(keyNow()), ...(keyStore?.name ? { keyName: keyStore.name, keyUse: keyStore.use, keyVariable: keyStore.variable } : {}) } },
      scopes: structuredClone(config.scopes),
      kinds: KINDS.map((id) => ({ id, label: LABELS[id] })),
    };
  }

  function connectionSettings(openai) {
    const result = { ...config.providers.openai, apiKey: keyNow() };
    if (openai?.baseUrl !== undefined) {
      let url;
      try { url = new URL(String(openai.baseUrl)); } catch { throw Error('Enter a valid base URL'); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Error('Enter an HTTP(S) base URL without credentials');
      result.baseUrl = url.href.replace(/\/+$/, '');
    }
    if (openai?.apiKey !== undefined && openai.apiKey !== '') {
      if (!str(openai.apiKey, 4096)) throw Error('API key is too long');
      result.apiKey = openai.apiKey === '-' ? '' : openai.apiKey.trim();
    }
    return result;
  }

  // A blank apiKey keeps the stored one; the literal "-" clears it. Routes are optional, so
  // connection settings can be saved (and tested) before anything is routed to them.
  function save(input = {}) {
    const next = structuredClone(config);
    const openai = input.providers?.openai;
    next.providers.openai = connectionSettings(openai);
    for (const role of ROLES) {
      const route = input.routes?.[role];
      if (route === undefined) continue;
      if (!route || !KINDS.includes(route.provider)) throw Error('Unknown provider for the ' + role);
      if (route.model !== undefined && !str(route.model, 200)) throw Error('Invalid model for the ' + role);
      if (route.loop !== undefined && !['own', 'provider', ''].includes(route.loop)) throw Error('Unknown choice of who runs the steps for the ' + role);
      if (route.effort && !/^[a-z0-9_-]{1,40}$/i.test(route.effort)) throw Error('Invalid reasoning effort');
      next.routes[role] = { provider: route.provider, model: (route.model ?? '').trim(), ...(route.effort ? { effort: route.effort } : {}), ...(route.provider !== 'openai' && route.loop === 'own' ? { loop: 'own' } : {}) };
    }
    for (const [scope, route] of Object.entries(input.scopes ?? {})) {
      if (!SCOPES.includes(scope)) throw Error('Unknown scope ' + scope + '. Scopes: ' + SCOPES.join(', '));
      if (route === null || route?.provider === '') { delete next.scopes[scope]; continue; }
      if (!KINDS.includes(route?.provider)) throw Error('Unknown provider for the ' + scope + ' workers');
      if (route.model !== undefined && !str(route.model, 200)) throw Error('Invalid model for the ' + scope + ' workers');
      if (route.effort && !/^[a-z0-9_-]{1,40}$/i.test(route.effort)) throw Error('Invalid reasoning effort');
      if (route.provider === 'openai' && !next.providers.openai.apiKey) throw Error('Set an API key before running the ' + scope + ' workers on the OpenAI-compatible endpoint');
      if (route.provider === 'openai' && !(route.model ?? '').trim()) throw Error('Choose a model for the ' + scope + ' workers on the OpenAI-compatible endpoint');
      next.scopes[scope] = { provider: route.provider, model: (route.model ?? '').trim(), ...(route.effort ? { effort: route.effort } : {}) };
    }
    for (const role of ROLES) {
      const { provider, model } = next.routes[role];
      if (provider === 'openai' && !next.providers.openai.apiKey) throw Error('Set an API key before routing the ' + role + ' to the OpenAI-compatible endpoint');
      if (provider === 'openai' && !model) throw Error('Choose a model for the ' + role + ' on the OpenAI-compatible endpoint');
    }
    const keyChanged = next.providers.openai.apiKey !== keyNow();
    cachedChoices = null;
    config = next;
    if (keyStore && keyChanged) keyStore.write(config.providers.openai.apiKey);
    persist();
    return read();
  }

  // A route as it is used now: the book's, or what stands in for it while the book's cannot
  // answer on this machine (thinking, below). A stand-in is never saved.
  const standIn = {};
  const at = (role) => { const known = ROLES.includes(role) ? role : 'worker'; return standIn[known] ?? config.routes[known]; };
  const routeFor = (role, selection) => selection?.provider ?? at(role).provider;
  // What a scope's workers run on when nothing else is asked for (sessions.dispatch scope): the
  // scope's own model, or null for the dispatch model.
  const scopeSelection = (scope) => (config.scopes?.[scope] ? { ...config.scopes[scope] } : null);
  const route = (role) => ({ ...at(role) });
  // Who runs the steps between a run's tool calls on a route: Adam (the endpoint always; Codex
  // or Claude when the route says so), or the provider's own agent.
  const stepsBy = (role, selection) => { const found = at(role), provider = routeFor(role, selection); return provider === 'openai' || (provider === found.provider && found.loop === 'own') ? 'adam' : 'provider'; };
  // The endpoint and its key, for the host's own use of it (a voice session Adam opens itself,
  // voice/port/port-server.cjs). Never given to the page or an agent.
  const endpoint = () => ({ baseUrl: config.providers.openai.baseUrl, apiKey: keyNow() });
  // Dispatch is possible when every role has a usable provider.
  const enabled = () => DISPATCHED.every((role) => {
    const { provider, model } = config.routes[role];
    if (provider === 'openai') return Boolean(keyNow() && model);
    return true;
  });

  async function http(method, url, headers, body, signal) {
    const response = await fetchImpl(url, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}), signal });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!response.ok) {
      const detail = data?.error?.message ?? data?.message ?? text.slice(0, 200);
      throw Error('Endpoint returned ' + response.status + (detail ? ': ' + detail : ''));
    }
    return data;
  }
  const bearer = () => ({ authorization: 'Bearer ' + keyNow() });

  // Tool names a provider accepts: letters, digits, _ and -. Operations have dots.
  const toolName = (operation) => operation.replace(/[^A-Za-z0-9_-]/g, '_');
  // The same value with every object's keys in one order, so a schema built in a different order
  // serialises to the same bytes. Array order is meaning (required, enum) and is kept.
  const canonical = (value) => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => [k, canonical(value[k])]))
      : value;
  // One endpoint request's counts and timing for the cache metrics; never its text. A metrics
  // failure is not the completion's failure.
  function measureRequest({ baseUrl, model, profile, kind, step, data, latencyMs, callId }) {
    if (!cacheMetrics || !kind) return;
    try {
      const usage = endpointCache.readUsage(data?.usage);
      cacheMetrics.observe(baseUrl + ' ' + model, { route: 'openai', profile: profile.id, reportsCached: !usage.countersMissing, reportsWrites: usage.cacheWriteTokens !== null });
      cacheMetrics.record({ route: 'openai', model, kind, step, callId, ...usage, latencyMs, estimatedCost: endpointCache.inputCost(profile, usage),
        belowMinimum: Boolean(profile.minPrefixTokens && usage.inputTokens !== null && usage.inputTokens < profile.minPrefixTokens) });
    } catch (error) { notify({ kind: 'mark', label: 'Cache metrics could not be recorded: ' + error.message }); }
  }
  // The endpoint is called by this process, so the caller's tools are offered as functions and
  // each call the model makes is run here, until it answers in text.
  // The provider can reuse an unchanged prompt prefix (endpoint-cache.cjs), so every request of
  // one loop repeats the one before it byte for byte and only appends: tools sorted by name with
  // canonical schemas, then the fixed system text and the assignment, then each assistant turn
  // and its tool results in order. `messages` is the body's last field, so a request's bytes up
  // to the end of its messages are a prefix of the next request's.
  // cacheKey: an assignment's routing key, sent only to an endpoint whose profile has one.
  // measure: the metrics kind of these requests, or null to record none.
  async function completeOpenAI({ system, prompt, maxTokens, model, effort, signal, tools, callTool, cacheKey, callId, connection = config.providers.openai, measure = 'tool-loop' }) {
    const { baseUrl, apiKey } = connection;
    if (!apiKey) throw Error('The OpenAI-compatible API key is not set');
    if (!model) throw Error('Choose a model for the OpenAI-compatible endpoint');
    const profile = endpointCache.profileFor(baseUrl);
    const messages = [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content: prompt }];
    const byName = new Map((tools ?? []).map((tool) => [toolName(tool.name), tool]));
    const functions = [...byName].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([name, tool]) => canonical({ type: 'function', function: { name, description: tool.description, parameters: tool.inputSchema } }));
    const keyed = profile.cacheKeyField && typeof cacheKey === 'string' && cacheKey ? { [profile.cacheKeyField]: cacheKey.slice(0, 64) } : {};
    const text = (content) => typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('');
    for (let calls = 0, step = 0; ; step++) {
      const started = Date.now();
      const data = await http('POST', baseUrl + '/chat/completions', { authorization: 'Bearer ' + apiKey }, { model, ...(profile.id === 'openai' ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }), ...(effort ? { reasoning_effort: effort } : {}), ...(functions.length ? { tools: functions } : {}), ...keyed, messages }, signal);
      measureRequest({ baseUrl, model, profile, kind: measure, step, data, callId, latencyMs: Date.now() - started });
      const message = data?.choices?.[0]?.message;
      const asked = functions.length && Array.isArray(message?.tool_calls) ? message.tool_calls : [];
      if (!asked.length) return text(message?.content);
      messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: asked });
      for (const call of asked) {
        const tool = byName.get(call.function?.name);
        let content;
        if (!tool) content = 'Unknown tool ' + call.function?.name + '. Tools: ' + [...byName.keys()].join(', ');
        else if (++calls > LIMITS.toolCalls) content = 'Too many tool calls in one turn; finish with what you have.';
        else {
          try { content = JSON.stringify(await callTool(tool.name, JSON.parse(call.function.arguments || '{}')) ?? null).slice(0, LIMITS.toolResult); }
          catch (error) { content = failed(tool.name, error); }
        }
        messages.push({ role: 'tool', tool_call_id: call.id, content });
      }
    }
  }

  // Adam's own steps on Codex or Claude (a route with loop 'own'). Those sign-ins give no API
  // that takes tool definitions, and both tools are agents with a loop of their own; here the
  // provider only writes text. Each step is one plain completion, with no tools of the
  // provider's and nothing kept: it is shown the assignment and everything done so far, and
  // answers with one tool call written as a line of text, or with the final answer. Adam runs
  // the call (through the same broker as on the endpoint, so every step is in the run's log)
  // and asks again. The run has the workspace tools only, as on the endpoint.
  const OWN_LINE = /^\s*ADAM_TOOL\s+(\{.*\})\s*$/;
  const OWN_LIMITS = { result: 20000, transcript: 180000, calls: 12 };
  // The calls of one reply: a line each. A reply with none is the final answer.
  function ownCalls(reply) {
    const lines = reply.replace(/^\s*```\w*\s*$/gm, '').split('\n');
    const found = lines.map((line) => OWN_LINE.exec(line)?.[1]).filter(Boolean);
    if (found.length) return found;
    // One call written over several lines.
    const whole = /^\s*(?:```\w*\s*)?ADAM_TOOL\s+(\{[\s\S]*\})\s*(?:```)?\s*$/.exec(reply);
    return whole ? [whole[1]] : [];
  }
  function ownRules(tools) {
    const catalog = tools.map((tool) => '- ' + tool.name + ': ' + String(tool.description ?? '').replace(/\s+/g, ' ').slice(0, 600) +
      '\n  arguments (JSON Schema): ' + JSON.stringify(tool.inputSchema ?? { type: 'object', properties: {} })).join('\n');
    return ['You work step by step, and Adam runs each step for you. You have no tools of your own here: do not try to read files, run commands or search by yourself.',
      'To use a tool, reply with a line of exactly this form and nothing else:\nADAM_TOOL {"name": "<tool name>", "arguments": { ... }}',
      'A step may hold several calls, one such line each (up to ' + OWN_LIMITS.calls + '): every call whose arguments you already know belongs in the same step. They run in the order written, each to its end before the next, so a step can change something and then read the outcome. Only a call that needs the result of another waits for the next step. Every step is time the user waits: take as few as the work needs.',
      'You are then shown each result and asked again. When the assignment is done, or cannot be done, reply with your final answer as plain text instead, and no ADAM_TOOL line.',
      'The tools:\n' + catalog].join('\n\n');
  }
  async function completeOwnLoop({ kind, callId, system, prompt, model, effort, signal, tools, callTool }) {
    const byName = new Map(tools.map((tool) => [tool.name, tool]));
    const ordered = [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const instructions = [system, ownRules(ordered)].filter(Boolean).join('\n\n');
    const write = kind === 'claude' ? completeClaude : completeCodex;
    const steps = [];
    let usage;
    for (let calls = 0, rounds = 0; ; rounds++) {
      // The oldest results go first when what was done no longer fits.
      let done = steps.map((step, index) => (index + 1) + '. You called ' + step.name + ' with ' + step.args + '\n   Result: ' + step.result);
      while (done.length > 1 && done.join('\n').length > OWN_LIMITS.transcript) done = ['(earlier steps left out)', ...done.slice(2)];
      const asked = 'The assignment:\n' + prompt + (done.length ? '\n\nWhat you have done so far:\n' + done.join('\n') + '\n\nReply with the next ADAM_TOOL lines, or with your final answer.' : '');
      const started = Date.now();
      const out = await write({ system: instructions, prompt: asked, model, effort, signal, session: {} });
      measureSession(kind, model, 'fresh', started, out?.usage, callId);
      if (out?.usage) usage = out.usage;
      const reply = String(typeof out === 'string' || out == null ? out ?? '' : out.text ?? '').trim();
      const found = ownCalls(reply);
      if (!found.length) return { text: reply, usage };
      for (const [index, written] of found.entries()) {
        let name = '?', args = {}, result;
        try {
          const call = JSON.parse(written);
          name = String(call.name ?? '?');
          args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
          const tool = byName.get(name);
          if (!tool) result = 'Unknown tool ' + name + '. Tools: ' + [...byName.keys()].join(', ');
          else if (index >= OWN_LIMITS.calls) result = 'Not run: a step holds at most ' + OWN_LIMITS.calls + ' calls. Give it again in the next step.';
          else if (++calls > LIMITS.toolCalls) result = 'Too many tool calls in one turn; finish with what you have.';
          else {
            try { result = JSON.stringify(await callTool(tool.name, args) ?? null); }
            catch (error) { result = failed(name, error); }
          }
        } catch { result = 'That ADAM_TOOL line was not valid JSON; write {"name": ..., "arguments": {...}} on one line.'; }
        steps.push({ name, args: JSON.stringify(args).slice(0, 2000), result: String(result).slice(0, OWN_LIMITS.result) });
      }
      // A model that keeps writing calls that cannot run is stopped by the same limit.
      if (rounds > LIMITS.toolCalls + 8 || steps.length > 2 * LIMITS.toolCalls + 8) return { text: 'Stopped after ' + steps.length + ' steps without a final answer.', usage };
    }
  }

  // Claude Code in print mode, no tools that act, no settings. A completion is stateless unless
  // the caller keeps its session (session.keep): it then runs under a session id of its own, and
  // a related follow-up passes --resume with that id, from the same working directory, with the
  // same model, system prompt and tools, so Claude Code can reuse the conversation's cache.
  const claudeDir = path.join(stateDir, 'claude-workspace');
  // mcp: a server ({ command, args, env }) holding the caller's tools; Claude connects to it and
  // may use everything it offers, and still none of its own tools that act.
  // workspace: the user's folder. A run that works there gets Claude's own file and command
  // tools in it, under Claude's own permission rules; without one nothing of Claude's acts.
  // live: { attach(tell), status(text) }. The completion then runs as a stream. tell(text), given
  // through attach while it works (attach(null) when it has ended), hands the run something more
  // while it is working: it is taken in at its next step and tell answers true, or false when
  // the run has already ended. status(text): what it wrote before a step, as it works.
  // A call has one Claude transcript containing shared context only. Independent turns fork it
  // with persistence disabled. Dispatched task continuations carry their own explicit parent.
  const calls = new Map();
  // A Claude process does its starting up when it is given its first prompt, not when it is
  // launched (measured 2026-12-11: 1.5 to 1.8 s for a first answer however long it had stood
  // ready, 0.7 to 1.0 s for every answer after). So what is kept warm is a process that has
  // answered: the process of a session that will be given more (a kept session by its id; the
  // coordinator of a call by warmKey) stays open after its turn, and the session's next turn is
  // written to it as its next message. It is closed when it has not been given a turn for
  // CLAUDE_WARM_MS, when its session is forgotten, when the call ends (cool), or when a turn in
  // it is stopped or fails. Each belongs to warmOwner, not to the run that happened to start it.
  const CLAUDE_WARM_MS = 10 * 60 * 1000;
  const CLAUDE_WARM_MOST = 4;
  const warmOwner = new processes.Owner('kept Claude sessions');
  const warmClaude = new Map();
  // (Tests that give only a one-shot runner are not handed to a real process.)
  const keepsClaude = !(claudeRunner !== defaultClaudeRunner && claudeStream === defaultClaudeStream);
  const coolClaude = (key) => {
    const entry = warmClaude.get(key);
    if (!entry) return;
    warmClaude.delete(key);
    clearTimeout(entry.timer);
    entry.stop();
  };
  const coolClaudeWhere = (test) => { for (const key of [...warmClaude.keys()]) if (test(key)) coolClaude(key); };
  function openClaude(key, sig, args, cwd) {
    const controller = new AbortController();
    const entry = { key, sig, busy: true, dead: false, handler: null, onClosed: null, timer: null, covered: 0, turns: 0, free: null, release: null };
    entry.stop = () => controller.abort();
    entry.stream = claudeStream({ args, cwd, signal: controller.signal, owner: warmOwner, onMessage: (message) => { try { entry.handler?.(message); } catch {} } });
    const gone = (end) => { entry.dead = true; clearTimeout(entry.timer); if (warmClaude.get(key) === entry) warmClaude.delete(key); entry.release?.(); const told = entry.onClosed; entry.onClosed = null; told?.(end); };
    entry.stream.closed.then(gone, (error) => gone({ code: 1, stderr: String(error?.message ?? error), stray: '' }));
    // Busy until its turn has ended; then it rests, ready for the next, for CLAUDE_WARM_MS.
    entry.take = () => { entry.busy = true; clearTimeout(entry.timer); entry.free = new Promise((resolve) => { entry.release = resolve; }); };
    entry.rest = () => { entry.busy = false; entry.handler = null; entry.onClosed = null; entry.turns++; entry.release?.(); entry.timer = setTimeout(() => coolClaude(key), CLAUDE_WARM_MS); entry.timer.unref?.(); };
    // (No more than CLAUDE_WARM_MOST rest at once: the one that has rested longest goes.)
    const rest = entry.rest;
    entry.rest = () => { rest(); entry.rested = Date.now(); const idle = [...warmClaude.values()].filter((other) => !other.busy).sort((x, y) => x.rested - y.rested); for (const other of idle.slice(0, Math.max(0, idle.length - CLAUDE_WARM_MOST))) coolClaude(other.key); };
    entry.take();
    return entry;
  }
  // The sessions kept for the calls now, by provider, are named in the book as long as they
  // exist (callSessions: its document { read, write }). They are removed when their call ends;
  // an Adam that was stopped in the middle of a call could not, and the next one that opens the
  // book reads their ids there and removes them (sweep).
  let named = null;
  // Codex threads that should be gone and could not be removed: named until they are.
  const stuck = new Set();
  const kept = () => ({ codex: warm ? [...warm.bases.values()].map((base) => base.threadId).filter(Boolean) : [], claude: [...new Set([...calls.values()].map((anchor) => anchor.id).concat([...starting]))] });
  function remember() {
    if (!callSessions) return;
    const now = kept();
    now.codex = [...new Set([...now.codex, ...stuck])].sort();
    now.claude = [...new Set(now.claude)].sort();
    const text = JSON.stringify(now);
    if (text === named) return;
    try { callSessions.write(now); named = text; } catch {}
  }
  // What an earlier run of Adam left: every session the book names that is not of a call now.
  async function sweep() {
    if (!callSessions) return { removed: 0, left: 0 };
    let was = null;
    try { was = callSessions.read(); } catch {}
    const ids = (kind) => (Array.isArray(was?.[kind]) ? was[kind] : []).filter((id) => typeof id === 'string' && id && !kept()[kind].includes(id));
    const claude = ids('claude'), codex = ids('codex');
    if (!claude.length && !codex.length) return { removed: 0, left: 0 };
    forget(claude);
    const failed = [];
    if (codex.length) {
      try {
        const report = await (forgetCodex ?? ((list) => require('./provider-sessions.cjs').createSessionPurge({ codexClient }).purge(list.map((id) => ({ provider: 'codex', id })))))(codex);
        failed.push(...(report?.failed ?? []).map((entry) => entry.id));
      } catch { failed.push(...codex); }
    }
    for (const id of codex) stuck.delete(id);
    for (const id of failed) stuck.add(id);
    remember();
    return { removed: claude.length + codex.length - failed.length, left: failed.length };
  }
  const forget = (ids) => {
    if (!ids.length) return;
    for (const id of ids) coolClaude('session:' + id);
    try { (forgetClaude ?? ((list) => require('./provider-sessions.cjs').createSessionPurge().purge(list.map((id) => ({ provider: 'claude', id })))))(ids); } catch {}
  };
  // The call ended: nothing of its turns stays with Claude Code.
  function endCalls() {
    const ids = [...calls.values()].map((anchor) => anchor.id);
    calls.clear();
    forget(ids);
    remember();
  }
  // A session of a call is named in the book from the moment it is started, since Adam chooses
  // its id (a fork takes --session-id too), so one that Adam did not live to see end is found.
  const starting = new Set();
  async function claudeAnchor(base, print, record, { system, model, workspace, signal }) {
    let anchor = calls.get(base);
    if (anchor?.print === print) return anchor.ready;
    if (anchor) forget([anchor.id]);
    anchor = { id: crypto.randomUUID(), covered: record.length, print };
    calls.set(base, anchor);
    starting.add(anchor.id);
    remember();
    anchor.ready = (async () => {
      const started = Date.now();
      let usage;
      try {
        // This setup request holds the shared prefix and has no workspace or MCP tools.
        const result = await claudeRunner({ args: ['-p', '--session-id', anchor.id, '--output-format', 'json',
          '--strict-mcp-config', '--setting-sources', '', '--tools', '', ...(system ? ['--system-prompt', system] : []),
          ...(model ? ['--model', model] : [])], cwd: workspace || claudeDir, signal,
          input: withRecord(record, 'These are background notes for a later helper. Reply only READY.') });
        const data = JSON.parse(result.stdout);
        usage = claudeUsage(data);
        if (result.code || data.is_error || data.session_id !== anchor.id) throw Error('Claude could not prepare the call session');
        return anchor;
      } catch (error) {
        if (calls.get(base) === anchor) calls.delete(base);
        throw error;
      } finally {
        measureSession('claude', model, 'prime', started, usage, base);
        starting.delete(anchor.id);
        if (calls.get(base) !== anchor) forget([anchor.id]);
        remember();
      }
    })();
    return anchor.ready;
  }
  async function completeClaude({ system, prompt, model, effort, signal, mcp, workspace, session = {}, live = null, base = null, record = null, print = '' }) {
    const asked = prompt;
    fs.mkdirSync(claudeDir, { recursive: true, mode: 0o700 });
    const allowed = [...(mcp ? ['mcp__adam'] : []), ...(workspace ? [...(session.noCommands ? [] : ['Bash']), 'Read', 'Edit', 'Write', 'Glob', 'Grep'] : [])];
    // Not --bare: that mode reads only an API key and ignores the signed-in account, which is
    // the login this provider exists to use. Settings and other MCP servers are switched off
    // by the flags below instead.
    const common = ['--strict-mcp-config', ...(session.coordinator ? ['--tools', ''] : []), ...(effort ? ['--effort', effort] : []),
      ...(mcp ? ['--mcp-config', JSON.stringify({ mcpServers: { adam: { type: 'stdio', ...mcp } } })] : []),
      ...(allowed.length ? ['--allowedTools', allowed.join(',')] : []),
      '--setting-sources', '',
      ...(workspace ? ['--permission-mode', 'acceptEdits', '--disallowedTools', session.noCommands ? 'Agent,Bash' : 'Agent'] : ['--restricted', '--disallowedTools', 'Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch,Agent']),
      ...(system ? ['--system-prompt', system] : []), ...(model ? ['--model', model] : [])];
    // The call's setup session, when it is ready: a turn does not wait for it to be made (about
    // 2 s, measured on the first turn of a call). That turn goes as a session of its own, told the
    // whole record; the turns after it fork the setup session.
    let parent = null;
    if (!session.id && base && record?.length) {
      const ready = claudeAnchor(base, print, record, { system, model, workspace, signal: AbortSignal.timeout(120000) });
      ready.catch(() => {});
      const pending = Symbol('pending');
      const settled = await Promise.race([ready.catch(() => null), new Promise((resolve) => setImmediate(() => resolve(pending)))]);
      if (settled && settled !== pending) parent = settled;
      signal?.throwIfAborted();
    }
    if (record?.length) prompt = parent ? withRecord(record.slice(parent.covered), asked) : withRecord(record, asked);
    // The session's process, when it is kept open (warmClaude): the same instructions, tools and
    // folder, or it is closed and this turn starts one. A turn still ending in it (one that a
    // batch ended early) is waited for briefly.
    const sig = JSON.stringify([common, workspace || claudeDir]);
    const keyOf = (id) => (!keepsClaude || parent ? null : session.warmKey ?? (session.keep && id ? 'session:' + id : null));
    const heldFor = async (id) => {
      const key = keyOf(id);
      const entry = key ? warmClaude.get(key) : null;
      if (!entry) return null;
      if (entry.busy) await Promise.race([entry.free, new Promise((resolve) => setTimeout(resolve, 15000).unref?.())]);
      if (entry.dead || entry.busy || entry.sig !== sig || warmClaude.get(key) !== entry) { coolClaude(key); return null; }
      return entry;
    };
    const attempt = async (resumeId) => {
      const warm = await heldFor(resumeId);
      signal?.throwIfAborted();
      if (warm) {
        // Its next turn, in the process that has the turns before it. (Of a call's record, only what is new to it.)
        warm.take();
        session.onId?.(resumeId);
        const text = record?.length && session.warmKey ? withRecord(record.slice(warm.covered), asked) : prompt;
        const out = await turnOn(warm, text, true);
        if (!out.code && record?.length) warm.covered = record.length;
        return { ...out, id: resumeId, warm: true };
      }
      const id = session.keep && (!resumeId || session.fork) ? crypto.randomUUID() : resumeId;
      const persistence = parent ? ['--resume', parent.id, '--fork-session', '--no-session-persistence']
        : resumeId && session.fork ? ['--resume', resumeId, '--fork-session', '--session-id', id]
        : resumeId ? ['--resume', resumeId] : id ? ['--session-id', id] : ['--no-session-persistence'];
      if (id) session.onId?.(id);
      const key = keyOf(id);
      if (key) {
        const entry = openClaude(key, sig, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--replay-user-messages', ...persistence, ...common], workspace || claudeDir);
        warmClaude.set(key, entry);
        const out = await turnOn(entry, prompt, true);
        if (!out.code && record?.length) entry.covered = record.length;
        return { ...out, id };
      }
      if (live) return { ...await streamed(['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--replay-user-messages', ...persistence, ...common]), id };
      const out = await claudeRunner({ args: ['-p', '--output-format', 'json', ...persistence, ...common], input: prompt, cwd: workspace || claudeDir, signal });
      return { ...out, id };
    };
    // A turn in a kept process (openClaude): what it is given is its next message, and its
    // result ends the turn while the process stays. Stopped, the process goes with the turn;
    // ended early by a batch that carried the answer (the signal's reason says drain), the turn
    // is left to end by itself and the process is free again when it has.
    const turnOn = (entry, text, keepOpen) => new Promise((resolve) => {
      let waiting = 0;
      let result = null;
      let held = '';
      let over = false;
      const user = (words) => ({ type: 'user', message: { role: 'user', content: words } });
      const detach = () => { over = true; try { live?.attach?.(null); } catch {} signal?.removeEventListener('abort', onAbort); };
      const onAbort = () => {
        if (over) return;
        if (keepOpen && signal.reason?.drain && !entry.dead) {
          detach();
          entry.onClosed = null;
          entry.handler = (message) => { if (message.type === 'user' && message.isReplay) waiting = Math.max(0, waiting - 1); if (message.type === 'result' && (!waiting || message.is_error)) { if (message.is_error) coolClaude(entry.key); else entry.rest(); } };
          resolve({ stdout: '', stderr: 'ended early', code: 1 });
        } else entry.stop();
      };
      entry.onClosed = ({ code, stderr, stray }) => { detach(); resolve({ stdout: result ? JSON.stringify(result) : stray, stderr, code: result && !result.is_error ? 0 : code || 1 }); };
      entry.handler = (message) => {
        if (message.type === 'user' && message.isReplay) waiting = Math.max(0, waiting - 1);
        if (message.type === 'assistant') for (const part of message.message?.content ?? []) {
          if (part.type === 'text' && part.text?.trim()) held = part.text.trim();
          if (part.type === 'tool_use' && held) { try { live?.status?.(held); } catch {} held = ''; }
        }
        if (message.type === 'result') {
          result = result && !message.is_error && result.result && !message.result ? { ...message, result: result.result } : message;
          held = '';
          if (waiting && !message.is_error) return;
          if (keepOpen && !message.is_error && !entry.dead) {
            // A process that stays reports its time at the provider and its cost as totals since
            // it started: the turn's own are what was added since the turn before.
            for (const field of ['duration_api_ms', 'total_cost_usd']) {
              const total = result[field], before = entry.totals?.[field] ?? 0;
              if (typeof total !== 'number') continue;
              (entry.totals ??= {})[field] = total;
              if (total >= before) result = { ...result, [field]: total - before };
            }
            detach(); entry.rest(); resolve({ stdout: JSON.stringify(result), stderr: '', code: 0 });
          }
          else { over = true; try { live?.attach?.(null); } catch {} entry.stream.end(); }
        }
      };
      if (signal?.aborted) { onAbort(); return; }
      signal?.addEventListener('abort', onAbort, { once: true });
      waiting++;
      entry.stream.send(user(text));
      try { live?.attach?.((words) => { if (over || typeof words !== 'string' || !words.trim()) return false; waiting++; entry.stream.send(user(words.slice(0, LIMITS.prompt))); return true; }); } catch {}
    });
    // The stream: the prompt is its first message. A message is waited on until the CLI sends it
    // back, which is when it took it in; a result with one still waiting is not the end, because
    // the CLI answers that message next, in a turn of its own.
    const streamed = (args) => new Promise((resolve, reject) => {
      let waiting = 0;
      let result = null;
      let held = '';
      let over = false;
      const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
      const finish = () => { if (over) return; over = true; try { live.attach?.(null); } catch {} stream.end(); };
      const stream = claudeStream({ args, cwd: workspace || claudeDir, signal, onMessage: (message) => {
        if (message.type === 'user' && message.isReplay) waiting = Math.max(0, waiting - 1);
        if (message.type === 'assistant') for (const part of message.message?.content ?? []) {
          // What it writes before a step is a status line; what it writes last is the answer.
          if (part.type === 'text' && part.text?.trim()) held = part.text.trim();
          if (part.type === 'tool_use' && held) { try { live.status?.(held); } catch {} held = ''; }
        }
        if (message.type === 'result') {
          result = result && !message.is_error && result.result && !message.result ? { ...message, result: result.result } : message;
          held = '';
          if (!waiting || message.is_error) finish();
        }
      } });
      waiting++;
      stream.send(user(prompt));
      try { live.attach?.((text) => { if (over || typeof text !== 'string' || !text.trim()) return false; waiting++; stream.send(user(text.slice(0, LIMITS.prompt))); return true; }); } catch {}
      stream.closed.then(({ code, stderr, stray }) => {
        over = true;
        try { live.attach?.(null); } catch {}
        resolve({ stdout: result ? JSON.stringify(result) : stray, stderr, code: result && !result.is_error ? 0 : code });
      }, reject);
    });
    let resumeFailed;
    let { stdout, stderr = '', code = 0, id, warm: inPlace = false } = await attempt(session.id || null);
    // A session the CLI no longer has (removed, or never written because its run failed early)
    // is named in its answer, and nothing ran: the follow-up starts a session of its own.
    if (session.id && code && /No conversation found/i.test(stdout + stderr)) {
      resumeFailed = (stdout + stderr).trim().slice(0, 200);
      if (session.recoverPrompt) prompt = session.recoverPrompt(prompt);
      ({ stdout, stderr = '', code = 0, id } = await attempt(null));
    }
    // The session to fork is gone: this turn is a session of its own, told the whole record.
    if (parent && code && /No conversation found/i.test(stdout + stderr)) {
      if (calls.get(base) === parent) { calls.delete(base); forget([parent.id]); remember(); }
      parent = null;
      prompt = withRecord(record, asked);
      ({ stdout, stderr = '', code = 0, id } = await attempt(null));
    }
    let data = null;
    try { data = JSON.parse(stdout); } catch {}
    if (data?.is_error) throw Error('Claude reported an error' + (typeof data.result === 'string' ? ': ' + data.result.slice(0, 240) : ''));
    if (!data) throw Error(code ? 'claude exited with ' + code + (stderr.trim() ? ': ' + stderr.trim().slice(0, 240) : '') : 'Claude returned an unreadable result');
    return { text: typeof data.result === 'string' ? data.result : '', usage: claudeUsage(data), id: data.session_id ?? id,
      resumeFailed, forked: Boolean(!inPlace && (parent || session.fork && session.id && !resumeFailed)), ...(inPlace ? { warm: true } : {}) };
  }

  function claudeUsage(data) {
    const u = data.usage;
    const n = (v) => typeof v === 'number' ? v : null;
    // Claude counts input apart from what was read from or written to the cache; the metrics
    // count all input, with the cached part inside it.
    return u && typeof u === 'object' ? {
      inputTokens: (n(u.input_tokens) ?? 0) + (n(u.cache_read_input_tokens) ?? 0) + (n(u.cache_creation_input_tokens) ?? 0),
      cachedInputTokens: n(u.cache_read_input_tokens), cacheWriteTokens: n(u.cache_creation_input_tokens), outputTokens: n(u.output_tokens),
      estimatedCost: n(data.total_cost_usd), countersMissing: n(u.cache_read_input_tokens) === null,
      // For the run's log: which models answered (the CLI's own names, also when none was asked for), its turns and its time at the provider.
      ...(data.modelUsage && typeof data.modelUsage === 'object' ? { models: Object.keys(data.modelUsage).slice(0, 6).map((name) => String(name).slice(0, 80)) } : {}),
      ...(n(data.num_turns) !== null ? { turns: data.num_turns } : {}), ...(n(data.duration_api_ms) !== null ? { apiMs: data.duration_api_ms } : {}),
    } : { countersMissing: true };
  }

  // One Codex thread per completion, ephemeral unless the caller keeps it (session.keep). A
  // related follow-up resumes the kept thread (session.id) with thread/resume, which loads it
  // again after the app-server restarted and gives it this completion's tool server; the model,
  // instructions and tools are the same, so the provider can reuse the thread's cached prefix.
  let codex = null;
  async function codexServer() {
    if (codex && !codex.closed) return codex;
    if (!codexClient) throw Error('Codex is not available');
    // The app-server is shared by every completion: it must not die with the command that first needed it.
    codex = detached(() => codexClient());
    await codex.initialize();
    return codex;
  }
  // Codex is an agent: told about tools in prose it looks for real ones, finds none, and reports
  // that it could not act. So the caller's tools reach it as an MCP server of the thread.
  // workspace: the user's folder. A run that works there has it as its working directory and
  // may write in it, inside Codex's own sandbox, as the voice's helper does.
  // A run that thinks for a voice call comes again within seconds, and a new app-server spends
  // about two of them getting ready before its first turn (measured: its own tool servers,
  // configuration and connection, each time). Such a run (warm) is given one app-server that is
  // kept between its turns: started outside any run's scope, closed when a turn on it is
  // stopped or fails, when the call ends (cool), or after WARM_MS without a turn. A command a
  // turn left running there lives until then, as on a call's own Codex thread.
  const WARM_MS = 10 * 60_000;
  // The app-server kept for a call. Its turns share it (each is a thread of its own on it), and
  // so do the call's base threads (bases, below), which live on it.
  let warm = null;   // { server, ready, users, tainted, timer, bases }
  async function warmCodex() {
    if (warm?.server.closed) warm = null;
    // A turn on it failed or was stopped: it goes when its turns have ended, and this one gets its own.
    if (warm?.tainted) return null;
    if (warm) { clearTimeout(warm.timer); warm.users++; try { await warm.ready; } catch { return null; } return warm; }
    const entry = warm = { server: detached(() => codexClient()), ready: null, users: 1, tainted: false, timer: null, bases: new Map() };
    entry.ready = entry.server.initialize();
    try { await entry.ready; } catch (error) { if (warm === entry) warm = null; await entry.server.close(); throw error; }
    return entry;
  }
  // A turn on it is over. keep false: it was stopped or failed, and what it started goes with
  // the app-server, once the other turns on it have ended.
  async function releaseCodex(entry, keep) {
    entry.users = Math.max(0, entry.users - 1);
    if (!keep) entry.tainted = true;
    if (entry.users > 0) return;
    if (entry.tainted || warm !== entry || entry.server.closed) { if (warm === entry) warm = null; await endBases(entry); await entry.server.close(); return; }
    entry.timer = setTimeout(() => { if (warm === entry && !entry.users) cool(); }, WARM_MS);
    entry.timer.unref?.();
  }
  async function cool() {
    endCalls();
    // (The coordinators of calls: their call has ended.)
    coolClaudeWhere((key) => !key.startsWith('session:'));
    const entry = warm;
    warm = null;
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    await endBases(entry);
    return entry.server.close();
  }
  // A base thread is the only thing of a call's turns that is on disk in the Codex profile: it
  // is deleted when its app-server goes (the call ended, or went quiet for WARM_MS).
  async function endBases(entry) {
    const bases = [...entry.bases.values()];
    entry.bases.clear();
    // The app-server is gone and its bases are on disk still: they stay named, for sweep.
    if (entry.server.closed) { for (const base of bases) if (base.threadId) stuck.add(base.threadId); remember(); return; }
    const left = [];
    for (const base of bases) {
      // A base still being made is not waited for: its first turn is a model request that may
      // take a minute, and a book that closes or an app that quits waited that long here. Only
      // its thread's id is, which comes at once; a thread that will not go while its turn runs
      // stays named, for sweep.
      if (!base.ready) await Promise.race([Promise.resolve(base.named).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 3000).unref?.())]);
      if (base.threadId) await entry.server.request('thread/delete', { threadId: base.threadId }).catch(() => left.push(base.threadId));
    }
    for (const id of left) stuck.add(id);
    remember();
  }
  // Before the first turn of a call that Codex thinks for: the app-server is started now.
  function prewarm() {
    if (!codexClient || at('assistant').provider !== 'codex') return;
    Promise.resolve().then(warmCodex).then((entry) => entry && releaseCodex(entry, true)).catch(() => {});
  }
  // A record given with a prompt (complete: record), where the provider has no base to hold it:
  // told before the prompt, its first part (who the session is) and as much of its latest as fits.
  function withRecord(record, prompt) {
    if (!Array.isArray(record) || !record.length) return prompt;
    const room = LIMITS.prompt - prompt.length - 200;
    const [first, ...rest] = record;
    let kept = [];
    for (let i = rest.length - 1, size = first.length; i >= 0 && size + rest[i].length + 2 <= room; size += rest[i--].length + 2) kept.unshift(rest[i]);
    return [first.slice(0, Math.max(0, room)), ...(kept.length < rest.length ? ['(' + (rest.length - kept.length) + ' earlier parts of the record are left out.)'] : []), ...kept, prompt].join('\n\n');
  }
  // The turns of a call as forks of one base thread (base: { key, record, entry }).
  // The provider serves a request from its cache only for the same session id and the same
  // beginning of the text, and Codex sends a thread's own id: a new thread starts cold but for
  // Codex's fixed part, and so does a kept fork. An ephemeral fork is sent under its parent's id
  // (codex core, session.rs: "Ephemeral forks reuse cache routing, without sharing storage or
  // lifecycle identity"), so it is served from what the parent and its other forks computed.
  // So a call has one kept thread, the base. The record of the call is appended to it as it
  // grows (thread/inject_items: no model runs, a few milliseconds), always at its end, so the
  // beginning every fork shares never changes. Each turn is an ephemeral fork of it
  // (thread/fork with ephemeral and excludeTurns, which an ephemeral fork needs): it has the
  // whole record, is given only what is new, and leaves nothing behind.
  // What Codex adds to a session of its own accord, the tools' definitions above all (some
  // 9,000 tokens with Adam's), it puts where the session begins to speak. In a fork of a base
  // that never ran, that is after the record, which differs from turn to turn, so it was
  // computed anew every time (15,600 of 32,600 tokens in a probe). So the base is given the
  // tools and one small turn of its own when it is made (primed): they are then in the base,
  // before the record grows, and a fork computed 150 to 320 tokens anew (codex-cli 0.174.0).
  // Making the base takes a model request, so the turn that finds none does not wait for it: it
  // runs as a thread of its own, told the record with its prompt, while the base is made beside
  // it with the same settings. The turns after it are forks.
  // The appends and the fork of one turn are done in order after those of the turn before, so a
  // fork never lacks what its own record holds.
  const PRIME = 'This thread is being set up. There is nothing to do yet: reply with the single word READY, and call no tool.';
  const turnDone = (server, threadId, text, key, model) => new Promise((resolve, reject) => {
    const started = Date.now(), usages = [];
    let settled = false;
    const over = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.off('notice', onNotice);
      measureSession('codex', model, 'prime', started, codexUsage(usages), key);
      fn(value);
    };
    const onNotice = (method, params) => {
      if (params?.threadId !== threadId) return;
      if (method === 'thread/tokenUsage/updated' && params.tokenUsage?.last) usages.push(params.tokenUsage.last);
      if (method !== 'turn/completed') return;
      if (params.turn?.status === 'completed') over(resolve); else over(reject, Error('The base thread’s first turn ' + (params.turn?.status ?? 'failed')));
    };
    const timer = setTimeout(() => over(reject, Error('The base thread\'s first turn timed out')), 60000);
    timer.unref?.();
    server.on('notice', onNotice);
    server.request('turn/start', { threadId, input: [{ type: 'text', text }] }).catch((error) => over(reject, error));
  });
  class BaseNotReady extends Error {}
  async function forkOfBase(server, { key, record, entry }, settings) {
    const { config, ...own } = settings;
    const print = fingerprint([own.model ?? '', own.developerInstructions ?? '', own.cwd ?? '', own.sandbox ?? '']);
    let state = entry.bases.get(key);
    if (state && state.print !== print) {
      // Another model or other instructions: what was computed for the old base is of no use.
      const old = state;
      state = null;
      Promise.resolve(old.made).then(() => old.threadId && server.request('thread/delete', { threadId: old.threadId })).catch(() => {});
    }
    if (!state) {
      // A base that could not be made twice on this app-server is not tried a third time: every
      // try is a model request beside the turn (a Codex that does not fork so, say).
      if ((entry.baseFailures ?? 0) >= 2) throw new BaseNotReady('the base could not be made');
      state = { print, threadId: null, injected: 0, named: null, made: null, ready: false, chain: Promise.resolve() };
      entry.bases.set(key, state);
      const first = record.slice();
      state.made = (async () => {
        // named: the thread has its id, which is all that ending it needs (endBases).
        state.named = server.request('thread/start', { ephemeral: false, ...settings }).then((started) => { state.threadId = started.thread.id; });
        await state.named;
        remember();
        // Adam keeps its own memory; Codex is not to make its own from this thread.
        server.request('thread/memoryMode/set', { threadId: state.threadId, mode: 'disabled' }).catch(() => {});
        // Primed before it holds anything of the call: a first turn that could read the record took
        // the request in it for its own and did the work a second time.
        await turnDone(server, state.threadId, PRIME, key, settings.model);
        await inject(server, state, first);
        state.ready = true;
      })();
      // Not made: the next turn tries again.
      state.made.catch(() => { entry.baseFailures = (entry.baseFailures ?? 0) + 1; if (entry.bases.get(key) === state) entry.bases.delete(key); if (state.threadId) server.request('thread/delete', { threadId: state.threadId }).catch(() => {}); });
      throw new BaseNotReady('the base is being made');
    }
    await state.made;
    const mine = state.chain.then(async () => {
      await inject(server, state, record);
      return (await server.request('thread/fork', { threadId: state.threadId, ephemeral: true, excludeTurns: true, ...settings })).thread.id;
    });
    state.chain = mine.catch(() => {});
    return mine;
  }
  // What the record has that the base has not, appended to it.
  async function inject(server, state, record) {
    const more = record.slice(state.injected);
    if (!more.length) return;
    await server.request('thread/inject_items', { threadId: state.threadId,
      items: more.map((text) => ({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: String(text) }] })) });
    state.injected = Math.max(state.injected, record.length);
  }
  async function completeCodex({ system, prompt, model, effort, signal, mcp, workspace, session = {}, live = null, warm: wantsWarm = false, base = null, record = null }) {
    // Without a kept app-server there is no base to fork: the record is told with the prompt.
    const whole = withRecord(record, prompt);
    // A run that works in the folder has a shell, and the commands it runs are children of the
    // app-server: it gets an app-server of its own, started in the run's scope, which ends with
    // the completion and takes them along (the process law, processes.cjs). A kept thread is
    // on disk in the Codex profile, so a later app-server resumes it all the same.
    if (workspace) {
      if (!codexClient) throw Error('Codex is not available');
      const kept = wantsWarm ? await warmCodex() : null;
      if (kept) {
        let ok = false;
        try { const out = await codexTurn(kept.server, { system, prompt, model, effort, signal, mcp, workspace, session, live, ...(base && Array.isArray(record) && record.length ? { base: { key: base, record, entry: kept } } : { prompt: whole }) }); ok = true; return out; }
        finally { await releaseCodex(kept, ok && !signal?.aborted); }
      }
      const own = codexClient();
      try { await own.initialize(); return await codexTurn(own, { system, prompt: whole, model, effort, signal, mcp, workspace, session, live }); }
      finally { await own.close(); }
    }
    return codexTurn(await codexServer(), { system, prompt: whole, model, effort, signal, mcp, workspace, session, live });
  }
  // live: { attach(tell) }. tell(text), given to the caller while the turn runs, puts more to
  // the running turn (turn/steer): Codex takes it in at its next step and goes on, as Claude
  // does with a message on its stream.
  function codexUsage(reports) {
    const total = (key) => reports.length && reports.every((r) => typeof r[key] === 'number') ? reports.reduce((n, r) => n + r[key], 0) : null;
    return { inputTokens: total('inputTokens'), cachedInputTokens: total('cachedInputTokens'), cacheWriteTokens: total('cacheWriteInputTokens'),
      outputTokens: total('outputTokens'), estimatedCost: null, countersMissing: total('cachedInputTokens') === null };
  }
  async function codexTurn(server, { system, prompt, model, effort, signal, mcp, workspace, session = {}, live = null, base = null }) {
    const settings = {
      ...(workspace ? { cwd: workspace, sandbox: 'workspace-write' } : { sandbox: 'read-only' }), approvalPolicy: 'never',
      ...(model ? { model } : {}), ...(system ? { developerInstructions: system } : {}),
      // The run's grants already decide what these tools may do, so Codex need not ask again.
      // Adam answers every tool call within its own command timeout (commands.cjs, 150 s), with
      // a result or a named error; Codex's own limit for an MCP tool (60 s by default) is set
      // above that, so Codex never gives up on a call Adam is still answering (a 50 s
      // shell.wait plus the time to reach it) and leaves the model with no result.
      ...(mcp || workspace ? { config: {
        ...(session.coordinator ? { web_search: 'disabled', features: { shell_tool: false, unified_exec: false,
          multi_agent: false, apps: false, plugins: false, image_generation: false, js_repl: false, view_image: false } } : {}),
        ...(mcp ? { mcp_servers: { adam: { ...mcp, default_tools_approval_mode: 'approve', tool_timeout_sec: MCP_TOOL_TIMEOUT_SEC } } } : {}),
        // The app-server starts with its shell off (the voice has no use for one); a run that
        // works in the folder gets it back for its own thread.
        // The commands it runs there may use the network (fetching packages, calling an API,
        // git): the owner's rule is that helpers have the access the work needs. Writes stay
        // inside the folder and the system's temporary folders, by Codex's own sandbox.
        ...(workspace ? { features: { shell_tool: !session.noCommands, ...(session.noCommands ? { unified_exec: false } : {}) }, sandbox_workspace_write: { network_access: true } } : {}),
      } } : {}),
    };
    let threadId = null;
    let resumeFailed;
    // A turn of a call: an ephemeral fork of the call's base thread (forkOfBase). Where that
    // cannot be done (a Codex that does not fork so), the record is told with the prompt.
    let forked = null;
    if (base) {
      try { threadId = await forkOfBase(server, base, settings); forked = true; }
      catch (error) { forked = String(error?.message ?? error).slice(0, 200); prompt = withRecord(base.record, prompt); }
    }
    if (!threadId && session.id) {
      try {
        await server.request('thread/resume', { threadId: session.id, ...settings, excludeTurns: true });
        threadId = session.id;
      } catch (error) {
        resumeFailed = error.message;
        if (session.recoverPrompt) prompt = session.recoverPrompt(prompt);
      }
    }
    let started = false;
    if (!threadId) { threadId = (await server.request('thread/start', { ephemeral: !session.keep, ...settings })).thread.id; started = true; }
    // Stopped while the thread was being made (its book closing, say, to be protected): no turn
    // runs, and a thread made to be kept is deleted again, since nobody will record or resume it.
    if (signal?.aborted) {
      if (forked === true) server.request('thread/unsubscribe', { threadId }).catch(() => {});
      if (started && session.keep) await server.request('thread/delete', { threadId }).catch(() => {});
      throw signal.reason ?? Error('Aborted');
    }
    if (session.keep) session.onId?.(threadId);
    const messages = [];
    // Token usage per model request of the thread, by turn: a resumed thread repeats its last
    // report from before, which belongs to an earlier turn.
    const usages = [];
    return new Promise((resolve, reject) => {
      let settled = false;
      let turnId = null;
      const finish = (fn, value) => {
        if (settled) return; settled = true; server.off('notice', onNotice); signal?.removeEventListener('abort', onAbort);
        try { live?.attach?.(null); } catch {}
        // Nothing of this completion keeps the thread loaded: its tool server ends with it.
        server.request('thread/unsubscribe', { threadId }).catch(() => {});
        fn(value);
      };
      const onNotice = (method, p) => {
        if (p?.threadId !== threadId) return;
        if (method === 'turn/started' && p.turn?.id) turnId = p.turn.id;
        if (method === 'thread/tokenUsage/updated' && p.tokenUsage?.last) usages.push({ turnId: p.turnId, last: p.tokenUsage.last });
        if (method === 'item/completed' && p.item?.type === 'agentMessage' && typeof p.item.text === 'string') messages.push(p.item.text);
        if (method === 'turn/completed') {
          const turn = p.turn ?? {};
          if (turn.status === 'completed') {
            const fromTurn = (turn.items ?? []).filter((i) => i.type === 'agentMessage').map((i) => i.text);
            const own = usages.filter((u) => u.turnId === turn.id).map((u) => u.last);
            const usage = codexUsage(own);
            finish(resolve, { text: (fromTurn.length ? fromTurn : messages).join('\n'), usage, id: threadId, resumeFailed, ...(forked !== null ? { forked } : {}) });
          } else finish(reject, Error(turn.error?.message || 'Codex turn ' + turn.status));
        }
      };
      const onAbort = () => { server.request('turn/interrupt', { threadId }).catch(() => {}); finish(reject, signal.reason ?? Error('Aborted')); };
      server.on('notice', onNotice);
      signal?.addEventListener('abort', onAbort, { once: true });
      server.request('turn/start', { threadId, ...(effort ? { effort } : {}), input: [{ type: 'text', text: prompt }] }).then((started) => { turnId ??= started?.turn?.id ?? null; }, (error) => finish(reject, error));
      // Taken when the turn is known and running; a steer the server refuses (the turn just
      // ended) is only not taken in, which the caller cannot tell from here.
      try { live?.attach?.((text) => {
        if (settled || !turnId || typeof text !== 'string' || !text.trim()) return false;
        server.request('turn/steer', { threadId, expectedTurnId: turnId, input: [{ type: 'text', text: text.slice(0, LIMITS.prompt) }] }).catch(() => {});
        return true;
      }); } catch {}
    });
  }

  // Codex is given a run's tools as a namespace it must look up before it can call one (a step
  // of its own, about two seconds). For a run where that matters, the few it mostly needs are
  // declared in its instructions, as Codex itself would declare them: tools [{ name,
  // description, inputSchema }], names the ones to declare.
  const tsType = (schema) => {
    if (!schema || typeof schema !== 'object') return 'unknown';
    if (Array.isArray(schema.enum)) return schema.enum.map((value) => JSON.stringify(value)).join(' | ');
    if (schema.type === 'array') return 'Array<' + tsType(schema.items) + '>';
    if (schema.type === 'integer' || schema.type === 'number') return 'number';
    if (schema.type === 'string' || schema.type === 'boolean') return schema.type;
    if (schema.type === 'object' && schema.properties) {
      const required = new Set(schema.required ?? []);
      return '{ ' + Object.keys(schema.properties).sort().map((key) => key + (required.has(key) ? '' : '?') + ': ' + tsType(schema.properties[key]) + ';').join(' ') + ' }';
    }
    return schema.type === 'object' ? 'object' : 'unknown';
  };
  function codexToolNotes(tools, names) {
    const declared = names.map((name) => tools.find((tool) => tool.name === name)).filter(Boolean).map((tool) =>
      '- tools.mcp__adam__' + tool.name.replace(/[^A-Za-z0-9]/g, '_') + '(args: ' + tsType(tool.inputSchema ?? { type: 'object' }) + ') · ' + String(tool.description ?? '').replace(/\s+/g, ' ').slice(0, 400));
    if (!declared.length) return '';
    return '\nYour Adam tools are the namespace mcp__adam. Where you call tools from a script (exec), each is tools.mcp__adam__<its name with every dot written as an underscore>, takes one object and returns its result. These are declared here so that you call them without looking them up; look up only a tool that is not listed:\n' + declared.join('\n') +
      '\nOne script can make several calls in order, so a write and what follows from it are one step: const written = await tools.mcp__adam__canvas_write({ markdown }); if (!written.isError) await tools.mcp__adam__call_tell({ speak: true, text }); text(written);';
  }

  // What a follow-up must share with the completion it continues for the provider's session (and
  // its cache) to carry over: provider, model, instructions, working folder and the tools offered.
  const fingerprint = (parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);
  // One sample per completion on a subscription route: counts and timing, never text.
  function measureSession(kind, model, strategy, started, usage, callId) {
    if (!cacheMetrics || (kind !== 'codex' && kind !== 'claude')) return;
    try {
      cacheMetrics.record({ route: kind, model, kind: strategy, callId, step: 0, latencyMs: Date.now() - started,
        inputTokens: usage?.inputTokens ?? null, cachedInputTokens: usage?.cachedInputTokens ?? null, cacheWriteTokens: usage?.cacheWriteTokens ?? null,
        outputTokens: usage?.outputTokens ?? null, estimatedCost: usage?.estimatedCost ?? null, countersMissing: usage?.countersMissing !== false });
    } catch (error) { notify({ kind: 'mark', label: 'A cache measurement could not be kept: ' + error.message }); }
  }

  // tools, callTool, mcpServer: the caller's tools as [{ name, description, inputSchema }], how
  // to run one, and how to get an MCP server that offers them. A provider that is its own agent
  // (Codex, Claude) connects to the server; the endpoint is given them as functions. Either way
  // the provider works through the whole task in one completion.
  // keep: a subscription provider (Codex, Claude) keeps its thread or session for related
  // follow-ups; off, nothing of the completion stays with the provider's client. resume: the
  // session of the completion this one follows up ({ provider, model, id, fingerprint }), used
  // when everything the fingerprint covers is unchanged. onSession(session): told the session
  // as soon as it is known, so a run that fails midway can still be followed up.
  async function complete({ role = 'worker', provider, model, effort, coordinator = false, system = '', prompt, maxTokens = 1024, signal, tools, callTool, mcpServer, workspace, commands = true,
    cacheKey, measure, connection, keep = false, resume = null, onSession, live = null, warmKey = null, warm: wantsWarm = false, base = null, record = null, callId = base, forkParent = false, recoverPrompt = null } = {}) {
    // base, record: a record that only grows (the parts of it, oldest first) to which this prompt
    // adds what is new, and a name for whose record it is. Codex holds it in a base thread and
    // runs the prompt in a fork of it (forkOfBase); any other provider is told it with the prompt.
    const recorded = Array.isArray(record) && record.length > 0;
    if (typeof prompt !== 'string' || !prompt.trim()) throw Error('The prompt is missing');
    if (prompt.length > LIMITS.prompt) throw Error('The prompt is ' + prompt.length.toLocaleString('en-US') + ' characters; at most ' + LIMITS.prompt.toLocaleString('en-US') + ' are accepted');
    if (typeof system !== 'string' || system.length > LIMITS.system) throw Error('The system text is ' + (system?.length ?? 0).toLocaleString('en-US') + ' characters; at most ' + LIMITS.system.toLocaleString('en-US') + ' are accepted');
    const route = at(role);
    const kind = KINDS.includes(provider) ? provider : route.provider;
    const chosen = str(model, 200) ? model : (route.provider === kind ? route.model : '');
    if (provider === undefined && model === undefined) effort ??= route.effort;
    if (!effort && LOW_BY_DEFAULT.includes(role) && await takesLow(kind, chosen)) effort = 'low';
    const tokens = Math.min(8192, Math.max(16, Number.isSafeInteger(maxTokens) ? maxTokens : 1024));
    const controller = new AbortController();
    // Adam runs the steps itself on Codex or Claude when the route says so (completeOwnLoop).
    const own = !coordinator && kind !== 'openai' && route.provider === kind && route.loop === 'own' && Array.isArray(tools) && tools.length > 0 && typeof callTool === 'function';
    if (recorded && !((kind === 'codex' || kind === 'claude') && !own)) prompt = withRecord(record, prompt);
    const usesTools = own || (Array.isArray(tools) && tools.length > 0 && (kind === 'openai' ? typeof callTool === 'function' : typeof mcpServer === 'function'));
    const limit = usesTools ? LIMITS.toolTimeoutMs : LIMITS.timeoutMs;
    const timer = setTimeout(() => controller.abort(Error('The provider timed out after ' + limit / 1000 + ' s')), limit);
    signal?.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    const folder = usesTools && !own && kind !== 'openai' && typeof workspace === 'string' && workspace ? workspace : '';
    const kept = Boolean(keep) && !own && (kind === 'codex' || kind === 'claude');
    const print = fingerprint([kind, chosen, system, folder, commands === false ? 'no commands' : '', usesTools ? tools.map((t) => [t.name, t.description ?? '', t.inputSchema ?? null]) : []]);
    const continued = kept && resume && resume.provider === kind && resume.fingerprint === print && typeof resume.id === 'string' && resume.id ? resume.id : null;
    // Why a follow-up starts afresh, for the run's log.
    const fresh = !resume ? undefined : continued ? undefined : !kept ? 'sessions are not kept for this completion'
      : resume.provider !== kind ? 'the provider changed' : 'the model, instructions, folder or tools changed';
    if (!continued && recoverPrompt) prompt = recoverPrompt(prompt);
    // commands: false keeps the provider's own shell off, so every command goes through Adam's
    // shell widgets and their permission (Settings, System).
    const session = { coordinator, recoverPrompt, noCommands: commands === false, ...(warmKey && kind === 'claude' && !own ? { warmKey: String(warmKey) } : {}), keep: kept, id: continued, fork: kind === 'claude' && forkParent && Boolean(continued), onId: (id) => onSession?.({ provider: kind, model: chosen, id, fingerprint: print }) };
    const started = Date.now();
    try {
      const run = own ? (given) => completeOwnLoop({ kind, callId, ...given, tools, callTool }) : { claude: completeClaude, openai: completeOpenAI, codex: completeCodex }[kind];
      const out = await run({ system, prompt, maxTokens: tokens, model: chosen, effort, signal: controller.signal, session,
        ...(kind === 'openai' ? { cacheKey, callId, connection, ...(measure !== undefined ? { measure } : {}) } : {}),
        ...(!usesTools || own ? {} : kind === 'openai' ? { tools, callTool } : { mcp: mcpServer(), ...(folder ? { workspace: folder } : {}) }),
        // Only Claude's own loop can be told more while it works; elsewhere the caller waits for the end.
        ...(live && (kind === 'claude' || kind === 'codex') && !own ? { live } : {}),
        ...(recorded && (kind === 'codex' || kind === 'claude') && !own ? { base, record, ...(kind === 'claude' ? { print } : {}) } : {}),
        ...(wantsWarm && kind === 'codex' && !own ? { warm: true } : {}) });
      const text = typeof out === 'string' || out == null ? out : out.text;
      const resumed = Boolean(continued && !out?.resumeFailed);
      const strategy = out?.forked === true ? 'fork' : resumed ? 'continuation' : 'fresh';
      if (!own) measureSession(kind, chosen, strategy, started, out?.usage, callId);
      // For the run's log (agents.cjs): what was asked for, how long it took and what it used. Beside the answer, not part of it.
      const account = { effort: effort ?? '', tookMs: Date.now() - started, usage: out?.usage ?? null };
      return Object.defineProperty({ provider: kind, model: chosen, text: String(text ?? '').slice(0, LIMITS.output), ...(usesTools ? { nativeTools: true } : {}),
        ...(kept || resume ? { session: { provider: kind, model: chosen, id: kept ? out?.id ?? null : null, fingerprint: print, resumed,
          ...(fresh ? { fresh } : out?.resumeFailed ? { fresh: 'the provider could not resume it: ' + out.resumeFailed } : {}),
          ...(out?.usage ? { usage: out.usage } : {}) } } : {}) }, 'account', { value: account });
    } finally {
      clearTimeout(timer);
    }
  }

  // What each provider needs before it can answer, checked live.
  async function status(only) {
    const result = {};
    if (!only || only === 'codex') try {
      const server = await codexServer();
      const { account } = await server.request('account/read', { refreshToken: false });
      result.codex = account
        ? { ready: true, detail: account.type === 'chatgpt' ? 'Signed in' + (account.email ? ' as ' + account.email : '') + (account.planType ? ' · ' + account.planType : '') : 'Signed in (' + account.type + ')' }
        : { ready: false, detail: 'Not signed in', canSignIn: Boolean(openUrl) };
    } catch (error) {
      result.codex = { ready: false, detail: /ENOENT|not available/i.test(error.message) ? require('../../runtime/platform.cjs').current.missingProgram('codex', 'Codex') : error.message };
    }
    if (!only || only === 'claude') try {
      const { stdout } = await claudeRunner({ args: ['auth', 'status', '--json'], cwd: stateDir });
      const auth = JSON.parse(stdout);
      result.claude = auth.loggedIn
        ? { ready: true, detail: 'Signed in' + (auth.email ? ' as ' + auth.email : '') + (auth.subscriptionType ? ' · ' + auth.subscriptionType : auth.authMethod ? ' · ' + auth.authMethod : '') }
        : { ready: false, detail: 'Not signed in', canSignIn: true };
    } catch (error) {
      result.claude = { ready: false, detail: error.code === 'ENOENT' ? require('../../runtime/platform.cjs').current.missingProgram('claude', 'Claude') : 'Could not read the sign-in status' };
    }
    const { baseUrl, apiKey } = config.providers.openai;
    result.openai = { ready: Boolean(apiKey), detail: apiKey ? 'Key set for ' + new URL(baseUrl).host : 'No API key set' };
    return result;
  }

  async function list(provider) {
    if (provider === 'claude') return CLAUDE_MODELS;
    if (provider === 'codex') {
      const server = await codexServer();
      const data = [];
      let cursor;
      do {
        const page = await server.request('model/list', cursor ? { cursor } : {});
        data.push(...(page.data ?? []));
        cursor = page.nextCursor;
      } while (cursor);
      return [{ id: '', label: 'Codex default' }, ...(data ?? []).filter((m) => !m.hidden).map((m) => ({ id: m.id, label: m.displayName || m.id, description: m.description, ...(m.isDefault ? { isDefault: true } : {}),
        // The reasoning efforts the model takes, for a control that offers only those.
        efforts: (m.supportedReasoningEfforts ?? []).map((effort) => (typeof effort === 'string' ? effort : effort?.reasoningEffort)).filter((effort) => typeof effort === 'string'),
        ...(typeof m.defaultReasoningEffort === 'string' ? { defaultEffort: m.defaultReasoningEffort } : {}) }))];
    }
    if (provider === 'openai') {
      if (!keyNow()) throw Error('Set an API key to list models');
      // Bounded: the list is read before a session of a call is given its tools (helperCatalog),
      // and an endpoint that takes the request and never answers it held every such session.
      const data = await http('GET', config.providers.openai.baseUrl + '/models', bearer(), undefined, AbortSignal.timeout(8000));
      return (data?.data ?? []).map((m) => ({ id: m.id, label: m.display_name || m.id,
        ...(Array.isArray(m.supported_reasoning_efforts) ? { efforts: m.supported_reasoning_efforts.filter(v => typeof v === 'string') } : {}) })).sort((a, b) => a.id.localeCompare(b.id));
    }
    throw Error('Unknown provider');
  }

  // The CLI's initialize response describes the models this account can actually use.
  // Request capabilities only. No user message or inference is needed.
  async function helperOptions(provider) {
    if (provider === 'claude') {
      const request = { type: 'control_request', request_id: 'catalog', request: { subtype: 'initialize' } };
      const result = await claudeRunner({ args: ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
        '--verbose', '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', '--tools', ''],
        input: JSON.stringify(request) + '\n', cwd: stateDir, signal: AbortSignal.timeout(15000) });
      for (const line of result.stdout.trim().split('\n')) {
        let response;
        try { response = JSON.parse(line).response; } catch { continue; }
        if (response?.request_id !== 'catalog' || !Array.isArray(response.response?.models)) continue;
        const models = new Map();
        for (const m of response.response.models) {
          const id = m.resolvedModel || m.value;
          if (!id) continue;
          const previous = models.get(id);
          models.set(id, { id, label: m.displayName || id, efforts: m.supportedEffortLevels ?? previous?.efforts ?? [],
            aliases: [...(previous?.aliases ?? []), m.value].filter(Boolean) });
        }
        return [...models.values()];
      }
      // Older CLIs lack capability discovery. The model aliases still work.
      return CLAUDE_MODELS.filter(m => m.id).map(m => ({ ...m, efforts: [] }));
    }
    const options = await list(provider);
    return options.filter(m => m.id).map(m => ({ ...m, efforts: m.efforts ?? (provider === 'openai' ? null : []) }));
  }

  // Compare published versions only within a recognizable family and variant.
  // An undated id at the same version is the rolling alias for its snapshots.
  function release(id) {
    const snapshot = id.match(/-(\d{4}-\d{2}-\d{2}|\d{8})$/);
    const base = snapshot ? id.slice(0, -snapshot[0].length) : id;
    const gpt = base.match(/^(gpt)-(\d+(?:\.\d+)*)([-a-z].*)?$/i);
    const claude = base.match(/^(claude-(?:opus|sonnet|haiku|fable))-(\d+(?:[.-]\d+)*)(.*)$/i);
    const gemini = base.match(/^(gemini)-(\d+(?:\.\d+)*)(-.*)?$/i);
    const tagged = base.match(/^(.+)-v(\d+(?:\.\d+)*)(-.*)?$/i);
    const version = gpt || claude || gemini || tagged;
    return { family: version ? version[1] + (version[3] || '') : base,
      version: version?.[2].replaceAll('-', '.') || '', date: snapshot?.[1].replaceAll('-', '') || 'latest' };
  }

  // The list is fetched once and then kept fresh behind the turns: an expired list is still
  // given while the next is fetched, so no turn of a call waits for the providers to be asked
  // (a Claude CLI started for its catalog, a Codex app-server) once the list has been had.
  let cachedChoices = null;
  function helperChoices() {
    if (!cachedChoices) cachedChoices = { until: Date.now() + 60000, promise: discoverChoices() };
    else if (Date.now() >= cachedChoices.until && !cachedChoices.refreshing) {
      const last = cachedChoices;
      last.refreshing = true;
      const next = discoverChoices();
      next.then((list) => { if (cachedChoices === last) cachedChoices = { until: Date.now() + 60000, promise: Promise.resolve(list) }; },
        () => { last.refreshing = false; last.until = Date.now() + 60000; });
      return last.promise.catch(() => next);
    }
    return cachedChoices.promise;
  }

  async function discoverChoices() {
    const ready = await status();
    const catalogs = await Promise.all(KINDS.map(async provider => {
      if (!ready[provider]?.ready) return [];
      try { return (await helperOptions(provider)).map(option => ({ ...option, provider })); }
      catch { return []; }
    }));
    const families = new Map();
    for (const option of catalogs.flat()) {
      if (option.id === 'default') continue;
      const r = release(option.id);
      if (option.provider === 'claude' && ['opus', 'sonnet', 'haiku'].includes(r.family)) r.family = 'claude-' + r.family;
      const old = families.get(r.family);
      const cmp = old ? r.version.localeCompare(old.version, 'en', { numeric: true }) || r.date.localeCompare(old.date) : 1;
      if (cmp > 0) families.set(r.family, { ...r, id: option.id, options: [option] });
      else if (!cmp && old.id === option.id) old.options.push(option);
    }
    const choices = [...families.values()];
    for (const choice of choices) {
      const short = choice.family.match(/^(?:claude|gpt)-([a-z]+)$/)?.[1];
      if (short && !choices.some(other => other !== choice && (other.id === short || other.family.endsWith('-' + short)))) choice.short = short;
    }
    return choices;
  }

  // Whether a model takes low effort, from what its provider lists (kept: the list costs a start
  // of the provider's program). Not on the endpoint, which does not say and refuses an effort it
  // does not take; and not when the list does not come in time: the run goes at the model's own.
  const effortLists = new Map();
  async function takesLow(kind, model) {
    if (kind !== 'claude' && kind !== 'codex') return false;
    if (!effortLists.has(kind)) {
      const asked = helperOptions(kind).catch(() => null);
      effortLists.set(kind, asked);
      // (A list that failed is asked for again by the next run.)
      asked.then((list) => { if (!list?.length && effortLists.get(kind) === asked) effortLists.delete(kind); });
    }
    const list = await Promise.race([effortLists.get(kind), new Promise((resolve) => setTimeout(() => resolve(null), EFFORTS_WAIT_MS).unref?.())]);
    if (!Array.isArray(list)) return false;
    const found = model ? list.find((m) => m.id === model || m.aliases?.includes(model)) : list.find((m) => m.isDefault || m.aliases?.includes('default'));
    return Boolean(found?.efforts?.includes('low'));
  }

  async function helperCatalog({ query = '' } = {}) {
    const match = query.trim().toLowerCase();
    const models = (await helperChoices()).filter(({ id, options }) =>
      [id, ...options.flatMap(o => [o.label, ...(o.aliases ?? [])])].some(s => s?.toLowerCase().includes(match))
    ).map(({ id, short, options }) => ({
      id, ...(short ? { short } : {}), label: options[0].label || id, efforts: [...new Set(options.flatMap(o => o.efforts ?? []))],
      ...(options.some(o => o.efforts === null) ? { effortLevelsUnreported: true } : {})
    })).sort((a, b) => a.id.localeCompare(b.id));
    return { models, effortDefault: 'default' };
  }

  async function selectHelper({ model, effort }, inherited, role) {
    if (model === undefined && effort === undefined) return inherited;
    const before = inherited ?? at(role);
    if (effort === 'default') effort = undefined;
    let options;
    if (model === undefined) {
      // An effort-only follow-up keeps the actual route, including an older saved model.
      const provider = before.provider;
      if (!(await status(provider))[provider]?.ready) throw Error('The selected model is unavailable');
      const available = await helperOptions(provider);
      model = before.model || (provider === 'codex' ? available.find(o => o.isDefault)?.id : 'default');
      options = available.filter(o => o.id === model || o.aliases?.includes(model)).map(o => ({ ...o, provider }));
      if (!model && !effort) return { provider, model: '' };
    } else {
      options = (await helperChoices()).find(o => o.id === model || o.short === model)?.options ?? [];
    }
    if (!options.length) throw Error('Choose a model listed in the dispatch tool parameters');
    const supported = options.filter(o => !effort || (/^[a-z0-9_-]{1,40}$/i.test(effort) && (o.efforts === null || o.efforts.includes(effort))));
    if (!supported.length) throw Error('Unsupported effort for this model. See the dispatch tool parameters.');
    const published = effort ? supported.filter(o => o.efforts?.includes(effort)) : supported;
    const candidates = published.length ? published : supported;
    const chosen = candidates.find(o => o.provider === before.provider) ?? candidates[0];
    return { provider: chosen.provider, model: chosen.id, ...(effort ? { effort } : {}) };
  }

  // One tiny real completion, timed.
  async function test({ provider, model, baseUrl, apiKey } = {}) {
    if (!KINDS.includes(provider)) throw Error('Unknown provider');
    const started = Date.now();
    try {
      const connection = provider === 'openai' ? connectionSettings({ baseUrl, apiKey }) : undefined;
      if (connection && !apiKey && connection.apiKey && new URL(connection.baseUrl).origin !== new URL(config.providers.openai.baseUrl).origin)
        throw Error('Save the new base URL first: the key in the Secrets Wallet is sent only to the saved endpoint');
      const reply = await complete({ provider, model, connection, system: 'You are a connectivity check. Answer with one word.', prompt: 'Reply with the single word OK.', maxTokens: 32, measure: null });
      return { ok: true, ms: Date.now() - started, model: reply.model, detail: reply.text.trim().slice(0, 80) || '(empty reply)' };
    } catch (error) {
      return { ok: false, ms: Date.now() - started, detail: error.message };
    }
  }

  // Who thinks for a voice call (the route 'assistant') on this machine. A book that names
  // another provider, or a Codex model, is taken at its word. Codex with its default model is
  // also what a book says that never chose: where Codex cannot answer here (not installed, not
  // signed in), Claude stands in when it can, then the endpoint when it has a key and some route
  // names a model for it. Nobody: { none: true }, and a call has only its voice.
  // Answers { provider, model, automatic, none?, reason? }; asked again within a while, the
  // same (the check starts programs).
  let thought = null;
  async function thinking({ now = Date.now(), fresh = false } = {}) {
    const stored = config.routes.assistant;
    const key = JSON.stringify([stored, keyNow() ? 1 : 0]);
    if (!fresh && thought && thought.key === key && now - thought.at < THINKING_KEPT_MS) return { ...thought.answer };
    delete standIn.assistant;
    let answer = { provider: stored.provider, model: stored.model, automatic: false };
    if (stored.provider === 'codex' && !stored.model) {
      const ready = await status();
      if (!ready.codex.ready) {
        const endpointModel = Object.values(config.routes).find((found) => found.provider === 'openai' && found.model)?.model;
        const reason = 'Codex cannot think here (' + ready.codex.detail + ')';
        if (ready.claude.ready) standIn.assistant = { provider: 'claude', model: '' };
        else if (ready.openai.ready && endpointModel) standIn.assistant = { provider: 'openai', model: endpointModel };
        answer = standIn.assistant ? { ...standIn.assistant, automatic: true, reason }
          : { provider: null, model: '', automatic: true, none: true, reason: reason + ', and neither can Claude (' + ready.claude.detail + ') nor the endpoint (' + (ready.openai.ready ? 'no route names a model for it' : ready.openai.detail) + ')' };
      }
    }
    thought = { key, at: now, answer };
    return { ...answer };
  }

  // A small, fast model of the provider a route runs on, for a one-word answer (the request
  // filter of a call, workspace.cjs requestGate): Claude's is Haiku; Codex's and the endpoint's
  // is the newest model they list whose name says it is small and that is of the same make as
  // the route's own (gpt-, gemini-), with low effort where the model takes it; where none is
  // listed, the route's own model. null where the provider cannot answer on this machine (not
  // installed, not signed in, no key). A provider found ready is not asked again while the
  // route stays; one that was not is asked again after a while.
  let smallOf = null;
  async function small(role = 'assistant', now = Date.now()) {
    if (role === 'assistant') await thinking({ now });
    const { provider, model } = at(role);
    const key = JSON.stringify([role, provider, model, keyNow() ? 1 : 0]);
    if (smallOf?.key === key && (smallOf.answer || now - smallOf.at < THINKING_KEPT_MS)) return smallOf.answer && { ...smallOf.answer };
    let answer = null;
    if (KINDS.includes(provider) && (await status(provider))[provider]?.ready) {
      if (provider === 'claude') answer = { provider, model: SMALL_CLAUDE };
      else {
        const listed = await list(provider).then((all) => all.filter((m) => m.id), () => []);
        const own = model || listed.find((m) => m.isDefault)?.id || '';
        const make = own.match(/^(?:.*\/)?[^-]+-/)?.[0] ?? (own ? null : '');
        const newest = (a, b) => release(b.id).version.localeCompare(release(a.id).version, 'en', { numeric: true }) || release(b.id).date.localeCompare(release(a.id).date);
        const found = SMALL_NAME.test(own) || make === null ? null : listed.filter((m) => m.id.startsWith(make) && SMALL_NAME.test(m.id)).sort(newest)[0];
        const chosen = found?.id ?? model;
        const efforts = (found ?? listed.find((m) => m.id === own))?.efforts;
        answer = { provider, model: chosen, ...(efforts?.includes('low') ? { effort: 'low' } : {}) };
      }
    }
    smallOf = { key, at: now, answer };
    return answer && { ...answer };
  }

  // Codex signs in through the browser; Claude signs in from a terminal (the caller opens one).
  async function login(provider) {
    if (provider === 'claude') return { terminal: 'claude auth login' };
    if (provider !== 'codex') throw Error('This provider has no sign-in');
    if (!openUrl) throw Error('Sign-in is unavailable here');
    const server = await codexServer();
    const result = await server.request('account/login/start', { type: 'chatgpt' });
    await openUrl(result);
    return { browser: true };
  }

  return { read, save, routeFor, scopeSelection, route, thinking, small, stepsBy, endpoint, enabled, complete, status, list, helperCatalog, selectHelper, test, helperOptions, login, prewarm, cool, sweep, codexToolNotes,
    close() { coolClaudeWhere(() => true); const done = [codex?.close?.(), cool(), warmOwner.end()]; codex = null; return Promise.all(done).then(() => undefined); }, KINDS };
}

function registerModels({ add, models, agents }) {
  const str = { type: 'string' };
  const obj = { type: 'object' };
  // Model settings for the renderer (keys never leave the host) and completions for workers.
  add('models.read', {}, [], () => models.read(), 'Read model provider settings and routes.');
  add('models.thinking', {}, [], () => models.thinking(), 'Who thinks for a voice call on this machine: the route "Thinking in a call", or the provider that stands in for it when Codex with its default model cannot answer here.');
  add('models.status', {}, [], () => models.status(), 'Check which model providers are ready: sign-in state, CLI presence, key set.');
  add('models.options', { provider: str }, ['provider'], a => models.helperOptions(a.provider), 'Read model choices and reasoning efforts for helper settings.');
  add('models.list', { provider: str }, ['provider'], (a) => models.list(a.provider), 'List the models a provider offers.');
  add('models.test', { provider: str, model: str, baseUrl: str, apiKey: str }, ['provider'], (a) => models.test(a), 'Run one tiny completion against a provider and report the result.', { timeoutMs: 240_000 });
  add('models.login', { provider: str }, ['provider'], (a) => models.login(a.provider), 'Start sign-in for a provider.');
  add('models.save', { routes: obj, providers: obj, scopes: obj }, [], (a) => {
    const view = models.save(a);
    agents.modelEnabled = models.enabled();
    return view;
  }, 'Save model provider settings and routes.');
}

module.exports = { registerModels, createModels, KINDS, ROLES, SCOPES, DISPATCHED };
