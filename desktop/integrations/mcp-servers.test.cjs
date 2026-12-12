const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { Commands } = require('../access/commands.cjs');
const { createWallet } = require('../wallet/wallet.cjs');
const { createMcpServers, registerMcpServers, operationName } = require('./mcp-servers.cjs');

// A small MCP server over stdio: two tools, one that fails, a tool list that can change, and a
// way to make it exit. It reports its GREETING environment variable, to show secrets arrive.
const FAKE = `
const rl = require('node:readline').createInterface({ input: process.stdin });
let tools = [
  { name: 'echo', description: 'Echo the text back', inputSchema: { type: 'object', properties: { text: { type: ['string', 'null'] } }, required: ['text'] } },
  { name: 'Fail Hard', description: 'Always fails', inputSchema: { type: 'object' } },
];
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
rl.on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'fake', version: '1.0' } } });
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools } });
  else if (m.method === 'tools/call') {
    const a = m.params.arguments;
    if (m.params.name === 'echo' && a.text === 'grow') {
      tools = [...tools, { name: 'added', description: 'Added later', inputSchema: { type: 'object' } }];
      send({ method: 'notifications/tools/list_changed' });
      send({ id: m.id, result: { content: [{ type: 'text', text: 'grown' }] } });
    } else if (m.params.name === 'echo' && a.text === 'exit') process.exit(3);
    else if (m.params.name === 'echo') send({ id: m.id, result: { content: [{ type: 'text', text: a.text + ' ' + process.env.GREETING }] } });
    else send({ id: m.id, result: { isError: true, content: [{ type: 'text', text: 'it broke' }] } });
  } else if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'nope' } });
});
`;

async function until(read, what = 'condition') {
  for (let i = 0; i < 300; i += 1) {
    const value = await read();
    if (value) return value;
    await delay(10);
  }
  assert.fail('Timed out waiting for ' + what);
}

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-mcp-'));
  const script = path.join(dir, 'fake-server.cjs');
  fs.writeFileSync(script, FAKE);
  const wallet = createWallet({ file: path.join(dir, 'wallet.json') });
  const managers = [];
  const make = () => {
    const commands = new Commands({ timeoutMs: 5000 });
    const mcp = createMcpServers({ file: path.join(dir, 'mcp-servers.json'), wallet, commands, retries: [50] });
    registerMcpServers({ add: (...a) => commands.add(...a), mcp, call: (name, args, principal) => commands.call(name, args, principal) });
    managers.push(mcp);
    return { commands, mcp };
  };
  t.after(() => { for (const mcp of managers) mcp.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  return { dir, script, wallet, make };
}

const owner = (commands) => ({ id: 'local-owner', grants: new Set(commands.handlers.keys()) });

test('an external stdio MCP server: tools registered under namespaced names, called through the registry with permissions per agent kind', async (t) => {
  const { dir, script, wallet, make } = setup(t);
  const { commands, mcp } = make();
  const added = await mcp.add({ name: 'Fake Tools', transport: 'stdio', command: process.execPath, args: [script], env: { GREETING: 'from-the-wallet' }, allow: { worker: false } });
  assert.equal(added.status, 'connected', added.error);
  assert.deepEqual(added.serverInfo, { name: 'fake', version: '1.0' });
  assert.deepEqual(added.tools.map((tool) => tool.operation), ['mcp.faketools.echo', 'mcp.faketools.fail.hard']);
  // The server's own description and schema, kept as given (a type list validate() does not know).
  const echo = commands.handlers.get('mcp.faketools.echo').descriptor;
  assert.match(echo.description, /Echo the text back/);
  assert.deepEqual(echo.inputSchema.properties.text.type, ['string', 'null']);

  // Secrets are in the wallet, not in the configuration file.
  const stored = fs.readFileSync(path.join(dir, 'mcp-servers.json'), 'utf8');
  assert.equal(stored.includes('from-the-wallet'), false);
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(path.join(dir, 'mcp-servers.json')).mode & 0o777, 0o600);
  assert.deepEqual(wallet.list().map((item) => [item.name, item.allow]), [['MCP Fake Tools', ['program:mcp-faketools']]]);

  // The owner calls it directly; the voice through mcp.call; a helper is refused by name.
  assert.equal(await commands.call('mcp.faketools.echo', { text: 'hi' }, owner(commands)), 'hi from-the-wallet');
  const voice = { id: 'voice', kind: 'voice', grants: owner(commands).grants };
  const listed = await commands.call('mcp.tools', {}, voice);
  assert.deepEqual(listed.tools.map((tool) => tool.tool), ['mcp.faketools.echo', 'mcp.faketools.fail.hard']);
  assert.equal(await commands.call('mcp.call', { tool: 'mcp.faketools.echo', arguments: { text: 'voice' } }, voice), 'voice from-the-wallet');
  const worker = { id: 'run-1', kind: 'worker', grants: new Set(['mcp.call', 'mcp.tools', 'mcp.faketools.echo']) };
  await assert.rejects(commands.call('mcp.call', { tool: 'mcp.faketools.echo', arguments: { text: 'x' } }, worker), /No permission for mcp\.faketools\.echo: the MCP server Fake Tools is not allowed for dispatched helpers/);
  assert.deepEqual((await commands.call('mcp.tools', {}, worker)).tools, []);
  assert.deepEqual(mcp.permittedFor('worker'), []);
  mcp.update({ id: 'faketools', allow: { worker: true } });
  assert.equal(await commands.call('mcp.call', { tool: 'mcp.faketools.echo', arguments: { text: 'now' } }, worker), 'now from-the-wallet');
  await assert.rejects(commands.call('mcp.call', { tool: 'mcp.other.tool' }, voice), /Unknown MCP tool mcp\.other\.tool/);

  // A tool's own error is a named error.
  await assert.rejects(commands.call('mcp.faketools.fail.hard', {}, owner(commands)), /mcp\.faketools\.fail\.hard failed on Fake Tools: it broke/);

  // A changed tool list is registered again.
  assert.equal(await commands.call('mcp.faketools.echo', { text: 'grow' }, owner(commands)), 'grown');
  await until(() => commands.handlers.has('mcp.faketools.added'), 'the added tool');

  // A server that exits is reported, unregistered and retried.
  await assert.rejects(commands.call('mcp.faketools.echo', { text: 'exit' }, owner(commands)), /exited with code 3/);
  assert.equal(commands.handlers.has('mcp.faketools.echo'), false);
  await until(() => mcp.list()[0].status === 'connected', 'the reconnection');
  assert.equal(commands.handlers.has('mcp.faketools.echo'), true);

  // Disconnected: off, and its tools are gone; remove takes its secrets with it.
  mcp.disconnect('faketools');
  assert.equal(mcp.list()[0].status, 'disconnected');
  await assert.rejects(commands.call('mcp.faketools.echo', { text: 'x' }, owner(commands)), /Unknown operation/);
  mcp.remove('faketools');
  assert.deepEqual(mcp.list(), []);
  assert.deepEqual(wallet.list(), []);
});

