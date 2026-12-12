const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { EventEmitter } = require('node:events');
const { LocalAPI } = require('./local-api.cjs');

// An MCP client as a model provider would run it: the stdio bridge, given a descriptor file.
function client(t, descriptor) {
  const child = spawn(process.execPath, [path.join(__dirname, 'mcp-client.cjs'), descriptor], { stdio: ['pipe', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  const waiting = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => { const m = JSON.parse(line); waiting.get(m.id)?.(m); });
  let id = 0;
  const request = (method, params = {}) => new Promise((resolve) => { waiting.set(++id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return { request, exited: new Promise((resolve) => child.once('exit', resolve)) };
}

test('a worker run gets its own MCP attachment with exactly its tools, routed as that run, until revoked', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-api-'));
  const descriptors = { 'canvas.write': { name: 'canvas.write', description: 'Write to the canvas', inputSchema: { type: 'object', properties: { markdown: { type: 'string' } } } },
    'canvas.overview': { name: 'canvas.overview', description: 'What is on the canvas', inputSchema: { type: 'object', properties: {} } },
    'shell.run': { name: 'shell.run', description: 'Run a command', inputSchema: { type: 'object', properties: {} } } };
  const invoked = [];
  const api = new LocalAPI({ dir, agents: new EventEmitter(), tools: { 'canvas.overview': descriptors['canvas.overview'] }, describe: (name) => descriptors[name],
    invoke: async (id, name, args, grant) => {
      invoked.push([id, name, args, grant?.runId]);
      if (name === 'canvas.write') throw Error('Unknown page p9');
      return name === 'canvas.overview' && args.big ? 'x'.repeat(500000) : { pages: 2 };
    } });
  await api.start();
  t.after(() => { api.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

  const attachment = api.grantRun({ runId: 'run-1', tools: ['canvas.write', 'canvas.overview'], descriptors: [{ ...descriptors['canvas.write'], description: 'Run-specific choices' }], maxCalls: 3 });
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(attachment.descriptor).mode & 0o777, 0o600);
  const mcp = client(t, attachment.descriptor);
  assert.equal((await mcp.request('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'Adam');
  const { tools } = (await mcp.request('tools/list')).result;
  assert.deepEqual(tools.map((tool) => tool.name), ['canvas_write', 'canvas_overview'], 'names a provider accepts; nothing outside the run\'s grants');
  assert.equal(tools[0].description, 'Run-specific choices');
  assert.deepEqual(tools[0].inputSchema, descriptors['canvas.write'].inputSchema);

  const ok = (await mcp.request('tools/call', { name: 'canvas_overview', arguments: {} })).result;
  assert.deepEqual(ok, { content: [{ type: 'text', text: '{"pages":2}' }] });
  assert.deepEqual(invoked[0], ['run-1', 'canvas.overview', {}, 'run-1'], 'invoked under the real name, as the run');
  const failed = (await mcp.request('tools/call', { name: 'canvas_write', arguments: { markdown: 'x', page: 'p9' } })).result;
  assert.deepEqual([failed.isError, failed.content[0].text], [true, '{"outcome":"failed","tool":"canvas.write","because":"Unknown page p9"}']);
  const outside = (await mcp.request('tools/call', { name: 'shell_run', arguments: {} })).result;
  assert.match(outside.content[0].text, /Unknown tool shell_run\. Tools: canvas_write, canvas_overview/);
  const long = (await mcp.request('tools/call', { name: 'canvas_overview', arguments: { big: true } })).result.content[0].text;
  assert.match(long.slice(400000), /cut: the result is 500002 characters/);
  assert.match((await mcp.request('tools/call', { name: 'canvas_overview', arguments: {} })).result.content[0].text, /Too many tool calls/);
  assert.equal(invoked.length, 3);
  assert.equal((await mcp.request('resources/list')).error.code, -32601);

  // The end of the completion ends the attachment: the client is cut off and the token is void.
  attachment.revoke();
  await mcp.exited;
  assert.equal(fs.existsSync(attachment.descriptor), false);
  const stale = path.join(dir, 'stale.json');
  fs.writeFileSync(stale, JSON.stringify({ socket: api.socket, token: attachment.token }));
  assert.equal(await client(t, stale).exited, 1, 'a revoked token attaches nothing');

  // The owner's attachment is unchanged: the public tools, under their own names.
  const owner = client(t, api.descriptor);
  await owner.request('initialize', {});
  assert.deepEqual((await owner.request('tools/list')).result.tools.map((tool) => tool.name), ['canvas.overview']);
});

// The handshake proves the token without sending it (a named pipe on Windows can be created under
// the expected name by another local user; platform.cjs): a stand-in endpoint never sees the token
// and the bridge stops at it; the real server refuses a proof made with another token.
test('the attachment handshake never sends the token, and the bridge stops at an endpoint that cannot prove itself', async (t) => {
  const net = require('node:net');
  const { proofOf } = require('./stdio-client.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h-api-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const token = 'secret-token-' + 'x'.repeat(20);
  const seen = [];
  const standIn = net.createServer((socket) => {
    createInterface({ input: socket }).on('line', (line) => {
      const m = JSON.parse(line);
      seen.push(line);
      if (m.method === 'adam/hello') socket.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { nonce: 'n'.repeat(24) } }) + '\n');
      else socket.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { proof: 'made-up' } }) + '\n');
    });
  });
  // A named pipe on Windows, where a socket file cannot be listened on.
  const socket = require('../runtime/platform.cjs').current.windows ? '\\\\.\\pipe\\adam-test-' + require('node:crypto').randomUUID() : path.join(dir, 'fake.sock');
  await new Promise((resolve) => standIn.listen(socket, resolve));
  t.after(() => standIn.close());
  const descriptor = path.join(dir, 'client.json');
  fs.writeFileSync(descriptor, JSON.stringify({ socket, token }));
  const bridge = client(t, descriptor);
  assert.equal(await bridge.exited, 1, 'the bridge refuses the stand-in');
  assert(seen.length === 2 && seen.every((line) => !line.includes(token)), 'the token never left the bridge');

  // The real server: a proof for another token is refused; the right one attaches and is answered.
  const api = new LocalAPI({ dir: path.join(dir, 'ipc'), agents: new EventEmitter(), tools: {}, invoke: async () => ({}) });
  await api.start();
  t.after(() => api.close());
  const good = api.grant({ tools: [] });
  const attempt = (secret) => new Promise((resolve) => {
    const c = net.connect(api.socket);
    const lines = createInterface({ input: c });
    const nonce = 'c'.repeat(24);
    let server;
    c.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'adam/hello', params: { nonce } }) + '\n');
    lines.on('line', (line) => {
      const m = JSON.parse(line);
      if (m.id === 1) server = m.result.nonce;
      if (m.id === 1) return c.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'adam/attach', params: { protocol: 'mcp', proof: proofOf(secret, 'client', m.result.nonce, nonce) } }) + '\n');
      c.destroy();
      resolve(m.error ? { error: m.error.message } : { serverProof: m.result.proof, expected: proofOf(secret, 'server', nonce, server) });
    });
  });
  assert.deepEqual(await attempt('not-the-token'), { error: 'Invalid attachment' });
  const ok = await attempt(good);
  assert.equal(ok.serverProof, ok.expected, 'the server proves it holds the token');
});
