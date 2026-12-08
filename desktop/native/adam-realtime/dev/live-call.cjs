// A real call through the addon, by hand only: electron43 dev/live-call.cjs [seconds]
// Uses the Codex sign-in on this machine. A hidden window is the WebRTC peer (a silent tone for a microphone);
// the events of the call are printed.
const { app, BrowserWindow } = require('electron');
const path = require('path');
const native = require(path.join(__dirname, '..', 'adam-realtime.node'));
const seconds = Number(process.argv[2] || 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    console.log('account', await native.account().then(JSON.parse).then((a) => ({ signedIn: a.signedIn, type: a.type })));
    const win = new BrowserWindow({ show: false });
    await win.loadURL('data:text/html,<title>peer</title>');
    const offer = await win.webContents.executeJavaScript(`(async () => {
      const pc = window.pc = new RTCPeerConnection();
      window.states = []; window.audio = 0;
      pc.onconnectionstatechange = () => window.states.push(pc.connectionState);
      pc.ontrack = (e) => { window.audio++; const a = new Audio(); a.srcObject = e.streams[0]; a.muted = true; };
      pc.createDataChannel('oai-events');
      // A silent tone stands in for the microphone: with no audio sent the session goes idle.
      const ctx = window.ctx = new AudioContext(); await ctx.resume();
      const osc = ctx.createOscillator(), gain = ctx.createGain(), out = ctx.createMediaStreamDestination();
      gain.gain.value = 0; osc.connect(gain).connect(out); osc.start();
      pc.addTrack(out.stream.getAudioTracks()[0], out.stream);
      await pc.setLocalDescription(await pc.createOffer());
      return pc.localDescription.sdp; })()`, true);
    const call = await native.openCall(JSON.stringify({ sdp: offer, instructions: 'You are a test voice. Keep every reply to one short sentence.' }));
    console.log('call', call.callId, 'answer', call.sdp.length, 'bytes');
    await win.webContents.executeJavaScript(`window.pc.setRemoteDescription({ type: 'answer', sdp: ${JSON.stringify(call.sdp)} }).then(() => true)`);
    (async () => { for (let e; (e = await call.nextEvent()) !== null; ) { const v = JSON.parse(e); if (v.type !== 'transcript.delta') console.log('event', JSON.stringify(v).slice(0, 300)); } console.log('events ended'); })();
    await sleep(2500);
    if (!process.env.NO_GREET) { await call.appendText('developer', 'Please greet the user briefly.'); console.log('sent developer text'); }
    await sleep(seconds * 500);
    await call.appendSpeech(process.env.SPEECH || 'The addon can speak.');
    console.log('sent speech');
    await sleep(seconds * 500);
    console.log('peer', await win.webContents.executeJavaScript('({ states: window.states, tracks: window.audio })'));
    await call.stop();
    console.log('stopped');
    await sleep(500);
  } catch (error) { console.log('FAILED', error.message); }
  app.quit();
});
