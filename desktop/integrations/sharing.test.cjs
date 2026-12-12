const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createConnection } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const { Commands } = require('../access/commands.cjs');
const { LocalAPI } = require('./local-api.cjs');
const { ManagedAgents } = require('../agents/helpers/agents.cjs');
const { createSharing, createExposure } = require('./sharing.cjs');
const { createWallet } = require('../wallet/wallet.cjs');
const { createMcpServers } = require('./mcp-servers.cjs');
const { createSessionView, registerSessionView } = require('../agents/helpers/session-view.cjs');

async function until(read, what = 'condition') {
  for (let i = 0; i < 300; i += 1) {
    const value = await read();
    if (value) return value;
    await delay(10);
  }
  assert.fail('Timed out waiting for ' + what);
}

async function socketClient(socketPath) {
  const socket = createConnection(socketPath);
  await once(socket, 'connect');
  socket.setEncoding('utf8');
  const received = [];
  let buffer = '';
  let id = 0;
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let end; (end = buffer.indexOf('\n')) >= 0;) { received.push(JSON.parse(buffer.slice(0, end))); buffer = buffer.slice(end + 1); }
  });
  const closed = once(socket, 'close');
  return {
    socket, received, closed,
    async call(method, params = {}) {
      const n = ++id;
      socket.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
      return until(() => received.find((m) => m.id === n), method);
    },
  };
}

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-share-'));
  const agents = new ManagedAgents({ stateDir: dir, modelEnabled: true });
  const commands = new Commands({ timeoutMs: 5000 });
  const add = (...a) => commands.add(...a);
  const str = { type: 'string' };
  const pages = [{ number: 1, id: 'p-1', current: true, title: 'Plans' }];
  const sourceIds = ['git', 'mail'];
  add('page.list', {}, [], () => pages);
  add('page.read', { number: { type: 'integer' }, pageId: { type: 'string' } }, [], (a) => ({ number: a.number ?? (a.pageId === 'p-1' ? 1 : 0), blocks: ['Plans for the week'] }));
  add('canvas.read', {}, [], () => ({ pages }));
  add('canvas.write', { markdown: str }, ['markdown'], (a, principal) => ({ written: a.markdown, by: principal.id }));
  add('sources.list', {}, [], () => sourceIds.map((id) => ({ id })));
  add('sources.snapshot', { sourceId: str }, ['sourceId'], (a) => ({ entries: [a.sourceId + '-entry'] }));
  add('changes.search', {}, [], () => [{ subject: { sourceId: 'git' } }, { subject: { sourceId: 'mail' } }, { subject: { kind: 'canvas' } }]);
  add('shell.run', { command: str }, ['command'], () => 'ran');
  registerSessionView({ add, view: createSessionView({ agents }) });
  const publicTools = ['page.list', 'page.read', 'canvas.read', 'canvas.write', 'sources.list', 'sources.snapshot', 'changes.search'];
  const ownerTools = () => publicTools;
  const sharing = createSharing({ file: path.join(dir, 'sharing.json') });
  const exposure = createExposure({ sharing, commands, ownerTools, pages: () => pages, sourcesList: () => sourceIds.map((id) => ({ id })), sessions: agents });
  const api = new LocalAPI({
    dir: path.join(dir, 'ipc'), agents, tools: Object.fromEntries(publicTools.map((name) => [name, commands.handlers.get(name).descriptor])),
    describe: (name) => commands.handlers.get(name)?.descriptor, share: { sharing, exposure, ownerTools },
    invoke: (id, name, args, grant) => grant?.kind === 'client' ? commands.call(name, args, grant) : commands.call(name, args, { id, grants: new Set(ownerTools()) }),
  });
  await api.start();
  t.after(async () => { api.close(); await agents.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const attach = async (token, protocol = 'mcp') => {
    const client = await socketClient(api.socket);
    const answer = await client.call('adam/attach', { token, protocol });
    if (!answer.error && protocol === 'mcp') await client.call('initialize', { protocolVersion: '2025-06-18' });
    return { ...client, answer };
  };
  const tool = async (client, name, args = {}) => (await client.call('tools/call', { name, arguments: args })).result;
  return { dir, api, agents, sharing, exposure, attach, tool, commands };
}

test('a new workspace shares nothing; a client gets only its scope inside the workspace\'s, checked on every call', async (t) => {
  const { dir, sharing, attach, tool } = await setup(t);
  const { client, token } = sharing.addClient({ name: 'Claude Desktop', scope: { canvas: true, sources: ['*'], tools: ['canvas.write', 'shell.run'] } });
  assert.match(token, /^adam_[A-Za-z0-9_-]{43}$/);
  // Only a hash is stored, in a private file.
  const stored = fs.readFileSync(path.join(dir, 'sharing.json'), 'utf8');
  assert.equal(stored.includes(token), false);
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(path.join(dir, 'sharing.json')).mode & 0o777, 0o600);

  // The workspace shares nothing yet, so the client gets nothing.
  const mcp = await attach(token);
  assert.deepEqual((await mcp.call('tools/list')).result.tools, []);
  const refused = await tool(mcp, 'page.read', { number: 1 });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /^Scope denied: client Claude Desktop may not use the tool page\.read/);
  assert.deepEqual((await mcp.call('resources/list')).result.resources, []);

  // The workspace shares the canvas, one source and canvas.write: the client gets that part of its scope.
  sharing.setScope({ canvas: true, sources: ['git'], tools: ['canvas.write'] });
  const names = (await mcp.call('tools/list')).result.tools.map((item) => item.name).sort();
  assert.deepEqual(names, ['canvas.read', 'canvas.write', 'page.list', 'page.read', 'sources.list', 'sources.snapshot']);
  assert.deepEqual(JSON.parse((await tool(mcp, 'page.read', { number: 1 })).content[0].text), { number: 1, blocks: ['Plans for the week'] });
  assert.deepEqual(JSON.parse((await tool(mcp, 'canvas.write', { markdown: 'hi' })).content[0].text), { written: 'hi', by: 'client:' + client.id });
  assert.deepEqual(JSON.parse((await tool(mcp, 'sources.list')).content[0].text), [{ id: 'git' }], 'a source outside the scope is not listed');
  assert.match((await tool(mcp, 'sources.snapshot', { sourceId: 'mail' })).content[0].text, /Scope denied: client Claude Desktop may not read the source mail/);
  assert.match((await tool(mcp, 'shell.run', { command: 'ls' })).content[0].text, /Scope denied: .* may not use the tool shell\.run/, 'not shared by the workspace');
  assert.match((await tool(mcp, 'agent.sessions')).content[0].text, /Scope denied/);
  const resources = (await mcp.call('resources/list')).result.resources.map((item) => item.uri);
  assert.deepEqual(resources, ['adam://canvas/pages/p-1', 'adam://sources/git']);
  assert.deepEqual(JSON.parse((await mcp.call('resources/read', { uri: 'adam://canvas/pages/p-1' })).result.contents[0].text), { number: 1, blocks: ['Plans for the week'] }, 'a page resource is the page of that number');
  assert.equal((await mcp.call('resources/read', { uri: 'adam://sources/mail' })).error.code, -32003);
  assert.equal((await mcp.call('resources/subscribe', { uri: 'adam://sources/git' })).error.code, -32003, 'signals are not shared');
  // Sessions are not shared: AHP is refused with a named error.
  const ahp = await attach(token, 'ahp');
  assert.match(ahp.answer.error.message, /^Scope denied: client Claude Desktop may not see agent sessions/);

  // A narrower client scope applies at once.
  sharing.updateClient({ id: client.id, scope: { canvas: false, sources: ['*'], tools: [] } });
  assert.deepEqual((await mcp.call('tools/list')).result.tools.map((item) => item.name).sort(), ['sources.list', 'sources.snapshot']);
  assert.match((await tool(mcp, 'canvas.write', { markdown: 'x' })).content[0].text, /Scope denied/);
});

