// A live try of xAI's realtime voice API, as voice/port/dialect-openai.cjs speaks it: the text round trip
// of xAI's own sample ("Hello!" in, a transcript and audio out), then the two session.update
// messages the backend sends, to see what a saved agent accepts of them.
//
//   XAI_API_KEY=... node desktop/dev/xai-voice-try.cjs [agent id]
//
// The key is read from XAI_API_KEY only and is never printed. Prints the kinds of event that
// arrive, the transcript, how much audio came, and any error the service answers.
const { XAI } = require('../agents/voice/xai-settings.cjs');

const apiKey = process.env.XAI_API_KEY || '';
if (!apiKey) { console.error('XAI_API_KEY is not set: nothing was tried.'); process.exit(2); }
const agent = process.argv[2] || XAI.defaultAgent;
if (!XAI.agentId.test(agent)) { console.error('Not an agent id: ' + agent); process.exit(2); }

const socket = new WebSocket(XAI.url + '?agent_id=' + encodeURIComponent(agent), { headers: { Authorization: 'Bearer ' + apiKey } });
const seen = new Map();
const errors = [];
let transcript = '', audioBytes = 0, step = 0;
const send = (event) => socket.send(JSON.stringify(event));
const say = (text) => {
  send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
  send({ type: 'response.create' });
};
const finish = (code) => {
  console.log('\nEvents: ' + [...seen].map(([type, count]) => type + ' ×' + count).join(', '));
  console.log('Audio: ' + audioBytes + ' bytes of PCM (' + (audioBytes / 2 / XAI.rate).toFixed(1) + ' s at 24 kHz, if that is its format)');
  console.log(errors.length ? 'Errors: ' + errors.join(' | ') : 'No errors.');
  try { socket.close(1000); } catch {}
  process.exit(code);
};
const deadline = setTimeout(() => { console.error('\nNo complete answer in 40 seconds.'); finish(1); }, 40000);
socket.addEventListener('open', () => { console.log('Connected to ' + agent + '. Saying "Hello!" as text.'); say('Hello!'); });
socket.addEventListener('error', () => { console.error('The connection was refused: check the key and the agent id.'); process.exit(1); });
socket.addEventListener('close', (event) => { if (step < 2) { console.error('Closed by xAI (' + event.code + ') ' + event.reason); finish(1); } });
socket.addEventListener('message', ({ data }) => {
  let event;
  try { event = JSON.parse(data); } catch { return; }
  seen.set(event.type, (seen.get(event.type) ?? 0) + 1);
  if (event.type === 'response.output_audio_transcript.delta') { transcript += event.delta; process.stdout.write(event.delta); }
  if (event.type === 'response.output_audio.delta') audioBytes += Buffer.from(event.delta, 'base64').length;
  if (event.type === 'error') errors.push('after step ' + step + ': ' + String(event.error?.message ?? event.message ?? JSON.stringify(event)).slice(0, 300));
  if (event.type === 'response.function_call_arguments.done') console.log('\nFunction call: ' + event.name + ' ' + event.arguments + ' (call_id ' + event.call_id + ')');
  if (event.type === 'response.done' && step === 0) {
    step = 1;
    console.log('\n\nNow the session as Adam writes it: audio format and turn detection, then instructions and one tool.');
    send({ type: 'session.update', session: { turn_detection: { type: 'server_vad' }, audio: { input: { format: { type: 'audio/pcm', rate: XAI.rate } }, output: { format: { type: 'audio/pcm', rate: XAI.rate } } } } });
    send({ type: 'session.update', session: { instructions: 'You are the voice of a test. When asked for the time, call the_time.',
      tools: [{ type: 'function', name: 'the_time', description: 'The time now.', parameters: { type: 'object', properties: {} } }] } });
    say('What is the time? Use your tool.');
  } else if (event.type === 'response.done' && step === 1) {
    step = 2;
    clearTimeout(deadline);
    finish(errors.length ? 1 : 0);
  }
});
