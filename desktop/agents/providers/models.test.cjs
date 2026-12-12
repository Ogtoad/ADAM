const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { EventEmitter } = require('node:events');
const { createModels } = require('./models.cjs');

const dir = () => mkdtempSync(join(tmpdir(), 'h-models-'));
const signedOut = async ({ args }) => args[0] === 'auth' ? { stdout: JSON.stringify({ loggedIn: false }), code: 1 } : { stdout: '', code: 1 };

test('settings validate, persist privately, and never expose the key', () => {
  const stateDir = dir();
  const models = createModels({ stateDir });
  assert.deepEqual(models.read().routes, { worker: { provider: 'codex', model: '' }, wake: { provider: 'codex', model: '' }, assistant: { provider: 'codex', model: '' } });
  assert.equal(models.enabled(), true);
  assert.throws(() => models.save({ routes: { worker: { provider: 'openai', model: 'm' } } }), /Set an API key/);
  // connection settings can be saved on their own, before any route uses them
  const view = models.save({ providers: { openai: { apiKey: 'sk-secret', baseUrl: 'https://api.anthropic.com/v1/' } } });
  assert.deepEqual(view.providers.openai, { baseUrl: 'https://api.anthropic.com/v1', hasKey: true });
  assert.equal(JSON.stringify(view).includes('sk-secret'), false);
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../../runtime/platform.cjs').current.posixModes) assert.equal((statSync(join(stateDir, 'models.json')).mode & 0o777), 0o600);
  assert.throws(() => models.save({ routes: { worker: { provider: 'openai', model: '' } } }), /Choose a model/);
  models.save({ routes: { worker: { provider: 'openai', model: 'claude-sonnet-5-5' }, planner: { provider: 'claude', model: 'opus' } } });
  assert.deepEqual(models.read().routes, { worker: { provider: 'openai', model: 'claude-sonnet-5-5' }, wake: { provider: 'codex', model: '' }, assistant: { provider: 'codex', model: '' } }, 'a route is changed alone; a planner route from before is ignored');
  // Waking turns and the call's thinking have routes of their own.
  models.save({ routes: { wake: { provider: 'claude', model: 'haiku' } } });
  assert.deepEqual(models.route('wake'), { provider: 'claude', model: 'haiku' });
  assert.equal(models.routeFor('worker'), 'openai');
  models.save({ routes: { wake: { provider: 'codex', model: '' } } });
  // a blank key keeps the stored one; "-" clears it, but not while a route depends on it
  models.save({ providers: { openai: { apiKey: '' } } });
  assert.equal(JSON.parse(readFileSync(join(stateDir, 'models.json'), 'utf8')).providers.openai.apiKey, 'sk-secret');
  assert.throws(() => models.save({ providers: { openai: { apiKey: '-' } } }), /Set an API key/);
  models.save({ routes: { worker: { provider: 'claude', model: 'opus' } }, providers: { openai: { apiKey: '-' } } });
  assert.deepEqual(models.read().routes.worker, { provider: 'claude', model: 'opus' });
  assert.equal(models.read().providers.openai.hasKey, false);
  assert.throws(() => models.save({ providers: { openai: { baseUrl: 'ftp://x' } } }), /HTTP\(S\) base URL/);
  assert.throws(() => models.save({ routes: { worker: { provider: 'anthropic' } } }), /Unknown provider/);
  assert.throws(() => models.save({ routes: { worker: { provider: 'local' } } }), /Unknown provider/, 'the bundled local model is gone');
  assert.deepEqual(createModels({ stateDir }).read().routes.worker, { provider: 'claude', model: 'opus' }, 'reloads from disk');
});

test('a fresh book routes helpers to Codex; a saved route is read back as it was', async () => {
  const stateDir = dir();
  writeFileSync(join(stateDir, 'models.json'), JSON.stringify({ routes: { worker: { provider: 'openai', model: 'gpt-5' } },
    providers: { openai: { baseUrl: 'https://x.example/v1', apiKey: 'k' } } }));
  const models = createModels({ stateDir });
  assert.deepEqual(models.read().routes, { worker: { provider: 'openai', model: 'gpt-5' }, wake: { provider: 'openai', model: 'gpt-5' }, assistant: { provider: 'codex', model: '' } },
    'a book from before waking had its own route wakes where its helpers run');
  const fresh = createModels({ stateDir: dir() });
  assert.equal(fresh.routeFor('worker'), 'codex');
  assert.equal(fresh.enabled(), true);
  assert.deepEqual(fresh.read().kinds.map((k) => k.id), ['codex', 'claude', 'openai']);
  assert.equal('localModel' in fresh.read(), false);
  const status = await createModels({ stateDir: dir(), claudeRunner: signedOut }).status();
  assert.equal('local' in status, false);
});

test('the OpenAI-compatible endpoint completes and lists models with the stored key', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body && JSON.parse(init.body) });
    if (url.endsWith('/chat/completions')) return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'From the endpoint' } }] }) };
    if (url.endsWith('/models')) return { ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'zeta' }, { id: 'alpha', display_name: 'Alpha' }] }) };
    return { ok: false, status: 404, text: async () => 'nope' };
  };
  const models = createModels({ stateDir: dir(), fetch });
  models.save({ providers: { openai: { apiKey: 'O-KEY', baseUrl: 'https://llm.example/v1/' } } });
  models.save({ routes: { planner: { provider: 'openai', model: 'alpha' }, worker: { provider: 'openai', model: 'zeta', effort: 'low' } } });
  const o = await models.complete({ role: 'worker', system: 'Be brief', prompt: 'Hi', maxTokens: 50 });
  assert.deepEqual(o, { provider: 'openai', model: 'zeta', text: 'From the endpoint' });
  assert.equal(calls[0].url, 'https://llm.example/v1/chat/completions');
  assert.equal(calls[0].headers.authorization, 'Bearer O-KEY');
  assert.equal(calls[0].body.model, 'zeta');
  assert.equal(calls[0].body.reasoning_effort, 'low');
  assert.deepEqual(calls[0].body.messages[0], { role: 'system', content: 'Be brief' });
  assert.equal((await models.complete({ model: 'alpha', prompt: 'Hi' })).model, 'alpha', 'a caller may name the model');
  assert.equal(calls.at(-1).body.reasoning_effort, undefined);
  assert.deepEqual(await models.list('openai'), [{ id: 'alpha', label: 'Alpha' }, { id: 'zeta', label: 'zeta' }]);
  assert.equal(calls.at(-1).method, 'GET');
  const tested = await models.test({ provider: 'openai', model: 'alpha' });
  assert.equal(tested.ok, true);
  assert((await models.test({ provider: 'openai', model: 'alpha', baseUrl: 'https://draft.example/v1', apiKey: 'DRAFT' })).ok);
  assert.equal(calls.at(-1).url, 'https://draft.example/v1/chat/completions');
  assert.equal(calls.at(-1).headers.authorization, 'Bearer DRAFT');
  assert.equal(models.read().providers.openai.baseUrl, 'https://llm.example/v1');
  assert.equal((await models.test({ provider: 'openai', model: 'alpha', baseUrl: 'https://other.example' })).ok, false);
  assert.equal(tested.detail, 'From the endpoint');
  assert.equal((await models.complete({ role: 'worker', provider: 'local', prompt: 'x' })).provider, 'openai', 'an unknown provider falls back to the route');
  assert.deepEqual(await models.test({ provider: 'local' }).catch((error) => error.message), 'Unknown provider');
  await assert.rejects(models.complete({ role: 'worker', prompt: '' }), /prompt is missing/);
  const failing = createModels({ stateDir: dir(), fetch: async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ error: { message: 'bad key' } }) }) });
  failing.save({ providers: { openai: { apiKey: 'k' } } });
  assert.deepEqual((({ ok, detail }) => ({ ok, detail }))(await failing.test({ provider: 'openai', model: 'm' })), { ok: false, detail: 'Endpoint returned 401: bad key' });
  const previous = failing.endpoint();
  assert.equal((await failing.test({ provider: 'openai', model: 'm', apiKey: 'draft-key', baseUrl: 'https://draft.example/v1' })).ok, false);
  assert.deepEqual(failing.endpoint(), previous);
  await assert.rejects(createModels({ stateDir: dir(), fetch }).list('openai'), /Set an API key/);
});

