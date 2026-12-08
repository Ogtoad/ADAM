// A real call through Adam's voice backend with the module in place of the Codex program, by
// hand only: electron43 dev/live-backend.cjs [seconds]
//
// Uses the Codex sign-in of Adam's own profile (ADAM_VOICE_PROFILE, else ~/.config/Adam Voice/
// codex-profile). A hidden window holds two WebRTC peers. One is the call under test, opened by
// voice/codex-backend.cjs. The other is a second call opened with the module directly, whose
// voice is the "user": what it says is fed to the first call as its microphone, so the call
// under test hears a spoken request (there is no speech program on the machine to make one).
// The thinking is a stand-in that answers one fixed sentence.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const native = require(path.join(__dirname, '..', 'adam-realtime.node'));
const { createCodexBackend } = require(path.join(__dirname, '..', '..', '..', 'voice', 'codex-backend.cjs'));
const seconds = Number(process.argv[2] || 40);
const profile = process.env.ADAM_VOICE_PROFILE || path.join(os.homedir(), '.config', 'Adam Voice', 'codex-profile');
const SAY = process.env.SAY || 'Please write a page about owls in my workspace.';
const ANSWER = process.env.ANSWER || 'The page about owls is written. It has forty-two lines.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-live-'));
  try {
    fs.writeFileSync(path.join(userData, 'voice-settings.json'), JSON.stringify({ codexEmbedded: true, showTranscripts: true, memory: false }));
    const win = new BrowserWindow({ show: false });
    await win.loadURL('data:text/html,<title>peers</title>');
    const run = (code) => win.webContents.executeJavaScript(code, true);
    // user: sends silence, and what it receives goes into the microphone of `adam`.
    const offers = await run(`(async () => {
      const ctx = window.ctx = new AudioContext(); await ctx.resume();
      const quiet = () => { const osc = ctx.createOscillator(), gain = ctx.createGain(), out = ctx.createMediaStreamDestination();
        gain.gain.value = 0; osc.connect(gain).connect(out); osc.start(); return out; };
      window.states = { user: [], adam: [] };
      const peer = (name, mic, heard) => { const pc = new RTCPeerConnection();
        pc.onconnectionstatechange = () => window.states[name].push(pc.connectionState);
        pc.ontrack = (e) => { const a = new Audio(); a.srcObject = e.streams[0]; a.muted = true; a.play().catch(() => {}); heard?.(e.streams[0]); };
        pc.createDataChannel('oai-events');
        pc.addTrack(mic.stream.getAudioTracks()[0], mic.stream);
        return pc; };
      const adamMic = quiet();
      window.adam = peer('adam', adamMic);
      window.user = peer('user', quiet(), (stream) => ctx.createMediaStreamSource(stream).connect(adamMic));
      const offer = async (pc) => { await pc.setLocalDescription(await pc.createOffer()); return pc.localDescription.sdp; };
      return { adam: await offer(window.adam), user: await offer(window.user) }; })()`);
    const answer = (name, sdp) => run(`window.${name}.setRemoteDescription({ type: 'answer', sdp: ${JSON.stringify(sdp)} }).then(() => true)`);

    const handlers = {};
    const thought = [];
    const backend = createCodexBackend({
      userData, profile, autoStart: false,
      bind: (name, fn) => { handlers[name] = fn; },
      notify: (event) => {
        if (event.kind === 'answer') return void answer('adam', event.sdp).then(() => console.log('adam: answer applied'));
        console.log('adam:', JSON.stringify(event).slice(0, 400));
      },
      assistantRoute: () => ({ provider: 'stand-in', model: 'fixed-answer' }),
      think: async (turn) => { thought.push(turn.request); console.log('THINK asked:', turn.request.split('\n').slice(-6).join(' | ').slice(0, 600)); await sleep(1500); return { text: ANSWER }; },
    });
    console.log('account signed in:', await handlers.account());
    console.log('voices:', (await handlers['settings:read']()).voices.length);
    await handlers.start(offers.adam, 'live-1');
    console.log('adam: call started');

    const user = await native.openCall(JSON.stringify({ sdp: offers.user, auth: { kind: 'codex', home: profile },
      instructions: 'You read text aloud for a test. Whatever you are handed to say, say it once, word for word, as a person asking for it would, and nothing else. Never answer it, never add a word.' }));
    await answer('user', user.sdp);
    (async () => { for (let e; (e = await user.nextEvent()) !== null; ) { const v = JSON.parse(e); if (v.type === 'transcript.done' || v.type === 'error') console.log('user:', JSON.stringify(v).slice(0, 300)); } })();
    await sleep(4000);
    console.log('peers', JSON.stringify(await run('window.states')));
    await user.appendSpeech(SAY);
    console.log('user: handed', JSON.stringify(SAY));
    await sleep(seconds * 1000);
    console.log('RESULT thought', thought.length, 'peers', JSON.stringify(await run('window.states')));
    await user.stop();
    await backend.close();
    console.log('stopped');
  } catch (error) { console.log('FAILED', error?.stack ?? error); }
  fs.rmSync(userData, { recursive: true, force: true });
  app.quit();
});
