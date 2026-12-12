// An experiment, not a check: on a call Codex opens, can a model of another provider think?
// It sets the Models route "Thinking in a call" to ADAM_THINK (provider:model, such as
// claude:sonnet), makes one short real call on the signed-in ChatGPT account, puts a request to
// the voice model as typed text, and prints what happened: whether the voice model handed off,
// whether the helper on the route told the voice something, and whether it was spoken.
// Run it by hand: ADAM_CHECK_ONLY=codex-route-thinking ADAM_THINK=claude:<model>.
// ADAM_THINK=auto leaves the route as the book has it (Codex, its default model), to see who
// Adam has think on this machine (agents/providers/models.cjs, thinking).
// The helper on the route follows the call: with a recording of several things said, it shows
// each turn of it, what it was told while it worked and what it handed to the voice
// (ADAM_RUN_MS: listen for a fixed time; without it the experiment stops a while, ADAM_AFTER_MS,
// after the helper's first turn has ended).
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function tryRouteThinking({ js, call, workspace }) {
  const auto = process.env.ADAM_THINK === 'auto';
  const [provider, model] = auto ? ['auto', 'auto'] : String(process.env.ADAM_THINK ?? '').split(':');
  // A recording too needs the route where the call is made without the Codex program (it has no helper of Codex's own).
  if (process.env.ADAM_RECORD) { if (provider && model && !auto) await call('models.save', { routes: { assistant: { provider, model } } }); return recordSpeech({ js, workspace }); }
  if (!provider || !model) { console.log('RESULT route thinking: set ADAM_THINK=provider:model'); return; }
  if (!(await js(`window.voice.account().catch(() => false)`))) { console.log('RESULT route thinking: not tried, Codex is not signed in'); return; }
  if (auto) console.log('who thinks: ' + JSON.stringify(await call('models.thinking')));
  else await call('models.save', { routes: { assistant: { provider, model } } });
  const probe = `document.querySelector('.voice-control').voiceProbe`;
  await js(`(() => { globalThis.adamMarks = []; globalThis.adamT0 = performance.now(); window.voice.onEvent(e => { if (e.kind === 'mark' || e.kind === 'adamMark' || e.kind === 'wire' || e.kind === 'ended') adamMarks.push(((performance.now() - adamT0) / 1000).toFixed(1) + 's ' + ((e.kind === 'wire' ? 'wire ' + e.type : e.label) ?? e.kind)); }); })()`);
  await js(`${probe}.start()`);
  let state = {};
  for (let i = 0; i < 400 && !(state.connected && state.channel === 'open' && state.seen?.length); i++) { await pause(100); state = await js(`${probe}.call()`); }
  if (!state.connected) { console.log('RESULT route thinking: the call did not come up · ' + JSON.stringify(await js('adamMarks'))); return; }
  await pause(3000);
  const asked = process.env.ADAM_ASK || 'Please hand this to the helper: what is seventeen times twenty-three? I want the helper to work it out and tell me, and to add the word kestrel to its answer.';
  // With a recording as the microphone (ADAM_AUDIO_FIXTURE) the request is spoken, not typed.
  if (process.env.ADAM_AUDIO_FIXTURE) console.log('the request is spoken by the recording');
  else console.log('asked the call (typed): ' + (await workspace.askVoice(asked)));
  let marks = [];
  // ADAM_CONTEXT: text put into the call (as ADAM_CONTEXT_ROLE, developer by default) before anything is said.
  // ADAM_CONTEXT_AT_MS: put it in that long after the call is up instead (while the voice is speaking, say).
  if (process.env.ADAM_CONTEXT && process.env.ADAM_CONTEXT_AT_MS) setTimeout(() => workspace.appendVoice(process.env.ADAM_CONTEXT_ROLE || 'developer', process.env.ADAM_CONTEXT).then((took) => js(`adamMarks.push(((performance.now() - adamT0) / 1000).toFixed(1) + 's context appended: ${took}')`)), Number(process.env.ADAM_CONTEXT_AT_MS));
  else if (process.env.ADAM_CONTEXT) console.log('context appended: ' + (await workspace.appendVoice(process.env.ADAM_CONTEXT_ROLE || 'developer', process.env.ADAM_CONTEXT)));
  // ADAM_RUN_MS: listen for a fixed time, for a recording with several things said in it.
  if (process.env.ADAM_RUN_MS) { await pause(Number(process.env.ADAM_RUN_MS)); marks = await js('adamMarks'); }
  else for (let i = 0; i < 900; i++) {
    await pause(100);
    marks = await js('adamMarks');
    if (marks.some((m) => / Helper (ended its turn|had nothing|failed)/.test(m)) && i > 50) { await pause(Number(process.env.ADAM_AFTER_MS || 8000)); marks = await js('adamMarks'); break; }
  }
  for (const mark of marks) console.log('  · ' + mark);
  const runs = workspace.agents.list().map((run) => ({ route: run.route, model: run.model, state: run.state, output: String(run.output ?? '').slice(0, 200) }));
  console.log('RESULT route thinking on ' + provider + ' ' + model + ': handoff ' + marks.some((m) => m.endsWith('wire handoff_request')) +
    ' · helper told the voice ' + marks.some((m) => m.includes(' Helper tells you')) + ' · spoken ' + marks.some((m) => m.includes(' Assistant transcript final')) + ' · runs ' + JSON.stringify(runs));
  // The call as an AHP session: what a client following it (and the runs working for it) reads.
  const session = workspace.agents.list().find((run) => run.role === 'call' && run.state === 'running');
  if (session) {
    const children = workspace.agents.actionsSince([session.sessionUri], 0, 2000).filter((e) => e.action.type === 'session/childAdded').map((e) => e.action.child.resource.replace('ahp-session:', 'ahp-chat:'));
    console.log('AHP session ' + session.sessionUri + ' · ' + workspace.agents.summary(session)._meta['adam.activity'] + ' · children ' + children.length);
    for (const { serverSeq, channel, action } of workspace.agents.actionsSince([session.sessionUri, session.chatUri, ...children], 0, 2000)) {
      if (action.type === 'session/chatUpdated' || action.type === 'chat/delta' || action.type === 'chat/toolCallReady') continue;
      const text = action.message?.text ?? action.part?.content ?? action.result?.pastTenseMessage ?? action.displayName ?? action.toolName ?? '';
      console.log('  # ' + serverSeq + ' ' + (channel === session.chatUri ? 'call' : channel === session.sessionUri ? 'call-session' : 'helper') + ' ' + action.type.split('/')[1] +
        (action._meta?.['adam.by'] ? ' [' + action._meta['adam.by'] + ' ' + action._meta['adam.kind'] + ']' : '') + ' ' + String(text).replace(/\s+/g, ' ').slice(0, 110));
    }
  }
  await js(`${probe}.stop()`);
  await pause(2000);
  if (session) console.log('AHP session after the call: ' + workspace.agents.get(session.runId).state);
}
// With no speech synthesizer on the machine, the call's own voice makes the recording a later run
// uses as its microphone: it is asked to repeat ADAM_ASK, and what it says is written to
// ADAM_RECORD (webm; turned into a fixture with ffmpeg).
async function recordSpeech({ js, workspace }) {
  const probe = `document.querySelector('.voice-control').voiceProbe`;
  await js(`${probe}.start()`);
  let state = {};
  for (let i = 0; i < 400 && !(state.connected && state.channel === 'open' && state.seen?.length); i++) { await pause(100); state = await js(`${probe}.call()`); }
  await pause(2500);
  const started = await js(`(() => { const audio = [...document.querySelectorAll('audio')].find(a => a.srcObject); if (!audio) return false;
    const rec = globalThis.adamRec = new MediaRecorder(audio.srcObject); const parts = []; rec.ondataavailable = e => parts.push(e.data);
    globalThis.adamRecDone = new Promise(resolve => { rec.onstop = async () => { const bytes = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); resolve(btoa(s)); }; });
    rec.start(); return true; })()`);
  console.log('recording: ' + started + ' · asked: ' + (await workspace.askVoice('I am making a recording for a test. Read this sentence aloud exactly, word for word, and say nothing else at all: "' + process.env.ADAM_ASK + '"')));
  await pause(Number(process.env.ADAM_RECORD_MS || 14000));
  const data = await js(`(adamRec.stop(), adamRecDone)`);
  require('node:fs').writeFileSync(process.env.ADAM_RECORD, Buffer.from(data, 'base64'));
  console.log('RESULT recorded ' + Buffer.from(data, 'base64').length + ' bytes to ' + process.env.ADAM_RECORD);
  await js(`${probe}.stop()`);
  await pause(1500);
}
module.exports = { tryRouteThinking };
