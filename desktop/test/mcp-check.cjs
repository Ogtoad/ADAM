// Real-app checks for MCP in both directions and live session visibility: an external stdio MCP
// server connected through the host and used by the owner, the voice and a helper; the Settings
// panes; the sharing scope enforced on an outside client over the stdio bridge and over HTTP;
// and the session tree and following of a session.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');

const FAKE = `
const rl = require('node:readline').createInterface({ input: process.stdin });
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');
rl.on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') send({ id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'check', version: '1' } } });
  else if (m.method === 'tools/list') send({ id: m.id, result: { tools: [{ name: 'echo', description: 'Echo text', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } });
  else if (m.method === 'tools/call') send({ id: m.id, result: { content: [{ type: 'text', text: m.params.arguments.text + ' ' + process.env.GREETING }] } });
  else if (m.id !== undefined) send({ id: m.id, error: { code: -32601, message: 'nope' } });
});
`;

async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  throw Error('Timed out: ' + String(check).slice(0, 180));
}

function bridge(connection, token) {
  const child = spawn(connection.stdio.command, connection.stdio.args, { env: { ...process.env, ...connection.stdio.env, ADAM_TOKEN: token }, stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = new Map();
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  createInterface({ input: child.stdout }).on('line', (line) => { const m = JSON.parse(line); waiting.get(m.id)?.(m); });
  let id = 0;
  const request = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    const timer = setTimeout(() => reject(Error(method + ' timed out: ' + stderr)), 10000);
    waiting.set(n, (m) => { clearTimeout(timer); resolve(m); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
  });
  return { request, child, exited: new Promise((resolve) => child.once('exit', resolve)) };
}

async function verifyMcp({ js, workspace, call, stateDir }) {
  // A new workspace shares nothing with anyone but its owner.
  const initial = await call('sharing.read', {});
  assert.deepEqual([initial.scope.canvas, initial.scope.sessions, initial.scope.sources, initial.scope.tools, initial.clients], [false, false, [], [], []]);

  // An external MCP server over stdio, its environment kept in the wallet.
  const script = path.join(stateDir, 'check-mcp-server.cjs');
  fs.writeFileSync(script, FAKE);
  const added = await call('mcp.add', { name: 'Check Tools', transport: 'stdio', command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1', GREETING: 'from-wallet' } });
  assert.equal(added.status, 'connected', added.error);
  assert.deepEqual(added.tools.map((tool) => tool.operation), ['mcp.checktools.echo']);
  // Kept in the book, as its "mcp-servers" document; the environment's value is in the wallet.
  const config = workspace.book.documents.read('mcp-servers');
  assert(config?.servers?.some((server) => server.name === 'Check Tools'), 'the server configuration is stored in the book');
  assert.equal(JSON.stringify(config).includes('from-wallet'), false);
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(workspace.books.entry.file).mode & 0o777, 0o600, 'the book file is private');
  assert.equal(await call('mcp.checktools.echo', { text: 'owner' }), 'owner from-wallet');
  assert.equal(await workspace.callAsVoice('mcp.call', { tool: 'mcp.checktools.echo', arguments: { text: 'voice' } }), 'voice from-wallet');
  const run = { runId: 'check-run', parentRunId: null };
  assert.equal(await workspace.agents.workerTools.invoke(run, 'mcp.call', { tool: 'mcp.checktools.echo', arguments: { text: 'helper' } }), 'helper from-wallet');
  for (const agent of ['voice', 'worker']) {
    const report = await call('access.report', { agent });
    assert.deepEqual(report.mcpTools, [{ tool: 'mcp.checktools.echo', server: 'Check Tools', permitted: true, via: agent === 'voice' ? 'mcp.call' : 'mcp.checktools.echo' }]);
  }
  await call('mcp.update', { id: 'checktools', allow: { worker: false } });
  await assert.rejects(workspace.agents.workerTools.invoke(run, 'mcp.call', { tool: 'mcp.checktools.echo', arguments: { text: 'x' } }), /No permission for mcp\.checktools\.echo/);
  assert.equal((await call('access.report', { agent: 'worker' })).mcpTools[0].permitted, false);
  console.log('PASS external stdio MCP server: tools registered, called by owner, voice and helper, permission per agent kind, shown in Access');

  // Settings shows the server, its state and its tools, and the Sharing pane.
  await js('document.getElementById("settings").click()');
  await wait(() => js('!!document.querySelector(".settings-tabs [data-tab=extensions]")'));
  await js('document.querySelector(".settings-tabs [data-tab=extensions]").click()');
  await wait(() => js('(document.querySelector(".settings-content")?.innerText ?? "").includes("Check Tools")'));
  const pane = await js('document.querySelector(".settings-content").innerText');
  assert.match(pane, /Connected/);
  assert.match(pane, /1 tools/);
  // The extensions a book may leave out are there too, each with a switch: off, its tools and its
  // guide topic go; on, they are back.
  assert.match(pane, /Diagrams \(DOT\)/);
  const flip = () => js('document.querySelector(".settings-content [data-extension=diagram] input[type=checkbox]").click()');
  const diagram = async () => (await call('extension.list', {})).extensions.find((item) => item.name === 'diagram');
  const topics = async () => (await call('guide.list', {})).topics.map((item) => item.topic);
  assert.deepEqual([(await diagram()).mounted, (await diagram()).tools, (await diagram()).guide], [true, ['diagram.write'], ['diagrams']]);
  await flip();
  await wait(async () => !(await diagram()).mounted && await js('document.querySelector(".settings-content [data-extension=diagram] .entry-state")?.textContent === "Off"'));
  await assert.rejects(call('diagram.write', { dot: 'digraph { a -> b }' }), /Unknown operation diagram\.write/);
  assert.ok(!(await topics()).includes('diagrams'));
  await flip();
  await wait(async () => (await diagram()).mounted && await js('document.querySelector(".settings-content [data-extension=diagram] .entry-state")?.textContent === "On"'));
  assert.ok((await topics()).includes('diagrams'));
  console.log('PASS Settings, Extensions: the diagram extension is switched off and on, and its tool and guide topic go and come back');
  await js('document.querySelector(".settings-tabs [data-tab=sharing]").click()');
  await wait(() => js('(document.querySelector(".settings-content")?.textContent ?? "").includes("What the workspace shares")'))
    .catch(async (error) => { throw Error(error.message + ' — the pane shows: ' + await js('document.querySelector(".settings-content")?.innerText.slice(-400)')); });
  await js('document.getElementById("dialog").close()');
  console.log('PASS Settings MCP and Sharing panes render the live state');

  // Sharing: an outside client over the stdio bridge, held to its scope.
  await call('sharing.setScope', { scope: { canvas: true, sessions: true, sources: ['*'], signals: true, tools: ['mcp.checktools.echo'] } });
  const made = await call('sharing.addClient', { name: 'Check Client', scope: { canvas: true, sessions: true, sources: [], tools: ['mcp.checktools.echo'] } });
  const outside = bridge(made.connection, made.token);
  // (A chapter has no kept page until something is put on one (the new page showing is not one): a
  // line is written, so it has a page to list.)
  if (!(await call('page.list', {})).some((page) => !page.new)) await call('canvas.write', { markdown: 'A page for the outside client to read.' });
  assert.equal((await outside.request('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'Adam');
  const names = (await outside.request('tools/list')).result.tools.map((tool) => tool.name);
  assert(names.includes('page.list') && names.includes('agent.sessions') && names.includes('mcp.checktools.echo'), names.join(','));
  assert(!names.includes('canvas.write') && !names.includes('sources.snapshot'), 'nothing outside the scope is listed');
  const pages = await outside.request('tools/call', { name: 'page.list', arguments: {} });
  assert(JSON.parse(pages.result.content[0].text).length >= 1, pages.result.content[0].text);
  assert.equal(JSON.parse((await outside.request('tools/call', { name: 'mcp.checktools.echo', arguments: { text: 'shared' } })).result.content[0].text), 'shared from-wallet');
  const denied = await outside.request('tools/call', { name: 'canvas.write', arguments: { markdown: 'x' } });
  assert.match(denied.result.content[0].text, /^Scope denied: client Check Client may not use the tool canvas\.write/);
  const resources = (await outside.request('resources/list')).result.resources.map((item) => item.uri);
  assert(resources.includes('adam://sessions') && resources.some((uri) => uri.startsWith('adam://canvas/pages/')));
  assert(!resources.some((uri) => uri.startsWith('adam://sources/')));

  // Running sessions: dispatched work is visible to the orchestrator and to the client, live.
  const dispatched = await workspace.agents.dispatch({ prompt: 'Check session visibility', origin: 'check-origin' });
  // Cancelled at once, so no model does real work; followers see the cancellation.
  await workspace.agents.cancel({ runId: dispatched.runId, turnId: dispatched.turnId }, true).catch(() => {});
  await wait(() => ['error', 'complete', 'cancelled'].includes(workspace.agents.get(dispatched.runId).state), 30000);
  const tree = await workspace.callAsVoice('agent.sessions', { origin: 'check-origin' });
  assert.equal(tree.groups[0].sessions[0].runId, dispatched.runId);
  const followed = await workspace.callAsVoice('agent.follow', { runId: dispatched.runId });
  assert.equal(followed.done, true);
  assert.equal(followed.events[0].type, 'started');
  const seen = await outside.request('resources/read', { uri: 'adam://sessions/' + dispatched.runId });
  assert.equal(JSON.parse(seen.result.contents[0].text).runId, dispatched.runId);
  const processes = await call('sources.snapshot', { sourceId: workspace.adapters.ids.processes });
  assert(processes.entries.some((entry) => entry.id === dispatched.runId && typeof entry.activity === 'string'), 'the Processes list shows what each session is doing');
  console.log('PASS sharing scope enforced over the stdio bridge; sessions followed by the voice tools, the client and the Processes list');

  // The loopback endpoint speaks the same, with the token as a bearer token.
  const endpoint = await call('sharing.setHttp', { enabled: true, port: 0 });
  assert.match(endpoint.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  const response = await fetch(endpoint.url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + made.token },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) });
  assert.equal(response.status, 200);
  assert(response.headers.get('mcp-session-id'));
  // Revoking cuts the client off on both transports.
  await call('sharing.revoke', { id: made.client.id });
  await outside.exited;
  const after = await fetch(endpoint.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + made.token }, body: '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' });
  assert.equal(after.status, 401);
  await call('sharing.setHttp', { enabled: false });
  await call('sharing.setScope', { scope: {} });
  await call('mcp.remove', { id: 'checktools' });
  assert.equal((await call('wallet.list', {})).credentials.some((item) => item.name === 'MCP Check Tools'), false);
  console.log('PASS loopback HTTP endpoint with bearer token; revocation cuts both transports; server and its secrets removed');
}

module.exports = { verifyMcp };