test('live MCP servers are restored at startup; one the user disconnected stays off; a failing one says why', async (t) => {
  const { script, make } = setup(t);
  const first = make();
  await first.mcp.add({ name: 'One', transport: 'stdio', command: process.execPath, args: [script] });
  await first.mcp.add({ name: 'Two', transport: 'stdio', command: process.execPath, args: [script] });
  const broken = await first.mcp.add({ name: 'Broken', transport: 'stdio', command: path.join(os.tmpdir(), 'no-such-mcp-server') });
  assert.equal(broken.status, 'error');
  assert.match(broken.error, /Could not start .*no-such-mcp-server/);
  first.mcp.disconnect('two');
  first.mcp.close();

  // The next start of Adam.
  const second = make();
  assert.deepEqual(second.mcp.list().map((server) => server.status), ['disconnected', 'disconnected', 'disconnected']);
  await second.mcp.restore();
  assert.deepEqual(second.mcp.list().map((server) => [server.id, server.status]), [['one', 'connected'], ['two', 'disconnected'], ['broken', 'error']]);
  assert.equal(await second.commands.call('mcp.one.echo', { text: 'back' }, owner(second.commands)), 'back undefined');
  assert.equal(second.commands.handlers.has('mcp.two.echo'), false);
  await second.mcp.connect('two');
  assert.equal(second.mcp.list()[1].status, 'connected');
  assert.equal(operationName('one', 'Read File!'), 'mcp.one.read.file');
});

test('server settings are checked before anything is stored', async (t) => {
  const { make } = setup(t);
  const { mcp } = make();
  await assert.rejects(mcp.add({ name: 'x', transport: 'ftp' }), /transport must be stdio or http/);
  await assert.rejects(mcp.add({ name: 'x', transport: 'http', url: 'http://example.com/mcp' }), /Use https:\/\//);
  await assert.rejects(mcp.add({ name: 'x', transport: 'http', url: 'https://u:p@example.com/mcp' }), /not in the URL/);
  await assert.rejects(mcp.add({ name: 'x', transport: 'stdio', command: 'a', env: { 'BAD KEY': 'v' } }), /Invalid env/);
  await assert.rejects(mcp.add({ name: '', transport: 'stdio', command: 'a' }), /Give the server a name/);
  assert.deepEqual(mcp.list(), []);
});

test('a server takes its secrets from entries of the Secrets Wallet by name: they are allowed to it while it is there, and read when it connects', async (t) => {
  const { script, wallet, make } = setup(t);
  const { commands, mcp } = make();
  await assert.rejects(mcp.add({ name: 'Missing', transport: 'stdio', command: process.execPath, args: [script], fromWallet: { env: { GREETING: 'Nowhere' } } }), /No entry named Nowhere in the Secrets Wallet/);
  wallet.save({ name: 'Greeting key', kind: 'api-key', secret: 'from-an-entry', allow: ['shell'] });
  const added = await mcp.add({ name: 'Named', transport: 'stdio', command: process.execPath, args: [script], fromWallet: { env: { GREETING: 'Greeting key' } } });
  assert.equal(added.status, 'connected', added.error);
  assert.deepEqual(added.fromWallet, { env: { GREETING: 'Greeting key' } });
  assert.equal(await commands.call('mcp.named.echo', { text: 'hi' }, owner(commands)), 'hi from-an-entry');
  // The entry is not copied: it stays one, now allowed to the server too.
  assert.deepEqual(wallet.list().map((item) => [item.name, item.allow]), [['Greeting key', ['shell', 'program:mcp-named']]]);
  mcp.remove('named');
  assert.deepEqual(wallet.list().map((item) => [item.name, item.allow]), [['Greeting key', ['shell']]]);
});