test('Claude runs the signed-in CLI in print mode with tools and settings off', async () => {
  const runs = [];
  const claudeRunner = async ({ args, input, cwd }) => {
    runs.push({ args, input, cwd });
    if (args[0] === 'auth') return { stdout: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'me@example.com', subscriptionType: 'max' }), code: 0 };
    return { stdout: JSON.stringify({ type: 'result', is_error: false, result: 'From Claude Code' }), code: 0 };
  };
  const models = createModels({ stateDir: dir(), claudeRunner });
  models.save({ routes: { planner: { provider: 'claude', model: '' }, worker: { provider: 'claude', model: 'claude-opus-5-5' } } });
  assert.deepEqual(await models.complete({ role: 'worker', system: 'Sys', prompt: 'Say hi' }), { provider: 'claude', model: 'claude-opus-5-5', text: 'From Claude Code' });
  const { args, input, cwd } = runs[0];
  assert.equal(input, 'Say hi');
  assert.match(cwd, /claude-workspace$/);
  for (const flag of ['-p', '--no-session-persistence', '--restricted', '--strict-mcp-config']) assert.ok(args.includes(flag), flag);
  assert(!args.includes('--bare'), 'bare mode would ignore the signed-in account');
  assert.equal(args[args.indexOf('--output-format') + 1], 'json');
  assert.equal(args[args.indexOf('--system-prompt') + 1], 'Sys');
  assert.equal(args[args.indexOf('--model') + 1], 'claude-opus-5-5');
  models.save({ routes: { worker: { provider: 'claude', model: '' } } });
  await models.complete({ prompt: 'x' });
  assert.equal(runs[1].args.includes('--model'), false, 'a blank model leaves the CLI default');
  assert.deepEqual((await models.status()).claude, { ready: true, detail: 'Signed in as me@example.com · max' });
  assert.ok((await models.list('claude')).some((m) => m.id === 'opus'));
  assert.deepEqual(await models.login('claude'), { terminal: 'claude auth login' });
  // the CLI exits 1 and still prints a JSON result for failures such as an expired login
  const erroring = createModels({ stateDir: dir(), claudeRunner: async ({ args }) => args[0] === 'auth'
    ? { stdout: JSON.stringify({ loggedIn: false }), code: 1 }
    : { stdout: JSON.stringify({ is_error: true, result: 'Failed to authenticate: run claude auth login' }), stderr: '', code: 1 } });
  assert.deepEqual((await erroring.status()).claude, { ready: false, detail: 'Not signed in', canSignIn: true });
  const tested = await erroring.test({ provider: 'claude' });
  assert.equal(tested.ok, false);
  assert.match(tested.detail, /Failed to authenticate/);
  const crashing = createModels({ stateDir: dir(), claudeRunner: async () => ({ stdout: '', stderr: 'boom', code: 2 }) });
  await assert.rejects(crashing.complete({ provider: 'claude', prompt: 'x' }), /claude exited with 2: boom/);
});

test('Codex completes on an ephemeral thread, reports its account, lists models and signs in', async () => {
  class FakeCodex extends EventEmitter {
    closed = false;
    requests = [];
    account = { type: 'chatgpt', email: 'me@example.com', planType: 'pro' };
    async initialize() {}
    async request(method, params) {
      this.requests.push({ method, params });
      if (method === 'account/read') return { account: this.account, requiresOpenaiAuth: true };
      if (method === 'model/list') return { data: [{ id: 'gpt-5-codex', displayName: 'GPT-5 Codex', description: 'd', hidden: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'x' }, { reasoningEffort: 'medium' }, 'high'] }, { id: 'secret', displayName: 'x', hidden: true }] };
      if (method === 'account/login/start') return { type: 'chatgpt', authUrl: 'https://auth.openai.com/x' };
      if (method === 'thread/start') return { thread: { id: 't1' } };
      if (method === 'turn/start') {
        setTimeout(() => {
          this.emit('notice', 'item/completed', { threadId: 't1', turnId: 'u1', item: { type: 'agentMessage', text: 'Hello from Codex' } });
          this.emit('notice', 'turn/completed', { threadId: 't1', turn: { id: 'u1', status: 'completed', items: [] } });
        }, 5);
        return { turn: { id: 'u1', status: 'inProgress', items: [] } };
      }
      return {};
    }
    close() { this.closed = true; }
  }
  const fake = new FakeCodex();
  const opened = [];
  const models = createModels({ stateDir: dir(), codexClient: () => fake, claudeRunner: signedOut, openUrl: async (result) => opened.push(result.authUrl) });
  models.save({ routes: { planner: { provider: 'codex', model: '' }, worker: { provider: 'codex', model: 'gpt-5-codex' } } });
  assert.deepEqual(await models.complete({ role: 'worker', system: 'Sys', prompt: 'Say hi' }), { provider: 'codex', model: 'gpt-5-codex', text: 'Hello from Codex' });
  const start = fake.requests.find((r) => r.method === 'thread/start');
  assert.equal(start.params.model, 'gpt-5-codex');
  assert.equal(start.params.developerInstructions, 'Sys');
  assert.deepEqual(fake.requests.find((r) => r.method === 'turn/start').params.input, [{ type: 'text', text: 'Say hi' }]);
  const status = await models.status();
  assert.deepEqual(status.codex, { ready: true, detail: 'Signed in as me@example.com · pro' });
  assert.deepEqual(Object.keys(status).sort(), ["claude", "codex", "openai"]);
  assert.equal(status.openai.ready, false);
  assert.deepEqual((await models.list('codex')).map((m) => m.id), ['', 'gpt-5-codex']);
  assert.deepEqual((await models.list('codex'))[1].efforts, ['low', 'medium', 'high'], 'the efforts a model takes, however the server spells them');
  assert.equal((await models.list('codex'))[1].defaultEffort, 'medium');
  fake.account = null;
  assert.deepEqual((await models.status()).codex, { ready: false, detail: 'Not signed in', canSignIn: true });
  assert.deepEqual(await models.login('codex'), { browser: true });
  assert.deepEqual(opened, ['https://auth.openai.com/x']);
  await assert.rejects(models.login('openai'), /no sign-in/);
  models.close();
  assert.equal(fake.closed, true);
});

test('with a key store the API key lives there, not in the settings file', () => {
  const stateDir = dir();
  let kept = 'stored-key';
  const keyStore = { read: () => kept, write: (value) => { kept = value; } };
  const models = createModels({ stateDir, keyStore });
  const onDisk = () => readFileSync(join(stateDir, 'models.json'), 'utf8');
  assert.equal(models.read().providers.openai.hasKey, true);
  models.save({ providers: { openai: { apiKey: 'new-key' } } });
  assert.equal(kept, 'new-key');
  assert(!onDisk().includes('new-key'));
  assert.equal(createModels({ stateDir, keyStore }).read().providers.openai.hasKey, true, 'read back from the store after a restart');
  models.save({ providers: { openai: { apiKey: '-' } } });
  assert.equal(kept, '');
  assert.equal(models.read().providers.openai.hasKey, false);
});

