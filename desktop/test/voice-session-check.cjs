// Real-app check of a call Adam runs itself with separate hearing and speaking
// (voice/pipeline-backend.cjs), against a speech service and a model endpoint made up here: the
// session is chosen in the voice settings, the call starts muted, what the fake microphone
// records while the talk key is held is handed over as one turn, the made-up transcript is
// thought about on the Models route "Thinking in a call", and the answer comes back as audio
// that the card plays. It leaves the voice settings and the routes as they were.
const assert = require('node:assert/strict');
const http = require('node:http');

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
// Half a second of silence as a WAV file.
function wav(seconds = 0.5, rate = 8000) {
  const samples = Math.round(seconds * rate), header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + samples * 2, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(samples * 2, 40);
  return Buffer.concat([header, Buffer.alloc(samples * 2)]);
}

async function verifyVoiceSession({ window, js, call, handsFree = true }) {
  const contents = window.webContents;
  const asked = [];
  const server = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks);
      asked.push({ url: request.url, authorization: request.headers.authorization, bytes: body.length, text: request.url.includes('chat') || request.url.includes('speech') ? body.toString() : '' });
      if (request.url === '/v1/audio/transcriptions') { response.setHeader('content-type', 'application/json'); return response.end(JSON.stringify({ text: 'What is on the page?' })); }
      if (request.url === '/v1/audio/speech') { response.setHeader('content-type', 'audio/wav'); return response.end(wav()); }
      if (request.url === '/v1/chat/completions') { response.setHeader('content-type', 'application/json'); return response.end(JSON.stringify({ model: 'made-up', choices: [{ message: { role: 'assistant', content: 'The page is empty.' } }] })); }
      response.statusCode = 404; response.end('{}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/v1';
  const before = await call('models.read');
  const probe = `document.querySelector('.voice-control').voiceProbe`;
  const priorVoice = await js('window.voice.settings().then(value => value.saved)');
  try {
    await call('models.save', { providers: { openai: { baseUrl: base, apiKey: 'made-up-key' } }, routes: { assistant: { provider: 'openai', model: 'made-up' } } });
    // ADAM_SPEECH_TURNS=n, with a recording of n utterances as the microphone (ADAM_FAKE_MEDIA=1,
    // ADAM_AUDIO_FIXTURE): recorded speech through the detector as it ships, no limits changed.
    // Each utterance must become one turn, and the silence between and after them none.
    if (process.env.ADAM_SPEECH_TURNS) {
      const expected = Number(process.env.ADAM_SPEECH_TURNS);
      await js(`window.voice.saveSettings({ session: 'pipeline' })`);
      await js(`${probe}.start()`);
      await wait(() => js(`${probe}.call().connected`));
      await pause(Number(process.env.ADAM_SPEECH_SECONDS ?? 24) * 1000);
      const heard = await js(`${probe}.call()`);
      const sent = asked.filter((request) => request.url === '/v1/audio/transcriptions');
      console.log('RESULT recorded speech: ' + heard.turns + ' turns begun, ' + sent.length + ' handed over (' + sent.map((request) => request.bytes + ' bytes').join(', ') + '), peak level ' + heard.peak.toFixed(3) + ', expected ' + expected);
      assert.equal(heard.turns, expected, 'each utterance is one turn, and silence is none');
      assert.equal(sent.length, expected);
      await js(`${probe}.stop()`);
      console.log('PASS voice session: recorded speech is heard as the turns it holds, with the detector\'s own limits');
      return;
    }
    const prompt = 'Keep the spoken answer brief for this test.';
    await js(`window.voice.saveSettings({ session: 'pipeline', showTranscripts: true, turnDetection: 'none', prompt: ${JSON.stringify(prompt)} })`);
    assert.equal(await js(`window.voice.settings().then(read => read.session)`), 'pipeline');
    assert.equal(await js(`window.voice.account()`), true, 'a speech service to reach is what signed in means here');
    await js(`${probe}.start()`);
    await wait(() => js(`${probe}.call().connected`));
    assert.deepEqual(await js(`${probe}.talk()`), { talking: false, muted: true }, 'the call starts with the microphone closed');
    assert.equal(await js(`${probe}.call().manualTurns`), true);
    // The talk key held: the microphone is open and recording; let go, and that is the turn.
    await js('document.activeElement?.blur(), document.getElementById("canvas").focus()');
    contents.sendInputEvent({ type: 'keyDown', keyCode: 'F9' });
    await wait(() => js(`${probe}.talk().muted === false`));
    await pause(900);
    contents.sendInputEvent({ type: 'keyUp', keyCode: 'F9' });
    await wait(() => asked.some((request) => request.url === '/v1/audio/speech'));
    const heard = asked.find((request) => request.url === '/v1/audio/transcriptions');
    assert.ok(heard.bytes > 1200, 'the recording reached the speech service (' + heard.bytes + ' bytes)');
    assert.equal(heard.authorization, 'Bearer made-up-key');
    const thought = asked.find((request) => request.url === '/v1/chat/completions');
    const payload = JSON.parse(thought.text);
    assert.equal(payload.model, 'made-up');
    assert.match(payload.messages.find(message => message.role === 'system').content, /Complete the requested assignment/);
    const task = payload.messages.find(message => message.role === 'user').content;
    assert.ok(task.includes(prompt), 'the saved voice prompt is present in the first routed turn');
    assert.match(task, /What is on the page\?/, 'the transcript is included in the routed turn');
    const write = payload.tools.find(tool => tool.function?.name === 'canvas_write');
    assert.equal(write?.function?.parameters?.properties?.markdown?.type, 'string', 'the real workspace write schema reaches the provider');
    console.log('PASS provider payload: helper instructions, saved voice prompt, transcript and registered canvas tool');
    assert.match(asked.find((request) => request.url === '/v1/audio/speech').text, /The page is empty\./, 'the route\'s answer is what is spoken');
    await wait(() => js(`${probe}.call().played === 1`));
    await pause(900);
    assert.equal(await js(`${probe}.call().connected`), true, 'playing the answer did not end the call');
    // The run that thought is a session like any dispatched one, on the route it was given.
    const runs = (await call('agent.status', {})).runs;
    assert.ok(runs.some((run) => /What is on the page\?/.test(run.prompt)), 'the thinking is a run the user can see');
    await js(`${probe}.stop()`);
    await wait(() => js(`${probe}.call().state === 'Idle' || !${probe}.call().connected`));
    console.log('PASS voice session: with separate hearing and speaking, a turn held on the talk key is transcribed, thought about on the Models route and answered aloud');
    if (!handsFree) return;

    // Hands-free: with a pause ending the turn, the microphone opens with the call, and the
    // sound of the (made-up) microphone becomes a turn with no key pressed.
    await js(`window.voice.saveSettings({ session: 'pipeline' })`);
    asked.length = 0;
    await js(`${probe}.start()`);
    await wait(() => js(`${probe}.call().connected`));
    await wait(() => js(`${probe}.talk().muted === false`));
    // The made-up microphone beeps briefly and not loudly: heard as speech with limits to match.
    await js(`${probe}.tune({ open: 0.0008, close: 0.0004, openTicks: 1, closeTicks: 12 })`);
    await wait(() => js(`${probe}.call().turns >= 1`), 30000).catch(async (error) => { throw Error(error.message + ' · ' + JSON.stringify(await js(`${probe}.call()`))); });
    await wait(() => asked.some((request) => request.url === '/v1/audio/transcriptions'), 90000);
    await js(`${probe}.stop()`);
    console.log('PASS voice session: with a pause ending the turn, what the microphone hears is a turn by itself');
  } finally {
    await js(`window.voice.saveSettings(${JSON.stringify(priorVoice ?? {})})`).catch(() => {});
    await call('models.save', { routes: { assistant: before.routes.assistant }, providers: { openai: { baseUrl: before.providers.openai.baseUrl, apiKey: '-' } } }).catch(() => {});
    server.close();
  }
}

module.exports = { verifyVoiceSession };
