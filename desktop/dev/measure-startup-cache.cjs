// Measures prompt reuse at voice and helper startup on the signed-in Codex route: a cold start, a
// quick reconnect, a restart after a call was cut off, and a later restart, through Adam's own
// voice backend (voice/codex-backend.cjs) and the renderer's own WebRTC call (renderer/media.mjs).
// Each call waits for the voice session to be up, runs one short helper turn (as a handoff
// would), and ends. Prints the cache metrics it recorded: counts and timings only.
//
//   cp ~/.config/"Adam Voice"/codex-profile/auth.json <copy>/   (a copy; the live profile is never used)
//   ADAM_MEASURE_PROFILE=<copy> electron43 desktop/dev/measure-startup-cache.cjs [--later-minutes 12] [--skip-later]
//
// It uses the ChatGPT subscription behind that login: five calls of about 15 seconds of voice and
// one short helper turn each. The helper is given the real role and tool guide with a tool list
// sized like the workspace's (the real tools need a whole workspace); the voice gets the recap.
// No microphone: a silent tone keeps the session open, so the voice model is never asked to
// respond and the helper turn is started directly, as a handoff starts it.
const { app, BrowserWindow, ipcMain } = require('electron');
const { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');
const { createCodexBackend } = require('../voice/codex-backend.cjs');
const { Codex } = require('../voice/codex.cjs');
const { createVoiceMemory } = require('../host/voice-memory.cjs');
const { createCacheMetrics } = require('../host/cache-metrics.cjs');

const argv = process.argv.slice(2);
const option = (name, fallback) => { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
const laterMinutes = Number(option('later-minutes', 12));
const skipLater = argv.includes('--skip-later');
const profile = process.env.ADAM_MEASURE_PROFILE;
if (!profile || !existsSync(path.join(profile, 'auth.json'))) {
  console.error('Set ADAM_MEASURE_PROFILE to a copy of a signed-in Codex profile (a folder with auth.json).');
  process.exit(2);
}
const live = path.resolve(process.env.HOME, '.config', 'Adam Voice');
if (path.resolve(profile).startsWith(live)) { console.error('Use a copy of the profile, not the live one.'); process.exit(2); }

app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('mute-audio');
const scratch = mkdtempSync(path.join(tmpdir(), 'adam-measure-'));
app.setPath('userData', path.join(scratch, 'electron'));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A tool list the size of the voice's: 70 tools with a short schema and a description each.
const workspaceTools = [{ name: 'dispatch_work', description: 'Start long or multi-step work in the background; Adam speaks the result when it lands.', inputSchema: { type: 'object', properties: { assignment: { type: 'string' } }, required: ['assignment'] } },
  ...Array.from({ length: 69 }, (_, i) => ({ name: 'workspace_tool_' + String(i).padStart(2, '0'), description: 'Workspace operation ' + i + ': reads or changes one part of the canvas, its pages, panels, widgets or sources, and answers with what it did or a named error.',
    inputSchema: { type: 'object', properties: { target: { type: 'string', description: 'A block, panel or source id.' }, text: { type: 'string' }, page: { type: 'integer' } }, additionalProperties: false } }))]
  .map((tool) => ({ ...tool, type: 'function', deferLoading: false }));

async function main() {
  await app.whenReady();
  const db = new DatabaseSync(path.join(scratch, 'book.sqlite'));
  const docFile = path.join(scratch, 'voice-helper-thread.json');
  const helperDoc = { read: () => JSON.parse(readFileSync(docFile, 'utf8')), write: (value) => writeFileSync(docFile, JSON.stringify(value)) };
  const memory = createVoiceMemory({ db, helperDoc });
  // An earlier call to recap: the voice gets its spoken turns, the helper the recap.
  memory.record({ call: 'earlier', role: 'user', text: 'Call me Ada. I am planning the spring release.' });
  memory.record({ call: 'earlier', role: 'action', text: 'write_canvas {"markdown":"# Spring release"}' });
  memory.record({ call: 'earlier', role: 'assistant', text: 'I put a heading for the spring release on the canvas.' });
  memory.remember({ text: 'The user is Ada and is planning the spring release.' });
  const metricStore = new Map();
  const metrics = createCacheMetrics({ docs: { read: (name) => metricStore.get(name), write: (name, value) => metricStore.set(name, value) } });

  const window = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } });
  const page = path.join(scratch, 'call.html');
  writeFileSync(page, `<!doctype html><audio></audio><script type="module">
    import { AudioCall } from ${JSON.stringify(pathToFileURL(path.join(__dirname, '..', 'renderer', 'media.mjs')).href)};
    const { ipcRenderer } = require('electron');
    let call;
    ipcRenderer.on('begin', async (_e, key) => {
      ipcRenderer.send('begin-call', key);
      const observe = (event) => ipcRenderer.send('observe', key, event);
      observe({ kind: 'begin', at: performance.now() });
      call = new AudioCall(document.querySelector('audio'), () => {}, () => {}, null, observe);
      ipcRenderer.send('offer', key, await call.offer());
    });
    ipcRenderer.on('answer', (_e, sdp) => call.answer(sdp));
    ipcRenderer.on('end', () => { call?.close(); call = null; });
  </script>`);
  await window.loadFile(page);

  let backend, handlers, server, thread, ready;
  const servers = [];
  function boot() {
    handlers = {};
    backend = createCodexBackend({
      userData: path.join(scratch, 'state'), profile, bridged: true, manualHandoffs: true, workspaceTools, metrics,
      memory: { record: (turn) => memory.record(turn), seed: (items, chars) => memory.seed(items, chars),
        briefing: (options) => memory.briefing({ ...options, snapshot: ['Folder: /home/ada/release', '2 pages; showing page 1 "Spring release"', 'Time now: ' + new Date().toISOString()] }),
        helperThread: () => memory.helperThread(), saveHelperThread: (record) => memory.saveHelperThread(record), protected: () => false },
      callWorkspaceTool: async () => ({ ok: true }), dispatchVoice: async () => '', autoStart: false,
      bind: (name, fn) => { handlers[name] = fn; }, openExternal: () => {},
      notify: (event) => {
        if (event.kind === 'answer') window.webContents.send('answer', event.sdp);
        if (event.kind === 'mark' && /^(Helper thread|Helper cache|Voice ready)/.test(event.label)) console.log('   ', event.label);
        if (event.kind === 'mark' && event.label.startsWith('Voice ready')) ready?.();
        if (event.kind === 'ended') console.log('    ended:', event.label);
      },
      connect: (where) => {
        const made = new Codex(where);
        const request = made.request.bind(made);
        made.request = async (method, params) => {
          const result = await request(method, params);
          if ((method === 'thread/start' || method === 'thread/resume') && result?.thread?.id) { server = made; thread = result.thread.id; }
          return result;
        };
        servers.push(made);
        return made;
      },
    });
  }
  // As the renderer does, what the call observes waits until the host has the call.
  const pending = new Map();
  ipcMain.on('observe', (_e, key, event) => { if (pending.has(key)) pending.get(key).push(event); else handlers['turn:observe']?.(key, event); });
  ipcMain.on('begin-call', (_e, key) => pending.set(key, []));
  ipcMain.on('offer', (_e, key, sdp) => {
    handlers.start(sdp, key).then(() => { const queued = pending.get(key) ?? []; pending.delete(key); for (const event of queued) handlers['turn:observe']?.(key, event); },
      (error) => console.log('    start failed:', error.message));
  });

  async function oneCall(label, ended = 'user') {
    console.log(label);
    thread = null;
    const up = new Promise((resolve) => { ready = resolve; });
    window.webContents.send('begin', label);
    await Promise.race([up, delay(30000).then(() => { throw Error('the voice did not come up'); })]);
    await delay(1500);
    // One helper turn, as a handoff would start it.
    const done = new Promise((resolve) => server.on('notice', (method, p) => { if (method === 'turn/completed' && p.threadId === thread) resolve(); }));
    await server.request('turn/start', { threadId: thread, input: [{ type: 'text', text: 'Reply with the single word ok.' }] });
    await Promise.race([done, delay(60000)]);
    await delay(2500);
    window.webContents.send('end');
    if (ended === 'user') await handlers.stop('user');
    else backend.close();   // Adam quits with the call running
    await delay(1000);
  }

  boot();
  await oneCall('1. cold start (no earlier helper thread)');
  await oneCall('2. quick reconnect (seconds later)', 'quit');
  boot();
  await oneCall('3. restart after the call was cut off (Adam quit mid-call)');
  if (!skipLater) {
    backend.close();
    console.log('   waiting ' + laterMinutes + ' min for a later restart');
    await delay(laterMinutes * 60_000);
    // What resuming would have given after the gap: the record says the call was cut off.
    const record = memory.helperThread();
    memory.saveHelperThread({ ...record, ended: 'interrupted' });
    boot();
    await oneCall('4. later restart, resumed (' + laterMinutes + ' min idle)');
    // And what the decision does after a user-ended call that long ago: a fresh thread.
    memory.saveHelperThread({ ...memory.helperThread(), ended: 'user', lastActive: Date.now() - laterMinutes * 60_000 });
    await oneCall('5. later restart, fresh (decision after ' + laterMinutes + ' min)');
  }
  backend.close();

  const samples = metricStore.get('cache-metrics').samples;
  console.log('\nroute     kind     resumed  input   cached  share  latency ms  audio ms');
  for (const s of samples) console.log([s.route.padEnd(9), s.kind.padEnd(8), String(s.resumed ?? '').padEnd(8), String(s.inputTokens ?? '–').padStart(6), String(s.cachedInputTokens ?? '–').padStart(7),
    (s.inputTokens ? Math.round(100 * s.cachedInputTokens / s.inputTokens) + '%' : '–').padStart(6), String(s.latencyMs ?? '–').padStart(11), String(s.audioDurationMs ?? '').padStart(9)].join(' '));
  console.log('\n' + JSON.stringify(samples));
  // The measurement's own helper threads are removed from the profile copy.
  const last = memory.helperThread();
  if (last?.threadId) { const cleanup = new Codex(profile); await cleanup.initialize(); await cleanup.request('thread/delete', { threadId: last.threadId }).catch(() => {}); cleanup.close(); }
  for (const made of servers) made.close();
  rmSync(scratch, { recursive: true, force: true });
  app.exit(0);
}
main().catch((error) => { console.error(error); rmSync(scratch, { recursive: true, force: true }); app.exit(1); });