test('providers that act for a worker get its tools: Codex and Claude over MCP, the endpoint as functions', async () => {
  class ToolCodex extends EventEmitter {
    requests = [];
    async initialize() {}
    async request(method, params) {
      this.requests.push({ method, params });
      if (method === 'thread/start') return { thread: { id: 'tw' } };
      if (method === 'turn/start') setTimeout(() => this.emit('notice', 'turn/completed', { threadId: 'tw', turn: { id: 'u', status: 'completed', items: [{ type: 'agentMessage', text: 'The design is on page 2.' }] } }), 5);
      return {};
    }
    close() {}
  }
  const fake = new ToolCodex();
  const claudeArgs = [];
  const claudeCwd = [];
  const posts = [];
  const replies = [
    { choices: [{ message: { content: null, tool_calls: [
      { id: 'c1', function: { name: 'canvas_write', arguments: '{"markdown":"# Index design"}' } },
      { id: 'c2', function: { name: 'canvas_erase', arguments: '{"blockIds":["x"]}' } },
      { id: 'c3', function: { name: 'shell_run', arguments: '{}' } }] } }] },
    { choices: [{ message: { content: 'Written.' } }] },
  ];
  const models = createModels({ stateDir: dir(), codexClient: () => fake,
    claudeRunner: async ({ args, cwd }) => { claudeArgs.push(args); claudeCwd.push(cwd); return { stdout: JSON.stringify({ result: 'Done by Claude.' }), code: 0 }; },
    fetch: async (url, init) => { posts.push(JSON.parse(init.body)); return { ok: true, status: 200, text: async () => JSON.stringify(replies.shift()) }; } });
  models.save({ providers: { openai: { baseUrl: 'https://llm.example/v1', apiKey: 'k' } }, routes: { planner: { provider: 'codex', model: '' }, worker: { provider: 'codex', model: '' } } });
  const called = [];
  let servers = 0;
  const tools = [{ name: 'canvas.write', description: 'Write to the canvas', inputSchema: { type: 'object', properties: { markdown: { type: 'string' } }, required: ['markdown'] } },
    { name: 'canvas.erase', description: 'Erase blocks', inputSchema: { type: 'object', properties: {} } }];
  const server = { command: 'node', args: ['mcp-client.cjs', '/run/descriptor.json'], env: {} };
  const withTools = { role: 'worker', system: 'Do the work.', prompt: 'Write the design', tools, workspace: '/home/u/project', mcpServer: () => { servers++; return server; },
    callTool: async (name, args) => { called.push([name, args]); if (name === 'canvas.erase') throw Error('Unknown block x'); return { blockIds: ['b1'] }; } };

  // Codex: the server is part of the thread's own configuration; nothing Codex-specific is left.
  assert.deepEqual(await models.complete(withTools), { provider: 'codex', model: '', text: 'The design is on page 2.', nativeTools: true });
  const start = fake.requests.find((r) => r.method === 'thread/start').params;
  assert.deepEqual(start.config, { mcp_servers: { adam: { ...server, default_tools_approval_mode: 'approve', tool_timeout_sec: 180 } }, features: { shell_tool: true }, sandbox_workspace_write: { network_access: true } });
  assert.equal(start.dynamicTools, undefined);
  assert.equal(start.developerInstructions, withTools.system);
  assert.deepEqual([start.cwd, start.sandbox], ['/home/u/project', 'workspace-write'], 'it works in the user\'s folder, inside Codex\'s sandbox');

  // Claude: the same server, and leave to use what it offers.
  assert.equal((await models.complete({ ...withTools, provider: 'claude' })).text, 'Done by Claude.');
  const args = claudeArgs.at(-1);
  assert.equal(args[args.indexOf('--system-prompt') + 1], withTools.system);
  assert.deepEqual(JSON.parse(args[args.indexOf('--mcp-config') + 1]), { mcpServers: { adam: { type: 'stdio', ...server } } });
  assert.equal(args[args.indexOf('--allowedTools') + 1], 'mcp__adam,Bash,Read,Edit,Write,Glob,Grep', 'with its own file and command tools in the folder');
  assert(args.includes('--strict-mcp-config') && !args.includes('--restricted'));
  assert.equal(claudeCwd.at(-1), '/home/u/project');
  assert.equal(servers, 2);
  assert.deepEqual(called, [], 'those two call through the server, not through this process');

  // The endpoint: functions, each call run through the caller, results sent back until it answers.
  assert.deepEqual(await models.complete({ ...withTools, provider: 'openai', model: 'm' }), { provider: 'openai', model: 'm', text: 'Written.', nativeTools: true });
  assert.equal(servers, 2, 'no server is made for the endpoint');
  assert.deepEqual(posts[0].messages, [
    { role: 'system', content: withTools.system },
    { role: 'user', content: withTools.prompt },
  ]);
  assert.deepEqual(posts[0].tools.map((t) => [t.type, t.function.name]), [['function', 'canvas_erase'], ['function', 'canvas_write']], 'sorted by name, whatever order the caller gave');
  assert.deepEqual(called, [['canvas.write', { markdown: '# Index design' }], ['canvas.erase', { blockIds: ['x'] }]], 'calls reach the caller under their real names');
  const sent = posts[1].messages.filter((m) => m.role === 'tool');
  assert.deepEqual(sent.map((m) => m.tool_call_id), ['c1', 'c2', 'c3']);
  assert.equal(sent[0].content, '{"blockIds":["b1"]}');
  assert.match(sent[1].content, /"outcome":"failed","tool":"canvas\.erase","because":"Unknown block x"/);
  assert.match(sent[2].content, /Unknown tool shell_run\. Tools: canvas_write, canvas_erase/);

  // Without tools nothing changes for the thread.
  const before = fake.requests.length;
  assert.deepEqual(await models.complete({ prompt: 'Plan' }), { provider: 'codex', model: '', text: 'The design is on page 2.' });
  assert.equal(fake.requests.slice(before).find((r) => r.method === 'thread/start').params.config, undefined);
  assert.equal(fake.requests.at(-2).params.sandbox ?? fake.requests.slice(before).find((r) => r.method === 'thread/start').params.sandbox, 'read-only', 'without tools there is no folder');
  await assert.rejects(models.complete({ role: 'worker', system: 'x'.repeat(50000), prompt: 'p' }), /system text is 50,000 characters; at most 48,000/);
});

// A Codex app-server stand-in that keeps threads across instances (its rollouts on disk), loads
// one only on thread/start or thread/resume, and reports token usage per model request.
function codexStore() {
  const persisted = new Set();
  let n = 0;
  class Server extends EventEmitter {
    closed = false;
    requests = [];
    loaded = new Set();
    usage = { inputTokens: 1000, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 5 };
    async initialize() {}
    async request(method, params) {
      this.requests.push({ method, params });
      if (method === 'thread/start') {
        const id = 'thread-' + ++n;
        if (!params.ephemeral) persisted.add(id);
        this.loaded.add(id);
        return { thread: { id } };
      }
      if (method === 'thread/resume') {
        if (!persisted.has(params.threadId)) throw Error('thread/resume (-32600): no rollout found for ' + params.threadId);
        this.loaded.add(params.threadId);
        // The app-server repeats the thread's last usage report, which belongs to an earlier turn.
        setTimeout(() => this.emit('notice', 'thread/tokenUsage/updated', { threadId: params.threadId, turnId: 'earlier', tokenUsage: { last: { inputTokens: 99999, cachedInputTokens: 99999, outputTokens: 1 }, total: {} } }), 0);
        return { thread: { id: params.threadId } };
      }
      if (method === 'turn/start') {
        if (!this.loaded.has(params.threadId)) throw Error('turn/start (-32600): thread not loaded');
        const turnId = 'turn-' + ++n;
        setTimeout(() => {
          // Two model requests in this turn: a tool call and the answer.
          for (const last of [this.usage, { ...this.usage, inputTokens: this.usage.inputTokens + 50, cachedInputTokens: this.usage.inputTokens }])
            this.emit('notice', 'thread/tokenUsage/updated', { threadId: params.threadId, turnId, tokenUsage: { last, total: {} } });
          this.emit('notice', 'turn/completed', { threadId: params.threadId, turn: { id: turnId, status: 'completed', items: [{ type: 'agentMessage', text: 'Answer ' + turnId }] } });
        }, 5);
        return { turn: { id: turnId } };
      }
      if (method === 'thread/unsubscribe') return { status: 'unsubscribed' };
      return {};
    }
    close() { this.closed = true; }
  }
  return { Server, persisted };
}

test('Codex keeps a thread for follow-ups, resumes it with the same settings, after a restart too, and measures each turn', async () => {
  const { Server } = codexStore();
  const servers = [];
  const samples = [];
  const models = createModels({ stateDir: dir(), claudeRunner: signedOut, codexClient: () => { const s = new Server(); servers.push(s); return s; },
    cacheMetrics: { record: (sample) => samples.push(sample) } });
  models.save({ routes: { worker: { provider: 'codex', model: 'gpt-x' } } });
  const tools = [{ name: 'canvas.write', description: 'Write', inputSchema: { type: 'object' } }];
  let descriptor = 0;
  const task = { system: 'Sys', tools, mcpServer: () => ({ command: 'node', args: ['bridge', '/run/' + ++descriptor + '.json'], env: {} }), keep: true };
  const told = [];
  const first = await models.complete({ ...task, prompt: 'Step one', onSession: (s) => told.push(s) });
  const s1 = servers[0];
  const start = s1.requests.find((r) => r.method === 'thread/start').params;
  assert.equal(start.ephemeral, false, 'a kept thread is persisted, so it can be resumed after a restart');
  assert.equal(first.session.id, 'thread-1');
  assert.equal(first.session.resumed, false);
  assert.deepEqual(told.map((s) => s.id), ['thread-1'], 'the thread is named as soon as it exists');
  assert.deepEqual(first.session.usage, { inputTokens: 2050, cachedInputTokens: 1000, cacheWriteTokens: 0, outputTokens: 10, estimatedCost: null, countersMissing: false });
  assert.equal(s1.requests.at(-1).method, 'thread/unsubscribe', 'the completion lets go of its thread');

  // The follow-up resumes the same thread with identical settings, given this completion's tool server.
  s1.usage = { inputTokens: 3000, cachedInputTokens: 2800, cacheWriteInputTokens: 0, outputTokens: 5 };
  const second = await models.complete({ ...task, prompt: 'Step two', resume: first.session });
  const resume = s1.requests.find((r) => r.method === 'thread/resume').params;
  const { ephemeral, ...settings } = start;
  assert.deepEqual({ ...resume, config: { ...resume.config, mcp_servers: null } }, { threadId: 'thread-1', ...settings, config: { ...settings.config, mcp_servers: null }, excludeTurns: true });
  assert.deepEqual(resume.config.mcp_servers.adam.args, ['bridge', '/run/2.json'], 'the tool server is this completion\'s, under the same name');
  assert.equal(s1.requests.filter((r) => r.method === 'thread/start').length, 1);
  assert.equal(second.session.resumed, true);
  assert.equal(second.session.usage.cachedInputTokens, 2800 + 3000, 'the repeated report of an earlier turn is not counted');

  // After the app-server restarted, the follow-up loads the thread again with thread/resume.
  s1.closed = true;
  const third = await models.complete({ ...task, prompt: 'Step three', resume: second.session });
  const s2 = servers[1];
  assert.ok(s2 && s2 !== s1, 'a new app-server was started');
  assert.deepEqual(s2.requests.filter((r) => r.method.startsWith('thread/')).map((r) => [r.method, r.params.threadId]), [['thread/resume', 'thread-1'], ['thread/unsubscribe', 'thread-1']]);
  assert.equal(third.session.resumed, true);
  assert.equal(s2.requests.find((r) => r.method === 'turn/start').params.threadId, 'thread-1');

  // Changed instructions, a different model or a thread the server no longer has: a new thread.
  const changed = await models.complete({ ...task, system: 'Other', prompt: 'x', resume: third.session });
  assert.equal(changed.session.resumed, false);
  assert.match(changed.session.fresh, /model, instructions, folder or tools changed/);
  assert.notEqual(changed.session.id, 'thread-1');
  const lost = await models.complete({ ...task, prompt: 'x', resume: { ...third.session, id: 'thread-gone' } });
  assert.equal(lost.session.resumed, false);
  assert.match(lost.session.fresh, /could not resume it: thread\/resume .*no rollout/);

  // Not kept: an ephemeral thread, nothing to resume, and the result shape is as before.
  const plain = await models.complete({ prompt: 'Plain' });
  assert.equal(s2.requests.filter((r) => r.method === 'thread/start').at(-1).params.ephemeral, true);
  assert.equal(plain.session, undefined);
  const refused = await models.complete({ prompt: 'Plain', resume: first.session });
  assert.equal(refused.session.resumed, false);
  assert.equal(refused.session.id, null);
  assert.match(refused.session.fresh, /not kept/);

  assert.deepEqual(samples.map((s) => [s.route, s.model, s.kind]), [['codex', 'gpt-x', 'fresh'], ['codex', 'gpt-x', 'continuation'], ['codex', 'gpt-x', 'continuation'],
    ['codex', 'gpt-x', 'fresh'], ['codex', 'gpt-x', 'fresh'], ['codex', 'gpt-x', 'fresh'], ['codex', 'gpt-x', 'fresh']]);
  assert.ok(samples.every((s) => s.countersMissing === false && Number.isFinite(s.latencyMs) && !('prompt' in s) && !('text' in s)));
  // A run that works in the folder gets an app-server of its own each time, so the commands it
  // ran end with it; its kept thread is on disk and the next app-server resumes it all the same.
  const before = servers.length;
  const inFolder = { ...task, workspace: '/home/u/project' };
  const f1 = await models.complete({ ...inFolder, prompt: 'In the folder' });
  const f2 = await models.complete({ ...inFolder, prompt: 'Again', resume: f1.session });
  assert.equal(servers.length, before + 2);
  assert.equal(servers.at(-1).requests.find((r) => r.method === 'thread/resume').params.threadId, f1.session.id);
  assert.equal(f2.session.resumed, true);
  assert.equal(servers.at(-1).requests.find((r) => r.method === 'thread/resume').params.cwd, '/home/u/project');
  models.close();
});

