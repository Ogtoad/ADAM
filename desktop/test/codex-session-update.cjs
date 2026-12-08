// An experiment, not a check: does the session Codex opens for a call accept a session.update
// from our side of its data channel? It makes a few short real calls on the signed-in ChatGPT
// account (so it needs that sign-in and the network), one per shape of update, since a refused
// update ends the call, and prints what the session answered to each.
// Run it by hand: ADAM_CHECK_ONLY=codex-session-update.
// What it shows is narrow: the update goes out on the page's data channel, mid-call, in the
// public Realtime API's wording. On 2026-12-03 every try ended the call, the one that only
// changed the instructions too; the answers printed were not kept. It says nothing of a key
// added to the request that opens the call, nor of the sideband (see voice/session.cjs).
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The shapes a session of this kind may take: the documented one, and the earlier flat one.
const TRIES = [
  ['documented shape (session.type realtime, audio.input.turn_detection)', { type: 'realtime', audio: { input: { turn_detection: { type: 'semantic_vad' } } } }],
  ['flat turn_detection', { turn_detection: { type: 'semantic_vad' } }],
  ['instructions', { instructions: 'Answer in one short sentence.' }],
  ['a tool', { tools: [{ type: 'function', name: 'adam_probe', description: 'A probe; never call it.', parameters: { type: 'object', properties: {} } }] }],
  ['nested audio without session.type', { audio: { input: { turn_detection: { type: 'semantic_vad' } } } }],
];
async function tryCodexSessionUpdate({ js }) {
  const probe = `document.querySelector('.voice-control').voiceProbe`;
  if (!(await js(`window.voice.account().catch(() => false)`))) { console.log('RESULT codex session.update: not tried, Codex is not signed in'); return; }
  for (const [name, session] of TRIES) {
    await js(`${probe}.start()`);
    let call = {};
    for (let i = 0; i < 400 && !(call.connected && call.channel === 'open' && call.seen?.length); i++) { await pause(100); call = await js(`${probe}.call()`); }
    if (!call.connected || call.channel !== 'open') { console.log('RESULT [' + name + ']: not tried, the call did not come up'); await js(`${probe}.stop()`); await pause(1500); continue; }
    const was = call;
    await js(`${probe}.send(${JSON.stringify({ type: 'session.update', session })})`);
    let answer = 'NO ANSWER in 5 s, and the call stayed up';
    let last = was;
    for (let i = 0; i < 50; i++) {
      await pause(100);
      const now = await js(`${probe}.call()`);
      if (now.connected) last = now;
      if (now.updates > was.updates) { answer = 'ACCEPTED (session.updated came back)'; break; }
      if (now.errors > was.errors) { answer = 'REFUSED: ' + now.lastError; break; }
      if (!now.connected) { answer = 'THE CALL ENDED without a readable answer'; break; }
    }
    console.log('RESULT [' + name + ']: ' + answer + ' · events seen: ' + last.seen.join(', '));
    await js(`${probe}.stop()`);
    await pause(2500);
  }
}
module.exports = { tryCodexSessionUpdate };
