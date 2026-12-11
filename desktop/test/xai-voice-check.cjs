// Real-app check of a call on xAI's realtime voice API (voice/xai-backend.cjs, xai-call.mjs),
// against a WebSocket server made up here that speaks as xAI's reference says: the session is
// chosen in the voice settings, the socket is opened with the key as a bearer header on the
// agent's address, the session is written, what the (made-up) microphone hears arrives as PCM,
// what the service says is played by the card, the user speaking stops it, and a function call
// runs a workspace tool whose result goes back. It leaves the voice settings as they were.
// The key and the address are this check's own: XAI_API_KEY and ADAM_XAI_URL are set for its
// duration, and the address is taken only because it is on this machine.
const assert = require('node:assert/strict');
const http = require('node:http');
const { createHash } = require('node:crypto');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await pause(80);
  }
}
// As much of a WebSocket server as the check needs: text frames in (masked, any length), text frames out.
function socketServer(onConnection) {
  const server = http.createServer();
  server.on('upgrade', (request, socket) => {
    const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    const peer = { request, received: [], closed: false,
      send(event) {
        const body = Buffer.from(JSON.stringify(event));
        const head = body.length < 126 ? Buffer.from([0x81, body.length]) : body.length < 65536 ? Buffer.from([0x81, 126, body.length >> 8, body.length & 255])
          : Buffer.concat([Buffer.from([0x81, 127]), (() => { const size = Buffer.alloc(8); size.writeBigUInt64BE(BigInt(body.length)); return size; })()]);
        socket.write(Buffer.concat([head, body]));
      } };
    let buffered = Buffer.alloc(0), parts = [];
    socket.on('data', (chunk) => {
      buffered = Buffer.concat([buffered, chunk]);
      for (;;) {
        if (buffered.length < 2) return;
        const opcode = buffered[0] & 15, final = buffered[0] & 128, masked = buffered[1] & 128;
        let length = buffered[1] & 127, at = 2;
        if (length === 126) { if (buffered.length < 4) return; length = buffered.readUInt16BE(2); at = 4; }
        else if (length === 127) { if (buffered.length < 10) return; length = Number(buffered.readBigUInt64BE(2)); at = 10; }
        const mask = masked ? buffered.subarray(at, at + 4) : null;
        if (masked) at += 4;
        if (buffered.length < at + length) return;
        const body = Buffer.from(buffered.subarray(at, at + length));
        if (mask) for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
        buffered = buffered.subarray(at + length);
        if (opcode === 8) { peer.closed = true; socket.end(Buffer.from([0x88, 0])); return; }
        if (opcode === 9) { socket.write(Buffer.concat([Buffer.from([0x8a, body.length]), body])); continue; }
        if (opcode !== 0 && opcode !== 1) continue;
        parts.push(body);
        if (!final) continue;
        try { peer.received.push(JSON.parse(Buffer.concat(parts).toString())); } catch {}
        parts = [];
      }
    });
    socket.on('close', () => { peer.closed = true; });
    socket.on('error', () => { peer.closed = true; });
    onConnection(peer);
  });
  return server;
}
// A tone as base64 16-bit PCM at 24 kHz.
function tone(seconds, hz = 440) {
  const pcm = new Int16Array(Math.round(seconds * 24000));
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(Math.sin(2 * Math.PI * hz * i / 24000) * 9000);
  return Buffer.from(pcm.buffer).toString('base64');
}