test('Claude keeps its session for follow-ups with --session-id and --resume, from the same folder, and reads the cache counters', async () => {
  const runs = [];
  const gone = new Set();
  let reply = { input_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 25000, output_tokens: 9 };
  const claudeRunner = async ({ args, input, cwd }) => {
    runs.push({ args, input, cwd });
    const resumed = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null;
    if (resumed && gone.has(resumed)) return { stdout: 'No conversation found with session ID: ' + resumed + '\n', stderr: '', code: 1 };
    const id = resumed ?? (args.includes('--session-id') ? args[args.indexOf('--session-id') + 1] : 'throwaway');
    return { stdout: JSON.stringify({ type: 'result', is_error: false, result: 'ok ' + input, session_id: id, total_cost_usd: 0.01, usage: reply }), code: 0 };
  };
  const samples = [];
  const models = createModels({ stateDir: dir(), claudeRunner, cacheMetrics: { record: (s) => samples.push(s) } });
  models.save({ routes: { worker: { provider: 'claude', model: 'haiku' } } });
  const task = { system: 'Sys', keep: true, tools: [{ name: 'canvas.write', description: 'Write', inputSchema: { type: 'object' } }], workspace: '/home/u/project',
    mcpServer: () => ({ command: 'node', args: ['bridge', '/run/' + runs.length + '.json'], env: {} }) };
  const told = [];
  const first = await models.complete({ ...task, prompt: 'one', onSession: (s) => told.push(s.id) });
  const a = runs[0].args;
  assert.ok(!a.includes('--no-session-persistence') && !a.includes('--bare'));
  const id = a[a.indexOf('--session-id') + 1];
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(told, [id], 'the session id is known before the CLI runs');
  assert.equal(first.session.id, id);
  assert.deepEqual(first.session.usage, { inputTokens: 25003, cachedInputTokens: 0, cacheWriteTokens: 25000, outputTokens: 9, estimatedCost: 0.01, countersMissing: false });

  reply = { input_tokens: 4, cache_read_input_tokens: 24990, cache_creation_input_tokens: 60, output_tokens: 7 };
  const second = await models.complete({ ...task, prompt: 'two', resume: first.session });
  const b = runs[1].args;
  assert.equal(b[b.indexOf('--resume') + 1], id);
  assert.ok(!b.includes('--session-id'));
  assert.equal(runs[1].cwd, runs[0].cwd, 'resumed from the same working directory, where the CLI finds its session');
  const strip = (args) => args.filter((arg, i) => !['--resume', '--session-id'].includes(arg) && !['--resume', '--session-id', '--mcp-config'].includes(args[i - 1]) && arg !== '--mcp-config');
  assert.deepEqual(strip(b), strip(a), 'model, prompt, tools and flags are unchanged');
  assert.equal(second.session.resumed, true);
  assert.equal(second.session.usage.cachedInputTokens, 24990);

  // A session the CLI no longer has: it says so and nothing ran, so a new session starts.
  gone.add(id);
  const third = await models.complete({ ...task, prompt: 'three', resume: second.session });
  assert.equal(runs.length, 4);
  assert.ok(runs[3].args.includes('--session-id'));
  assert.equal(third.session.resumed, false);
  assert.match(third.session.fresh, /No conversation found/);
  assert.notEqual(third.session.id, id);

  // Not kept (a protected book): no session on disk, as before.
  const plain = await models.complete({ ...task, keep: false, prompt: 'four', resume: third.session });
  assert.ok(runs[4].args.includes('--no-session-persistence') && !runs[4].args.includes('--resume'));
  assert.equal(plain.session.id, null);
  assert.deepEqual(samples.map((s) => s.kind), ['fresh', 'continuation', 'fresh', 'fresh']);
  assert.deepEqual([samples[1].cachedInputTokens, samples[1].cacheWriteTokens, samples[1].inputTokens], [24990, 60, 25054]);

  // A CLI that prints no usage leaves the counters missing, not zero.
  const bare = createModels({ stateDir: dir(), claudeRunner: async () => ({ stdout: JSON.stringify({ result: 'x' }), code: 0 }), cacheMetrics: { record: (s) => samples.push(s) } });
  await bare.complete({ provider: 'claude', prompt: 'x' });
  assert.equal(samples.at(-1).countersMissing, true);
});