test('client lifecycle: a revoked or rotated token stops working at once and its connections are cut', async (t) => {
  const { sharing, attach, api } = await setup(t);
  sharing.setScope({ canvas: true });
  const first = sharing.addClient({ name: 'Other Adam', scope: { canvas: true } });
  const second = sharing.addClient({ name: 'Inspector', scope: { canvas: true } });
  assert.throws(() => sharing.addClient({ name: 'other adam' }), /already exists/);
  const one = await attach(first.token);
  const two = await attach(second.token);
  assert.equal((await one.call('tools/list')).result.tools.length, 3);
  assert.ok(sharing.read().clients.find((item) => item.id === first.client.id).lastUsedAt);

  sharing.revoke(first.client.id);
  await one.closed;
  assert.match((await attach(first.token)).answer.error.message, /Invalid attachment/);
  assert.equal((await two.call('tools/list')).result.tools.length, 3, 'other clients are untouched');

  const rotated = sharing.rotate(second.client.id);
  await two.closed;
  assert.match((await attach(second.token)).answer.error.message, /Invalid attachment/);
  assert.equal((await (await attach(rotated.token)).call('tools/list')).result.tools.length, 3);
  // The owner's own attachment keeps full access.
  const owner = await attach(JSON.parse(fs.readFileSync(api.descriptor, 'utf8')).token);
  assert.equal((await owner.call('tools/list')).result.tools.length, 7);
});

