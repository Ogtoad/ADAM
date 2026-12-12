// Real-app check for MCP in Settings: an external stdio MCP server connected through the host is
// shown in the Extensions pane with its state and tools, and the Sharing pane opens. (The server
// used by owner, voice and helper, the sharing scope on an outside client, sessions followed:
// integrations/mcp-workspace.test.cjs.)
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { wait } = require('./page.cjs');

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

async function verifyMcp({ js, workspace, call, stateDir }) {
  const script = path.join(stateDir, 'check-mcp-server.cjs');
  fs.writeFileSync(script, FAKE);
  const added = await call('mcp.add', { name: 'Check Tools', transport: 'stdio', command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1', GREETING: 'from-wallet' } });
  assert.equal(added.status, 'connected', added.error);
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(workspace.books.entry.file).mode & 0o777, 0o600, 'the book file is private');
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
  await call('mcp.remove', { id: 'checktools' });
}

module.exports = { verifyMcp };