test('a route can have Adam run the steps on Claude: the provider only writes text, each tool call is Adam\'s, and nothing of the provider\'s acts', async () => {
  const asked = [], called = [];
  const replies = ['ADAM_TOOL {"name": "canvas.read", "arguments": {}}', '```\nADAM_TOOL {"name": "canvas.write", "arguments": {"markdown": "# Plan"}}\n```',
    'ADAM_TOOL {not json}', 'ADAM_TOOL {"name": "rm.rf", "arguments": {}}', 'The plan is on the page.'];
  const models = createModels({ stateDir: dir(), claudeRunner: async ({ args, input }) => {
    if (args[0] === 'auth') return { stdout: JSON.stringify({ loggedIn: true }), code: 0 };
    asked.push({ args, input });
    return { stdout: JSON.stringify({ result: replies[asked.length - 1] }), code: 0 };
  } });
  models.save({ routes: { worker: { provider: 'claude', model: 'sonnet', loop: 'own' } } });
  assert.deepEqual(models.read().routes.worker, { provider: 'claude', model: 'sonnet', loop: 'own' });
  assert.equal(models.stepsBy('worker'), 'adam');
  assert.equal(models.stepsBy('wake'), 'provider');
  const tools = [{ name: 'canvas.write', description: 'Write', inputSchema: { type: 'object' } }, { name: 'canvas.read', description: 'Read' }];
  const out = await models.complete({ role: 'worker', system: 'You are a helper.', prompt: 'Write the plan.', tools, workspace: '/somewhere', keep: true,
    callTool: async (name, args) => { called.push([name, args]); return name === 'canvas.read' ? { pages: 1 } : { ok: true }; },
    mcpServer: () => { throw Error('no MCP server is made when Adam runs the steps'); } });
  assert.equal(out.text, 'The plan is on the page.');
  assert.deepEqual(called, [['canvas.read', {}], ['canvas.write', { markdown: '# Plan' }]]);
  assert.equal(asked.length, 5);
  // Each step is a plain completion: no MCP server, none of Claude's own tools, nothing kept, not in the user's folder.
  for (const { args } of asked) {
    assert.equal(args.includes('--mcp-config'), false);
    assert.equal(args.includes('--restricted'), true);
    assert.equal(args.includes('--no-session-persistence'), true);
  }
  assert.match(asked[0].args[asked[0].args.indexOf('--system-prompt') + 1], /^You are a helper\.[\s\S]*ADAM_TOOL \{"name"[\s\S]*- canvas\.read: Read[\s\S]*- canvas\.write: Write/);
  assert.equal(asked[0].input, 'The assignment:\nWrite the plan.');
  assert.match(asked[4].input, /1\. You called canvas\.read with \{\}\n   Result: \{"pages":1\}\n2\. You called canvas\.write[\s\S]*3\. You called \? with \{\}\n   Result: That ADAM_TOOL line was not valid JSON[\s\S]*4\. You called rm\.rf[\s\S]*Unknown tool rm\.rf/);
  // A step may hold several calls, a line each: they run in order in that one step, and the next is asked with every result.
  asked.length = 0; called.length = 0;
  replies.splice(0, replies.length, 'ADAM_TOOL {"name": "canvas.read", "arguments": {"page": 1}}\nADAM_TOOL {"name": "canvas.read", "arguments": {"page": 2}}\nADAM_TOOL {"name": "canvas.write", "arguments": {"markdown": "x"}}', 'Both read, one written.');
  const many = await models.complete({ role: 'worker', system: 'You are a helper.', prompt: 'Read both and write.', tools, workspace: '/somewhere',
    callTool: async (name, args) => { called.push([name, args]); return { ok: true }; } });
  assert.equal(many.text, 'Both read, one written.');
  assert.deepEqual(called, [['canvas.read', { page: 1 }], ['canvas.read', { page: 2 }], ['canvas.write', { markdown: 'x' }]]);
  assert.equal(asked.length, 2, 'three calls took one step');
  assert.match(asked[0].args[asked[0].args.indexOf('--system-prompt') + 1], /A step may hold several calls/);
  assert.match(asked[1].input, /1\. You called canvas\.read with \{"page":1\}[\s\S]*2\. You called canvas\.read with \{"page":2\}[\s\S]*3\. You called canvas\.write/);
  // The same route with the provider running its own steps is unchanged, and the endpoint never stores the choice.
  models.save({ routes: { worker: { provider: 'claude', model: 'sonnet', loop: '' } } });
  assert.deepEqual(models.read().routes.worker, { provider: 'claude', model: 'sonnet' });
  assert.throws(() => models.save({ routes: { worker: { provider: 'claude', model: '', loop: 'theirs' } } }), /who runs the steps/);
});

test('a Claude completion that can be told more runs as a stream: a message sent while it works is taken in at its next step, and a result is not the end while one is waiting', async () => {
  const sent = [];
  let onMessage, close, args;
  const claudeStream = (given) => {
    args = given.args; onMessage = given.onMessage;
    return { send: (message) => sent.push(message.message.content), end: () => close({ code: 0, stderr: '', stray: '' }), closed: new Promise((resolve) => { close = resolve; }) };
  };
  const models = createModels({ stateDir: dir(), claudeStream, claudeRunner: async () => { throw new Error('not the print mode'); } });
  models.save({ routes: { worker: { provider: 'claude', model: 'sonnet' } } });
  let tell;
  const status = [];
  const tools = [{ name: 'canvas.read', description: 'Read', inputSchema: { type: 'object' } }];
  const done = models.complete({ role: 'worker', prompt: 'Write a page', tools, mcpServer: () => ({ command: 'node', args: [] }), live: { attach: (fn) => { tell = fn; }, status: (text) => status.push(text) } });
  await new Promise((resolve) => setImmediate(resolve));
  for (const flag of ['--input-format', '--replay-user-messages', '--verbose']) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json');
  assert.deepEqual(sent, ['Write a page']);
  onMessage({ type: 'user', isReplay: true });
  onMessage({ type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the page.' }, { type: 'tool_use', name: 'x', input: {} }] } });
  assert.deepEqual(status, ['Reading the page.']);
  assert.equal(tell('Make it short'), true);
  // The first result comes before the message was taken in: the CLI answers it next.
  onMessage({ type: 'assistant', message: { content: [{ type: 'text', text: 'Written.' }] } });
  onMessage({ type: 'result', is_error: false, result: 'Written.', session_id: 's1' });
  assert.equal(tell, tell, 'still open');
  onMessage({ type: 'user', isReplay: true });
  onMessage({ type: 'result', is_error: false, result: 'Written, and short.', session_id: 's1' });
  assert.equal((await done).text, 'Written, and short.');
  assert.deepEqual(sent, ['Write a page', 'Make it short']);
  assert.deepEqual(status, ['Reading the page.'], 'the answer is not a status line');
  assert.equal(tell, null, 'nothing can be told once it has ended');
});

test('who thinks for a call: the route as chosen, or Claude and then the endpoint standing in for Codex with its default model when Codex cannot answer', async () => {
  const signedIn = async ({ args }) => (args[0] === 'auth' ? { stdout: JSON.stringify({ loggedIn: true, email: 'u@example.test' }), code: 0 } : { stdout: JSON.stringify({ result: 'x' }), code: 0 });
  const signedOutClaude = async () => ({ stdout: JSON.stringify({ loggedIn: false }), code: 0 });
  const codexReady = () => ({ closed: false, initialize: async () => {}, request: async () => ({ account: { type: 'chatgpt' } }), close() {} });
  const noCodex = () => { throw Object.assign(Error('spawn codex ENOENT'), { code: 'ENOENT' }); };
  // Codex can answer: the route stands as it is.
  const withCodex = createModels({ stateDir: dir(), codexClient: codexReady, claudeRunner: signedIn });
  assert.deepEqual(await withCodex.thinking(), { provider: 'codex', model: '', automatic: false });
  // Codex cannot: Claude stands in, for the route's readers too, and nothing of it is saved.
  const stateDir = dir();
  const withClaude = createModels({ stateDir, codexClient: noCodex, claudeRunner: signedIn });
  const answer = await withClaude.thinking();
  assert.deepEqual([answer.provider, answer.model, answer.automatic], ['claude', '', true]);
  assert.match(answer.reason, /^Codex cannot think here \(/);
  assert.deepEqual([withClaude.route('assistant'), withClaude.routeFor('assistant')], [{ provider: 'claude', model: '' }, 'claude']);
  assert.equal(withClaude.read().routes.assistant.provider, 'codex', 'the book still says what it said');
  assert.equal(withClaude.routeFor('worker'), 'codex', 'only the call\'s thinking is stood in for');
  // A route somebody chose is taken at its word, and ends the standing in.
  withClaude.save({ routes: { assistant: { provider: 'codex', model: 'gpt-x' } } });
  assert.deepEqual(await withClaude.thinking(), { provider: 'codex', model: 'gpt-x', automatic: false });
  assert.equal(withClaude.routeFor('assistant'), 'codex');
  // Neither program: the endpoint, when it has a key and a route names a model for it.
  const withKey = createModels({ stateDir: dir(), codexClient: noCodex, claudeRunner: signedOutClaude });
  withKey.save({ providers: { openai: { apiKey: 'sk-test' } }, routes: { worker: { provider: 'openai', model: 'gpt-endpoint' } } });
  const viaEndpoint = await withKey.thinking();
  assert.deepEqual([viaEndpoint.provider, viaEndpoint.model, viaEndpoint.automatic], ['openai', 'gpt-endpoint', true]);
  // Nobody.
  const nobody = await createModels({ stateDir: dir(), codexClient: noCodex, claudeRunner: signedOutClaude }).thinking();
  assert.deepEqual([nobody.provider, nobody.none, nobody.automatic], [null, true, true]);
  assert.match(nobody.reason, /neither can Claude \(Not signed in\) nor the endpoint \(No API key set\)/);
  // The answer is kept for a while: the providers are not asked for every call.
  let asked = 0;
  const counted = createModels({ stateDir: dir(), codexClient: noCodex, claudeRunner: async (run) => { asked++; return signedIn(run); } });
  await counted.thinking({ now: 1000 }); await counted.thinking({ now: 2000 });
  assert.equal(asked, 1);
  await counted.thinking({ now: 1000 + 61000 });
  assert.equal(asked, 2);
});

test('the small model of a route\'s provider: Haiku on Claude, the newest small model of the same make that Codex or the endpoint lists, the route\'s own where none is, and nobody where the provider cannot answer', async () => {
  const signedIn = async ({ args }) => (args[0] === 'auth' ? { stdout: JSON.stringify({ loggedIn: true }), code: 0 } : { stdout: JSON.stringify({ result: 'x' }), code: 0 });
  const noCodex = () => { throw Object.assign(Error('spawn codex ENOENT'), { code: 'ENOENT' }); };
  const codexWith = (data, account = { type: 'chatgpt' }) => () => ({ closed: false, initialize: async () => {}, close() {},
    request: async (method) => (method === 'model/list' ? { data } : { account }) });
  const listed = [{ id: 'gpt-5.2-codex', isDefault: true, supportedReasoningEfforts: ['low', 'high'] }, { id: 'gpt-5.1-codex-mini', supportedReasoningEfforts: ['low'] },
    { id: 'gpt-5.2-codex-mini', supportedReasoningEfforts: ['low', 'medium'] }, { id: 'other-9-mini' }];
  // Claude: Haiku, whatever the route's model.
  const claude = createModels({ stateDir: dir(), codexClient: noCodex, claudeRunner: signedIn });
  claude.save({ routes: { assistant: { provider: 'claude', model: 'opus' } } });
  assert.deepEqual(await claude.small('assistant'), { provider: 'claude', model: 'claude-haiku-5-5' });
  // Codex with its default model: the newest small one of the default's make, at low effort.
  const codex = createModels({ stateDir: dir(), codexClient: codexWith(listed), claudeRunner: signedOut });
  assert.deepEqual(await codex.small('assistant'), { provider: 'codex', model: 'gpt-5.2-codex-mini', effort: 'low' });
  // Codex listing no small model: the route's own.
  const plain = createModels({ stateDir: dir(), codexClient: codexWith([listed[0]]), claudeRunner: signedOut });
  assert.deepEqual(await plain.small('assistant'), { provider: 'codex', model: '', effort: 'low' });
  // The endpoint: a small model of the same make as the route's, else the route's own.
  const fetch = async (url) => ({ ok: true, status: 200, text: async () => JSON.stringify({ data: [{ id: 'gpt-9' }, { id: 'gpt-9-nano' }, { id: 'gemini-3-flash' }, { id: 'solo' }] }) });
  const endpoint = createModels({ stateDir: dir(), fetch, codexClient: noCodex, claudeRunner: signedOut });
  endpoint.save({ providers: { openai: { apiKey: 'sk-test' } }, routes: { assistant: { provider: 'openai', model: 'gpt-9' } } });
  assert.deepEqual(await endpoint.small('assistant'), { provider: 'openai', model: 'gpt-9-nano' });
  endpoint.save({ routes: { assistant: { provider: 'openai', model: 'solo' } } });
  assert.deepEqual(await endpoint.small('assistant'), { provider: 'openai', model: 'solo' });
  // Nobody signed in: null, asked again only after a while; a provider found ready is not asked again.
  let asked = 0;
  const nobody = createModels({ stateDir: dir(), codexClient: noCodex, claudeRunner: async (run) => { asked++; return signedOut(run); } });
  nobody.save({ routes: { assistant: { provider: 'claude', model: '' } } });
  assert.equal(await nobody.small('assistant', 1000), null);
  assert.equal(await nobody.small('assistant', 2000), null);
  assert.equal(asked, 1);
  await nobody.small('assistant', 1000 + 61000);
  assert.equal(asked, 2);
  asked = 0;
  const ready = createModels({ stateDir: dir(), codexClient: noCodex, claudeRunner: async (run) => { asked++; return signedIn(run); } });
  ready.save({ routes: { assistant: { provider: 'claude', model: '' } } });
  await ready.small('assistant', 1000); await ready.small('assistant', 1000 + 61000);
  assert.equal(asked, 1);
});

test('the turns of a call on Codex are ephemeral forks of one kept base thread, to which the call\'s record is appended; the base is deleted when the call ends', async () => {
  const { Server } = codexStore();
  const servers = [], samples = [];
  // The stand-in forks as Codex does: a fork is a loaded thread of its own.
  class Forking extends Server {
    async request(method, params) {
      if (method === 'thread/fork') { this.requests.push({ method, params }); const id = 'fork-' + this.requests.length; this.loaded.add(id); return { thread: { id } }; }
      return super.request(method, params);
    }
  }
  const models = createModels({ stateDir: dir(), claudeRunner: signedOut, cacheMetrics: { record: s => samples.push(s) }, codexClient: () => { const s = new Forking(); servers.push(s); return s; } });
  models.save({ routes: { assistant: { provider: 'codex', model: 'gpt-x' } } });
  const tools = [{ name: 'canvas.write', description: 'Write', inputSchema: { type: 'object' } }];
  let descriptor = 0;
  const task = { role: 'assistant', system: 'Sys', tools, mcpServer: () => ({ command: 'node', args: ['bridge', '/run/' + ++descriptor + '.json'], env: {} }), workspace: dir(), warm: true, base: 'call-1' };
  const record = ['Who you are.', 'On the call:\nUser: Write a page'];
  const one = await models.complete({ ...task, record: record.slice(), prompt: 'New: write a page' });
  assert.equal(servers.length, 1);
  const s = servers[0];
  const of = (method) => s.requests.filter((r) => r.method === method);
  // The first turn does not wait for a base: it is a thread of its own, told the record with its prompt.
  assert.match(one.text, /^Answer/);
  const own = of('thread/start').find((r) => r.params.ephemeral === true);
  assert.ok(own, 'a thread of its own');
  assert.ok(of('turn/start').some((r) => r.params.input[0].text === 'Who you are.\n\nOn the call:\nUser: Write a page\n\nNew: write a page'));
  // Beside it the base is made: kept, with the tools, given the record, and primed with one small turn.
  await new Promise((resolve) => setTimeout(resolve, 40));
  const base = of('thread/start').find((r) => r.params.ephemeral === false);
  assert.equal(base.params.developerInstructions, 'Sys');
  assert.ok(base.params.config.mcp_servers.adam, 'the base has the tools, so that their definitions are in it');
  assert.deepEqual(of('thread/inject_items')[0].params.items.map((item) => [item.role, item.content[0].text]), record.map((text) => ['developer', text]));
  assert.ok(of('turn/start').some((r) => /single word READY/.test(r.params.input[0].text)), 'primed');
  assert.equal(of('thread/fork').length, 0);
  // The turns after it: only what the record gained is appended, and each is an ephemeral fork of the base, given only its prompt.
  record.push('turn-1 ended. What it did: wrote the page.', 'On the call:\nUser: Shorter');
  await Promise.all([models.complete({ ...task, record: record.slice(), prompt: 'New: shorter' }), models.complete({ ...task, record: record.slice(), prompt: 'New: shorter, again' })]);
  assert.equal(servers.length, 1, 'turns at once share the kept app-server');
  assert.equal(of('thread/start').filter((r) => r.params.ephemeral === false).length, 1);
  assert.deepEqual(of('thread/inject_items').map((r) => r.params.items.length), [2, 2]);
  const baseId = of('thread/fork')[0].params.threadId;
  assert.deepEqual(of('thread/fork').map((r) => [r.params.threadId, r.params.ephemeral, r.params.excludeTurns]), [[baseId, true, true], [baseId, true, true]]);
  assert.ok(of('thread/fork')[0].params.config.mcp_servers.adam, 'a fork has its run\'s tool server');
  assert.deepEqual(of('turn/start').slice(-2).map((r) => r.params.input[0].text).sort(), ['New: shorter', 'New: shorter, again']);
  // The call ends: the base, the only thing on disk, is deleted with the app-server.
  await models.cool();
  assert.deepEqual(of('thread/delete').map((r) => r.params.threadId), [baseId]);
  assert.equal(s.closed, true);
  assert.deepEqual(samples.map(s => s.kind).sort(), ['fork', 'fork', 'fresh', 'prime']);
  assert.ok(samples.every(s => s.callId === task.base));
  assert.ok(samples.find(s => s.kind === 'prime').inputTokens > 0);
});

test('independent Claude turns share a neutral parent and recover from a missing parent', async () => {
  const commands = [], forgotten = [], samples = [];
  let gone = false;
  const models = createModels({ stateDir: dir(), cacheMetrics: { record: s => samples.push(s) },
    forgetClaude: ids => forgotten.push(...ids), claudeRunner: async ({ args, input }) => {
      commands.push({ args, input });
      if (gone && args.includes('--resume')) {
        gone = false;
        return { code: 1, stdout: '', stderr: 'No conversation found' };
      }
      const id = args.includes('--session-id') ? args[args.indexOf('--session-id') + 1] : 'leaf';
      return { stdout: JSON.stringify({ result: 'Done.', session_id: id }), code: 0 };
    } });
  const task = { provider: 'claude', model: 'sonnet', base: 'call-1', record: ['shared'] };
  await Promise.all(['private A', 'private B'].map(prompt => models.complete({ ...task, prompt })));
  const [prime, a, b] = commands;
  assert.equal(commands.length, 3);
  assert.match(prime.input, /shared/);
  assert.doesNotMatch(prime.input, /private/);
  const id = prime.args[prime.args.indexOf('--session-id') + 1];
  for (const leaf of [a, b]) {
    assert.equal(leaf.args[leaf.args.indexOf('--resume') + 1], id);
    assert.ok(leaf.args.includes('--fork-session') && leaf.args.includes('--no-session-persistence'));
  }
  assert.deepEqual([a.input, b.input].sort(), ['private A', 'private B']);
  gone = true;
  await models.complete({ ...task, record: ['shared', 'new fact'], prompt: 'again' });
  assert.match(commands.at(-1).input, /shared[\s\S]*new fact[\s\S]*again/);
  assert.ok(commands.at(-1).args.includes('--no-session-persistence'));
  assert.deepEqual(forgotten, [id]);
  assert.deepEqual(samples.map(s => s.kind), ['prime', 'fork', 'fork', 'fresh']);
  assert.ok(samples.every(s => s.callId === task.base));
});

test('an explicit Claude follow-up forks its selected task and uses the book only if the parent is missing', async () => {
  const commands = [];
  let expired = false;
  const models = createModels({ stateDir: dir(), claudeRunner: async ({ args, input }) => {
    commands.push({ args, input });
    if (expired && args.includes('--resume')) return { stdout: '', stderr: 'No conversation found', code: 1 };
    const id = args[args.indexOf('--session-id') + 1];
    return { stdout: JSON.stringify({ result: 'OK', session_id: id }), code: 0 };
  } });
  const task = { provider: 'claude', keep: true };
  const a = await models.complete({ ...task, prompt: 'A' });
  await models.complete({ ...task, prompt: 'B' });
  const followup = { ...task, resume: a.session, forkParent: true, prompt: 'Follow up A',
    recoverPrompt: text => 'Private result from A. ' + text };
  const child = await models.complete(followup);
  const fork = commands.at(-1);
  assert.equal(fork.args[fork.args.indexOf('--resume') + 1], a.session.id);
  assert.ok(fork.args.includes('--fork-session'));
  assert.notEqual(child.session.id, a.session.id);
  assert.equal(fork.input, 'Follow up A');
  expired = true;
  const recovered = await models.complete(followup);
  assert.equal(recovered.session.resumed, false);
  assert.equal(commands.at(-1).input, 'Private result from A. Follow up A');
});

test('the sessions kept for a call are named in the book while they exist, and what an Adam that was stopped left is removed by the next', async () => {
  // A book that names what an earlier run left.
  let stored = { codex: ['thread-left', 'thread-stuck'], claude: ['11111111-1111-4111-8111-111111111111'] };
  const doc = { read: () => { if (stored === undefined) throw Object.assign(Error('none'), { code: 'ENOENT' }); return stored; }, write: (value) => { stored = JSON.parse(JSON.stringify(value)); } };
  const forgottenClaude = [], forgottenCodex = [];
  let release, running = null;
  const { Server } = codexStore();
  class Forking extends Server {
    async request(method, params) {
      if (method === 'thread/fork') { this.requests.push({ method, params }); const id = 'fork-' + this.requests.length; this.loaded.add(id); return { thread: { id } }; }
      return super.request(method, params);
    }
  }
  const servers = [];
  const models = createModels({ stateDir: dir(), callSessions: doc, codexClient: () => { const s = new Forking(); servers.push(s); return s; },
    forgetClaude: (ids) => forgottenClaude.push(...ids),
    forgetCodex: async (ids) => { forgottenCodex.push(...ids); return { removed: [], gone: [], failed: ids.filter((id) => id === 'thread-stuck').map((id) => ({ id, error: 'busy' })) }; },
    claudeRunner: async ({ args }) => {
      if (args[0] === 'auth') return { stdout: JSON.stringify({ loggedIn: true }), code: 0 };
      if (!args.includes('--session-id')) return { stdout: JSON.stringify({ result: 'Done.' }), code: 0 };
      running = args[args.indexOf('--session-id') + 1];
      await new Promise((resolve) => { release = resolve; });
      return { stdout: JSON.stringify({ result: 'Done.', session_id: running }), code: 0 };
    } });
  // The next Adam that opens the book removes them; what could not be removed stays named.
  assert.deepEqual(await models.sweep(), { removed: 2, left: 1 });
  assert.deepEqual(forgottenClaude, ['11111111-1111-4111-8111-111111111111']);
  assert.deepEqual(forgottenCodex, ['thread-left', 'thread-stuck']);
  assert.deepEqual(stored, { codex: ['thread-stuck'], claude: [] });
  // A Claude session of a call is named from the moment it is started.
  const tools = [{ name: 'canvas.write', description: 'Write', inputSchema: { type: 'object' } }];
  const task = { system: 'Sys', tools, mcpServer: () => ({ command: 'node', args: ['bridge'], env: {} }), workspace: dir() };
  models.save({ routes: { assistant: { provider: 'claude', model: 'sonnet' } } });
  const turn = models.complete({ ...task, role: 'assistant', base: 'call-1', record: ['Who.', 'Said.'], prompt: 'New' });
  for (let i = 0; i < 50 && !running; i++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(stored.claude, [running], 'named while it runs');
  release();
  await turn;
  assert.deepEqual(stored.claude, [running], 'and kept, to be forked');
  // On Codex the base is named once it exists.
  models.save({ routes: { assistant: { provider: 'codex', model: 'gpt-x' } } });
  await models.complete({ ...task, role: 'assistant', warm: true, base: 'call-2', record: ['Who.', 'Said.'], prompt: 'New' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(stored.codex.length, 2);
  assert.ok(stored.codex.includes('thread-stuck') && stored.codex.some((id) => /^thread-\d+$/.test(id)));
  // The calls end: nothing is named any more.
  await models.cool();
  assert.deepEqual(stored, { codex: ['thread-stuck'], claude: [] }, 'but for the one that could not be removed, which is tried again');
  assert.ok(forgottenClaude.includes(running));
});

test('helper model discovery translates Claude and endpoint choices into dispatch parameters', async () => {
  const commands = [], requests = [];
  const models = createModels({ stateDir: dir(), claudeRunner: async ({ args }) => {
    commands.push(args);
    if (args[0] === 'auth') return { stdout: '{"loggedIn":true}' };
    if (args.includes('--input-format')) return { stdout: JSON.stringify({ response: { request_id: 'catalog',
      response: { models: [{ value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', supportedEffortLevels: ['low', 'max'] }] } } }) };
    return { stdout: '{"result":"OK"}' };
  }, fetch: async (url, init) => {
    if (url.endsWith('/models')) return { ok: true, text: async () => JSON.stringify({ data: [
      { id: 'claude-sonnet-5-5', supported_reasoning_efforts: ['medium'] }, { id: 'claude-sonnet-5-4' },
      { id: 'gpt-5.9-mini' }, { id: 'gpt-5.10-mini-2026-01-02' }, { id: 'gpt-5.10-mini' }, { id: 'gpt-5.9' },
      { id: 'api-model', supported_reasoning_efforts: ['medium'] }, { id: 'undisclosed' }] }) };
    requests.push(JSON.parse(init.body));
    return { ok: true, text: async () => '{"choices":[{"message":{"content":"OK"}}]}' };
  } });
  models.save({ providers: { openai: { apiKey: 'secret', baseUrl: 'https://example.test/v1' } } });
  const catalog = await models.helperCatalog();
  assert.ok(!JSON.stringify(catalog).includes('secret'));
  assert.deepEqual(catalog.models.filter(m => m.id.includes('sonnet')).map(m => [m.id, m.efforts]), [['claude-sonnet-5-5', ['low', 'max', 'medium']]]);
  assert.deepEqual((await models.helperCatalog({ query: 'gpt-5' })).models.map(m => m.id), ['gpt-5.10-mini', 'gpt-5.9']);
  assert.equal((await models.selectHelper({ model: 'claude-sonnet-5-5', effort: 'medium' })).provider, 'openai');
  const claude = await models.selectHelper({ model: 'sonnet', effort: 'max' });
  assert.deepEqual(claude, { provider: 'claude', model: 'claude-sonnet-5-5', effort: 'max' });
  await models.complete({ ...claude, prompt: 'OK' });
  assert.equal(commands.at(-1)[commands.at(-1).indexOf('--effort') + 1], 'max');
  const api = await models.selectHelper({ model: 'api-model', effort: 'medium' });
  await models.complete({ ...api, prompt: 'OK' });
  assert.equal(requests[0].reasoning_effort, 'medium');
  await assert.rejects(models.selectHelper({ ...api, effort: 'high' }), /Unsupported effort/);
  assert.equal((await models.selectHelper({ ...api, model: 'undisclosed', effort: 'high' })).effort, 'high');
});

test('the first Claude turn of a call does not wait for the call\'s setup session; the turns after it fork it', async () => {
  const commands = [];
  let release;
  const slow = new Promise((resolve) => { release = resolve; });
  const models = createModels({ stateDir: dir(), claudeRunner: async ({ args, input }) => {
    const id = args.includes('--session-id') ? args[args.indexOf('--session-id') + 1] : 'leaf';
    if (/Reply only READY/.test(input)) await slow;
    commands.push({ args, input });
    return { stdout: JSON.stringify({ result: 'Done.', session_id: id }), code: 0 };
  } });
  const task = { provider: 'claude', model: 'sonnet', base: 'call-2', record: ['shared'] };
  await models.complete({ ...task, prompt: 'first' });
  assert.equal(commands.length, 1, 'the turn ran while the setup was still being made');
  assert.match(commands[0].input, /shared[\s\S]*first/, 'told the whole record');
  assert.ok(!commands[0].args.includes('--resume'));
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await models.complete({ ...task, prompt: 'second' });
  const prime = commands.find((c) => /Reply only READY/.test(c.input));
  const id = prime.args[prime.args.indexOf('--session-id') + 1];
  assert.equal(commands.at(-1).args[commands.at(-1).args.indexOf('--resume') + 1], id, 'the next turn forks the setup session');
});

test('a provider closing stdin during discovery leaves the app running and returns the available aliases', async t => {
  const processes = require('../../runtime/processes.cjs');
  t.mock.method(processes, 'launch', () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = new EventEmitter();
    child.stdin.end = () => {
      process.nextTick(() => {
        child.stdin.emit('error', Object.assign(Error('write EPIPE'), { code: 'EPIPE' }));
        child.emit('close', 1);
      });
    };
    return child;
  });
  const choices = await createModels({ stateDir: dir() }).helperOptions('claude');
  assert(choices.some(choice => choice.id === 'sonnet'));
});

test('a Claude session that goes on keeps its process between turns: the next turn is its next message, a stopped turn ends it, a batch that ended the run lets it finish, and it is closed with its call', async () => {
  const opened = [];
  const claudeStream = (given) => {
    const one = { args: given.args, owner: given.owner, sent: [], ended: false, onMessage: given.onMessage };
    one.closed = new Promise((resolve) => { one.close = resolve; });
    given.signal?.addEventListener('abort', () => { one.ended = true; one.close({ code: 143, stderr: '', stray: '' }); });
    opened.push(one);
    return { send: (message) => one.sent.push(message.message.content), end: () => { one.ended = true; one.close({ code: 0, stderr: '', stray: '' }); }, closed: one.closed };
  };
  const models = createModels({ stateDir: dir(), claudeStream, claudeRunner: async () => { throw new Error('not the print mode'); } });
  models.save({ routes: { worker: { provider: 'claude', model: 'sonnet' } } });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const answer = (one, text) => { one.onMessage({ type: 'user', isReplay: true }); one.onMessage({ type: 'result', is_error: false, result: text, session_id: 's' }); };
  const turn = (prompt, more = {}) => models.complete({ role: 'worker', system: 'You coordinate.', coordinator: true, prompt, warmKey: 'coordinator:call-1', record: more.record, signal: more.signal });

  // The coordinator of a call: its first turn starts the process, which belongs to an owner of its own, and stays.
  const first = turn('events 1', { record: ['user: hello'] });
  await tick();
  assert.equal(opened.length, 1);
  assert.ok(opened[0].owner, 'not the run\'s: kept past it');
  assert.match(opened[0].sent[0], /user: hello[\s\S]*events 1/);
  answer(opened[0], 'Decided 1');
  assert.equal((await first).text, 'Decided 1');
  assert.equal(opened[0].ended, false, 'kept open');
  // Its second turn is the next message to the same process, told only what is new of the record.
  const second = turn('events 2', { record: ['user: hello', 'voice: hi', 'user: move the table'] });
  await tick();
  assert.equal(opened.length, 1, 'no new process');
  assert.match(opened[0].sent[1], /voice: hi[\s\S]*user: move the table[\s\S]*events 2/);
  assert.doesNotMatch(opened[0].sent[1], /user: hello/);
  answer(opened[0], 'Decided 2');
  assert.equal((await second).text, 'Decided 2');
  // A batch that carried the answer ended the run: the turn is left to end by itself, and the next waits for it.
  const early = new AbortController();
  const third = turn('events 3', { signal: early.signal });
  await tick();
  early.abort(Object.assign(Error('ended by its batch'), { drain: true }));
  await assert.rejects(third);
  assert.equal(opened[0].ended, false, 'not killed');
  const fourth = turn('events 4');
  await tick();
  assert.equal(opened[0].sent.length, 3, 'waits for the turn before it');
  answer(opened[0], 'Closing line of 3');
  await tick(); await tick();
  assert.equal(opened[0].sent[3], 'events 4');
  answer(opened[0], 'Decided 4');
  assert.equal((await fourth).text, 'Decided 4');
  // A turn that is stopped takes the process with it; the next starts one.
  const stop = new AbortController();
  const fifth = turn('events 5', { signal: stop.signal });
  await tick();
  stop.abort(Error('stopped'));
  await assert.rejects(fifth);
  assert.equal(opened[0].ended, true);
  const sixth = turn('events 6');
  await tick();
  assert.equal(opened.length, 2);
  answer(opened[1], 'Decided 6');
  await sixth;
  // Other instructions: not the same session to Claude, so a process of its own.
  const other = models.complete({ role: 'worker', system: 'Other instructions.', coordinator: true, prompt: 'x', warmKey: 'coordinator:call-1' });
  await tick();
  assert.equal(opened.length, 3);
  assert.equal(opened[1].ended, true, 'the one it replaces is closed');
  answer(opened[2], 'ok');
  await other;
  // The call ended: nothing of it stays open.
  await models.cool();
  assert.equal(opened[2].ended, true);
  await models.close();
});

test('a kept Claude session continues in its own process: a follow-up of the same session is written to it, and forgetting the session closes it', async () => {
  const opened = [];
  const claudeStream = (given) => {
    const one = { args: given.args, sent: [], ended: false, onMessage: given.onMessage };
    one.closed = new Promise((resolve) => { one.close = resolve; });
    given.signal?.addEventListener('abort', () => { one.ended = true; one.close({ code: 143, stderr: '', stray: '' }); });
    opened.push(one);
    return { send: (message) => one.sent.push(message.message.content), end: () => { one.ended = true; one.close({ code: 0, stderr: '', stray: '' }); }, closed: one.closed };
  };
  const models = createModels({ stateDir: dir(), claudeStream, claudeRunner: async () => { throw new Error('not the print mode'); } });
  models.save({ routes: { worker: { provider: 'claude', model: 'sonnet' } } });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const answer = (one, text) => { one.onMessage({ type: 'user', isReplay: true }); one.onMessage({ type: 'result', is_error: false, result: text }); };
  const a = models.complete({ role: 'worker', prompt: 'Find the receipt', keep: true });
  await tick();
  const id = opened[0].args[opened[0].args.indexOf('--session-id') + 1];
  answer(opened[0], 'Found it');
  const done = await a;
  assert.equal(done.session.id, id);
  assert.equal(opened[0].ended, false);
  // The follow-up: the same session, so the same process, with no --resume of a new one.
  const b = models.complete({ role: 'worker', prompt: 'Now total it', keep: true, resume: done.session, forkParent: true });
  await tick();
  assert.equal(opened.length, 1);
  assert.deepEqual(opened[0].sent, ['Find the receipt', 'Now total it']);
  answer(opened[0], 'It is 831');
  const next = await b;
  assert.deepEqual([next.text, next.session.id, next.session.resumed], ['It is 831', id, true]);
  await models.close();
  assert.equal(opened[0].ended, true);
});

test('a scope\'s workers may run on a model of their own, chosen in that scope\'s section; with none they run on the dispatch model', () => {
  const models = createModels({ stateDir: dir() });
  assert.equal(models.scopeSelection('page'), null);
  models.save({ scopes: { page: { provider: 'claude', model: 'sonnet', effort: 'high' }, browser: null } });
  assert.deepEqual(models.scopeSelection('page'), { provider: 'claude', model: 'sonnet', effort: 'high' });
  assert.deepEqual(models.read().scopes, { page: { provider: 'claude', model: 'sonnet', effort: 'high' } });
  assert.throws(() => models.save({ scopes: { kitchen: { provider: 'claude' } } }), /Unknown scope kitchen/);
  assert.throws(() => models.save({ scopes: { system: { provider: 'openai', model: 'x' } } }), /Set an API key before running the system workers/);
  models.save({ scopes: { page: null } });
  assert.equal(models.scopeSelection('page'), null);
});

test('the endpoint\'s key is read from its store each time, so a key added or removed in the Secrets Wallet counts at once', () => {
  let key = '';
  const models = createModels({ stateDir: dir(), keyStore: { name: 'OpenAI-compatible endpoint', use: 'api:models', variable: 'OPENAI_API_KEY', read: () => key, write: (value) => { key = value; } } });
  assert.deepEqual(models.read().providers.openai, { baseUrl: 'https://api.openai.com/v1', hasKey: false, keyName: 'OpenAI-compatible endpoint', keyUse: 'api:models', keyVariable: 'OPENAI_API_KEY' });
  key = 'sk-added-in-the-wallet';
  assert.equal(models.read().providers.openai.hasKey, true);
  assert.equal(models.endpoint().apiKey, 'sk-added-in-the-wallet');
  key = '';
  assert.equal(models.endpoint().apiKey, '');
});

test('a run whose commands are not allowed outright has no shell of its provider: Claude is not given Bash, so every command goes through a shell widget', async () => {
  const seen = [];
  const claudeStream = (given) => {
    seen.push(given.args);
    let close;
    const closed = new Promise((resolve) => { close = resolve; });
    setImmediate(() => { given.onMessage({ type: 'user', isReplay: true }); given.onMessage({ type: 'result', is_error: false, result: 'done' }); });
    return { send: () => {}, end: () => close({ code: 0, stderr: '', stray: '' }), closed };
  };
  const models = createModels({ stateDir: dir(), claudeStream, claudeRunner: async () => { throw new Error('not the print mode'); } });
  models.save({ routes: { worker: { provider: 'claude', model: 'sonnet' } } });
  const tools = [{ name: 'canvas.read', description: 'Read', inputSchema: { type: 'object' } }];
  const ask = (commands) => models.complete({ role: 'worker', prompt: 'Do it', tools, mcpServer: () => ({ command: 'node', args: [] }), workspace: dir(), commands, live: { attach: () => {}, status: () => {} } });
  await ask(true);
  await ask(false);
  const disallowed = (args) => args[args.indexOf('--disallowedTools') + 1];
  const allowedTools = (args) => args[args.indexOf('--allowedTools') + 1];
  assert.equal(disallowed(seen[0]), 'Agent');
  assert.match(allowedTools(seen[0]), /\bBash\b/);
  assert.equal(disallowed(seen[1]), 'Agent,Bash');
  assert.doesNotMatch(allowedTools(seen[1]), /\bBash\b/);
  await models.close();
});