async function verifyXaiVoice({ window, js }) {
  const contents = window.webContents;
  const peers = [];
  const server = socketServer((peer) => peers.push(peer));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const probe = `document.querySelector('.voice-control').voiceProbe`;
  const priorVoice = await js('window.voice.settings().then(value => value.saved)');
  const priorEnv = { key: process.env.XAI_API_KEY, url: process.env.ADAM_XAI_URL };
  process.env.XAI_API_KEY = 'made-up-key';
  process.env.ADAM_XAI_URL = 'ws://127.0.0.1:' + server.address().port + '/v1/realtime';
  try {
    await js(`window.voice.saveSettings({ session: 'xai', showTranscripts: true, xaiVoice: 'eve' })`);
    const read = await js('window.voice.settings()');
    assert.equal(read.session, 'xai');
    assert.ok(read.sessions.some((item) => item.id === 'xai'), 'xAI is one of the sessions Settings offers');
    assert.equal(read.xai.keyFrom, 'environment');
    assert.equal(JSON.stringify(read).includes('made-up-key'), false, 'the key is not among the settings the page reads');
    assert.equal(await js('window.voice.account()'), true, 'a key is what signed in means here');
    await js(`${probe}.start()`);
    const peer = await wait(() => peers[0]);
    assert.equal(peer.request.headers.authorization, 'Bearer made-up-key');
    assert.match(peer.request.url, /^\/v1\/realtime\?agent_id=agent_[A-Za-z0-9]+$/);
    peer.send({ type: 'conversation.created', conversation: { id: 'made-up' } });
    peer.send({ type: 'session.created' });
    await wait(() => peer.received.filter((event) => event.type === 'session.update').length === 2);
    const [audio, agent] = peer.received.filter((event) => event.type === 'session.update').map((event) => event.session);
    assert.deepEqual(audio.audio, { input: { format: { type: 'audio/pcm', rate: 24000 } }, output: { format: { type: 'audio/pcm', rate: 24000 } } });
    assert.deepEqual(audio.turn_detection, { type: 'server_vad' });
    assert.equal(audio.voice, 'eve');
    assert.ok(agent.tools.length > 10 && agent.tools.every((tool) => tool.type === 'function' && tool.name && tool.parameters), 'the workspace’s tools are offered as functions (' + agent.tools.length + ')');
    assert.ok(agent.tools.some((tool) => tool.name === 'list_chapters'));
    assert.ok(agent.instructions.length > 200);
    peer.send({ type: 'session.updated' });
    await wait(() => js(`${probe}.call().connected`));
    console.log('PASS xAI voice: the socket opens on the agent with the key in its header, and the session is written with ' + agent.tools.length + ' tools');

    // The microphone: open unless the user talks only with the key held, in which case it is held here.
    await js('document.activeElement?.blur(), document.getElementById("canvas").focus()');
    const held = await js(`${probe}.talk().muted`);
    if (held) { contents.sendInputEvent({ type: 'keyDown', keyCode: 'F9' }); await wait(() => js(`${probe}.talk().muted === false`)); }
    await wait(() => peer.received.filter((event) => event.type === 'input_audio_buffer.append').length >= 70);
    const heard = peer.received.filter((event) => event.type === 'input_audio_buffer.append').map((event) => Buffer.from(event.audio, 'base64'));
    assert.ok(heard.every((chunk) => chunk.length === 2048), 'each chunk is 1024 samples of 16-bit PCM (' + [...new Set(heard.map((chunk) => chunk.length))].join(', ') + ' bytes)');
    const loudest = Math.max(...heard.flatMap((chunk) => Array.from(new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length / 2), Math.abs)));
    assert.ok(loudest > 50, 'the made-up microphone’s beeps are in what arrives (loudest sample ' + loudest + ')');
    console.log('PASS xAI voice: the microphone arrives as 24 kHz PCM, ' + heard.length + ' chunks, loudest sample ' + loudest);
    if (held) contents.sendInputEvent({ type: 'keyUp', keyCode: 'F9' });

    // What the service says is played; the user speaking stops it.
    peer.send({ type: 'response.created' });
    for (let i = 0; i < 6; i++) peer.send({ type: 'response.output_audio.delta', delta: tone(0.5) });
    peer.send({ type: 'response.output_audio_transcript.done', transcript: 'Hello from the made-up agent.' });
    await wait(() => js(`${probe}.call().played >= 6 && ${probe}.call().speaking`));
    assert.equal(await js(`${probe}.call().audioContext`), 'running');
    peer.send({ type: 'input_audio_buffer.speech_started' });
    await wait(() => js(`${probe}.call().speaking === false`), 2000);
    peer.send({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Which chapters are there?' });
    console.log('PASS xAI voice: three seconds of speech were queued and playing, and the user speaking stopped them');

    // A function call runs the workspace's own tool, and its result goes back with a request to answer.
    peer.send({ type: 'response.function_call_arguments.done', call_id: 'call_made_up', name: 'list_chapters', arguments: '{}' });
    const output = await wait(() => peer.received.find((event) => event.type === 'conversation.item.create' && event.item?.type === 'function_call_output'));
    assert.equal(output.item.call_id, 'call_made_up');
    assert.doesNotMatch(output.item.output, /^Failed|^Unknown tool/, output.item.output.slice(0, 200));
    JSON.parse(output.item.output);
    await wait(() => peer.received.slice(peer.received.indexOf(output)).some((event) => event.type === 'response.create'));
    const log = await js(`document.querySelector('.voice-control').innerText`).catch(() => '');
    console.log('PASS xAI voice: list_chapters ran in the workspace and its result went back (' + output.item.output.length + ' characters)' + (/Hello from the made-up agent/.test(log) ? '; the transcript is in the voice log' : ''));

    await js(`${probe}.stop()`);
    await wait(() => peer.closed);
    assert.equal(peers.length, 1);
    console.log('PASS xAI voice: ending the call closes the socket');
  } finally {
    await js(`${probe}.stop()`).catch(() => {});
    await js(`window.voice.saveSettings(${JSON.stringify(priorVoice ?? {})})`).catch(() => {});
    for (const [name, value] of [['XAI_API_KEY', priorEnv.key], ['ADAM_XAI_URL', priorEnv.url]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    server.close();
  }
}

module.exports = { verifyXaiVoice };
