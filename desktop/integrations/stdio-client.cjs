// Connect an MCP stdio client to the running app's private local server: a unix socket on Linux,
// a named pipe on Windows (platform.cjs ipcEndpoint); net.connect speaks both for a path.
const fs = require('node:fs');
const net = require('node:net');
const { randomBytes, createHash, createHmac, timingSafeEqual } = require('node:crypto');
// The attachment handshake (local-api.cjs): the token is proved, never sent, and the server
// proves it holds the token too before anything is passed through.
const proofOf = (token, side, a, b) => createHmac('sha256', createHash('sha256').update(String(token)).digest()).update(side + '\n' + a + '\n' + b).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
// An outside client the owner shared with runs it as: mcp-client.cjs --socket=<path>, with its
// token in ADAM_TOKEN (never on the command line, where other users could read it).
function attach(protocol, descriptor = process.argv[2]) {
  const given = descriptor?.startsWith('--socket=') ? { socket: descriptor.slice(9), token: process.env.ADAM_TOKEN } : null;
  if (given && !given.token) {
    console.error('Set ADAM_TOKEN to the token Adam showed when the client was added.');
    process.exitCode = 1;
    return;
  }
  if (!given && !descriptor) {
    console.error('Give the attachment descriptor (the client.json in the open book\'s runtime folder) or --socket=<path>.');
    process.exitCode = 1;
    return;
  }
  const { socket, token } = given ?? JSON.parse(fs.readFileSync(descriptor, 'utf8'));
  const nonce = randomBytes(24).toString('base64url');
  let serverNonce = null;
  const client = net.connect(socket);
  const send = (id, method, params) => client.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  const refuse = (message) => {
    console.error(message);
    client.destroy();
    process.exitCode = 1;
  };
  client.once('connect', () => send('hello', 'adam/hello', { nonce }));
  let prefix = '';
  function handshake(chunk) {
    prefix += chunk.toString();
    let end;
    while ((end = prefix.indexOf('\n')) >= 0) {
      const answer = JSON.parse(prefix.slice(0, end));
      prefix = prefix.slice(end + 1);
      if (answer.error) return refuse('Adam refused the attachment: ' + answer.error.message);
      if (answer.id === 'hello') {
        serverNonce = answer.result?.nonce;
        if (typeof serverNonce !== 'string' || !serverNonce) return refuse('Adam answered the attachment handshake without a nonce');
        send('attach', 'adam/attach', { protocol, proof: proofOf(token, 'client', serverNonce, nonce) });
        continue;
      }
      if (answer.id !== 'attach') continue;
      // Only the server that holds the token can answer with this proof.
      if (!same(answer.result?.proof, proofOf(token, 'server', nonce, serverNonce)))
        return refuse('The endpoint ' + socket + ' did not prove it is Adam; nothing was sent to it. Check that Adam is running with this book open.');
      client.off('data', handshake);
      if (prefix.length) process.stdout.write(prefix);
      client.pipe(process.stdout);
      process.stdin.pipe(client);
      return;
    }
  }
  client.on('data', handshake);
  client.on('error', (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
module.exports = { attach, proofOf };