test('the loopback HTTP endpoint: bearer tokens, no web pages, subscriptions, and Adam\'s own MCP client against it', async (t) => {
  const { dir, sharing, api, exposure, agents } = await setup(t);
  sharing.setScope({ canvas: true, sources: ['git'], signals: true, sessions: true });
  const { token } = sharing.addClient({ name: 'Remote Adam', scope: { canvas: true, sources: ['git'], signals: true, sessions: true } });
  const { url, port } = await api.startHttp({ port: 0 });
  const post = (body, headers = {}) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token, ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { authorization: 'Bearer hws_wrong' })).status, 401);
  assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, { origin: 'https://evil.example' })).status, 403);
  const rebound = await new Promise((resolve, reject) => require('node:http').request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST',
    headers: { host: 'attacker.example:' + port, authorization: 'Bearer ' + token } }, resolve).on('error', reject).end('{}'));
  assert.equal(rebound.statusCode, 403, 'a foreign Host (DNS rebinding) is refused');
  const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  const session = init.headers.get('mcp-session-id');
  assert.ok(session);
  assert.deepEqual((await init.json()).result.capabilities, { tools: { listChanged: true }, resources: { subscribe: true, listChanged: true } });
  const withSession = { 'mcp-session-id': session, 'mcp-protocol-version': '2025-06-18' };
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, withSession)).status, 202);
  assert.equal((await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { 'mcp-session-id': 'unknown' })).status, 404);
  // A notification stream: a subscribed resource reports that it changed.
  const stream = await fetch(url, { headers: { accept: 'text/event-stream', authorization: 'Bearer ' + token, ...withSession } });
  assert.equal(stream.headers.get('content-type'), 'text/event-stream');
  const reader = stream.body.getReader();
  assert.deepEqual((await (await post({ jsonrpc: '2.0', id: 3, method: 'resources/subscribe', params: { uri: 'adam://sources/git' } }, withSession)).json()).result, {});
  exposure.updated('adam://sources/git');
  let text = '';
  while (!text.includes('notifications/resources/updated')) text += new TextDecoder().decode((await reader.read()).value);
  assert.match(text, /"uri":"adam:\/\/sources\/git"/);
  reader.cancel();

  // Another Adam connects to this one with its own MCP client, over HTTP, with the token kept in its wallet.
  const wallet = createWallet({ file: path.join(dir, 'remote-wallet.json') });
  const commands = new Commands({ timeoutMs: 5000 });
  const remote = createMcpServers({ file: path.join(dir, 'remote-mcp.json'), wallet, commands });
  t.after(() => remote.close());
  const added = await remote.add({ name: 'Home', transport: 'http', url, token });
  assert.equal(added.status, 'connected', added.error);
  assert.deepEqual(added.tools.map((tool) => tool.operation).sort(), ['mcp.home.agent.diagnose', 'mcp.home.agent.follow', 'mcp.home.agent.logs', 'mcp.home.agent.sessions', 'mcp.home.agent.status',
    'mcp.home.canvas.read', 'mcp.home.changes.search', 'mcp.home.page.list', 'mcp.home.page.read', 'mcp.home.signals.poll', 'mcp.home.sources.list', 'mcp.home.sources.snapshot']
    .filter((name) => !['mcp.home.agent.status', 'mcp.home.agent.logs', 'mcp.home.agent.diagnose', 'mcp.home.signals.poll'].includes(name)), 'only tools the registry has');
  const me = { id: 'local-owner', grants: new Set(commands.handlers.keys()) };
  assert.equal(await commands.call('mcp.home.page.read', { number: 1 }, me), JSON.stringify({ number: 1, blocks: ['Plans for the week'] }));
  // Running sessions within the scope, live.
  const run = await agents.dispatch({ prompt: 'Summarise the week', origin: 'voice-tool-1' });
  const sessions = JSON.parse(await commands.call('mcp.home.agent.sessions', {}, me));
  assert.deepEqual(sessions.groups.map((group) => [group.origin, group.sessions[0].runId]), [['voice-tool-1', run.runId]]);
  assert.equal(JSON.parse(await commands.call('mcp.home.changes.search', {}, me)).length, 2, 'events of a source outside the scope are dropped');
  // Revoking ends the HTTP session too.
  sharing.revoke(sharing.read().clients[0].id);
  await assert.rejects(commands.call('mcp.home.page.list', {}, me), /HTTP 401|ended the session|not running|Disconnected/);
  await api.stopHttp();
});

test('a token made under the old prefix holds until it is revoked', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-share-old-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'sharing.json');
  const { client } = createSharing({ file }).addClient({ name: 'Old client', scope: { canvas: true } });
  const old = 'hws_' + 'a'.repeat(43);
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  stored.clients.find((item) => item.id === client.id).tokenHash = require('node:crypto').createHash('sha256').update(old).digest('hex');
  fs.writeFileSync(file, JSON.stringify(stored));
  const sharing = createSharing({ file });
  assert.equal(sharing.authenticate(old)?.id, client.id);
  assert.equal(sharing.authenticate('other_' + 'a'.repeat(43)), undefined);
});
