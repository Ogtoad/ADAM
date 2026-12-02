// One tool call into the running Adam, for a script: the way a connector hands what it fetched
// to the book (source.put) and reads back where it stopped (source.info).
//
//   <node> adam-call.cjs <tool> ['<json arguments>']      arguments may come on standard input instead
//
// The attachment is the file named by ADAM_API (Adam sets it, with ADAM_CALL and ADAM_NODE, for
// every command started through shell.run). ADAM_NODE is Adam's own executable: run it with
// ELECTRON_RUN_AS_NODE=1. The result is printed as JSON; an error goes to standard error with
// exit code 1.
const { spawn } = require('node:child_process');
const path = require('node:path');

async function main() {
  const [tool, inline] = process.argv.slice(2);
  const descriptor = process.env.ADAM_API;
  if (!tool || !descriptor) throw Error('Usage: adam-call.cjs <tool> [json arguments], with ADAM_API set (Adam sets it for commands it starts)');
  let text = inline;
  if (text === undefined) { text = ''; for await (const chunk of process.stdin) text += chunk; }
  let args;
  try { args = text.trim() ? JSON.parse(text) : {}; } catch { throw Error('The arguments are not JSON'); }
  const bridge = spawn(process.execPath, [path.join(__dirname, 'mcp-client.cjs'), descriptor], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  const waiting = new Map();
  let buffer = '';
  let next = 0;
  bridge.stdout.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message);
      waiting.delete(message.id);
    }
  });
  const gone = new Promise((_, reject) => bridge.once('exit', () => reject(Error('Adam did not answer (is it still running, and this command still its own?)'))));
  gone.catch(() => {});
  const rpc = (method, params) => Promise.race([gone, new Promise((resolve) => {
    const id = ++next;
    waiting.set(id, resolve);
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  })]);
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'adam-call', version: '1' } });
    bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const answer = await rpc('tools/call', { name: tool, arguments: args });
    if (answer.error) throw Error(answer.error.message ?? JSON.stringify(answer.error));
    const out = (answer.result?.content ?? []).map((part) => part.text ?? '').join('\n');
    if (answer.result?.isError) throw Error(out || tool + ' failed');
    process.stdout.write(out + '\n');
  } finally { bridge.kill(); }
}

main().catch((error) => { process.stderr.write(String(error.message ?? error) + '\n'); process.exitCode = 1; });
