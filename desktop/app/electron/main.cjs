const { app, BrowserWindow, ipcMain, shell, dialog, MessageChannelMain, safeStorage, clipboard, protocol } = require('electron');
const widgetFrame = require('../../widgets/widget-frame.cjs');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { configuration } = require('../settings.cjs');
const { createWorkspace } = require('../workspace.cjs');
const { Browsers } = require('../../browser/browser.cjs');
const { Library } = require('../../books/library.cjs');
const { BooksHost } = require('../../books/books-host.cjs');
const { Runtime, runtimeRoot } = require('../../books/book-session.cjs');
const bookFile = require('../../books/librorum-file.cjs');
const { current: platform } = require('../../runtime/platform.cjs');
const { createCodexBackend } = require('../../agents/voice/codex-backend.cjs');
const { createPipelineBackend } = require('../../agents/voice/pipeline-backend.cjs');
const { createVoiceBackend } = require('../../agents/voice/session.cjs');
app.setName('Adam');
// macOS, started from Finder or the Dock: the user's shell has the PATH their programs are on.
if (process.platform === 'darwin' && !process.env.TERM) process.env.PATH = platform.loginPath() ?? process.env.PATH;
// Scripted widget elements run in frames of their own origin, served by the host.
// corsEnabled: widget libraries that are ES modules are fetched with CORS from those frames.
protocol.registerSchemesAsPrivileged([{ scheme: widgetFrame.SCHEME, privileges: { standard: true, secure: true, corsEnabled: true } }]);
if (process.env.ADAM_STATE_DIR)
  app.setPath('userData', path.resolve(process.env.ADAM_STATE_DIR));
if (process.env.ADAM_FAKE_MEDIA === '1') {
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('mute-audio');
  if (process.env.ADAM_AUDIO_FIXTURE)
    app.commandLine.appendSwitch(
      'use-file-for-fake-audio-capture',
      path.resolve(process.env.ADAM_AUDIO_FIXTURE),
    );
}
// Global shortcuts under Wayland go through the desktop's portal (app/electron/global-talk.cjs); nothing
// is asked of it unless the book turns the global talk key on.
if (process.platform === 'linux')
  app.commandLine.appendSwitch('enable-features', [app.commandLine.getSwitchValue('enable-features'), 'GlobalShortcutsPortal'].filter(Boolean).join(','));
const page = path.join(__dirname, '../window/index.html');
const origin = pathToFileURL(page).href;
const appDir = app.getAppPath();
const bundled = path.resolve(appDir) === path.resolve(process.resourcesPath, 'app');
// books: the app's books (books-host.cjs); the open workspace is books.workspace, and none while
// the current book is locked.
let window,
  books,
  runtimeDir,
  voice,
  quitting = false;
// A book file given on the command line (a double-click on a .librorum file passes its path) opens
// in the running Adam: a second instance hands the path over and exits (packaging/file-type.cjs).
const fileType = require('../../packaging/file-type.cjs');
let bookArgument = fileType.bookFileArgument(process.argv);
// macOS hands a double-clicked book over as an event instead, before or after Adam is ready.
app.on('open-file', (event, file) => {
  event.preventDefault();
  if (books) openBookArgument(file);
  else bookArgument = file;
});
// Where it is recorded that the user removed Adam's launcher and file type (file-type.cjs ensure).
const launcherDeclined = () => path.join(app.getPath('userData'), 'launcher-removed');
if (process.platform === 'win32') app.setAppUserModelId(require('../../packaging/release.json').appUserModelId);
// The real-app check runs on a display of its own where there is one to be had, however it was
// started (app/electron/check-display.cjs): this process only starts that one and ends with its result.
const checkDisplay = require('./check-display.cjs');
checkDisplay.reportExit();
if (process.argv.includes('--verify-workspace') && checkDisplay.available()) {
  checkDisplay.run(process.execPath, process.argv.slice(1)).then((code) => app.exit(code));
} else if (process.argv.includes('--verify-workspace') && process.platform === 'linux' &&
    !process.env.ADAM_CHECK_INSIDE && !process.env.ADAM_CHECK_VISIBLE) {
  console.error('The real-app check needs a private display. Install kwin_wayland or start it inside a dedicated virtual display.');
  app.exit(1);
} else if (process.argv.includes('--register-file-type') || process.argv.includes('--unregister-file-type')) {
  try {
    for (const line of fileType.register({ remove: process.argv.includes('--unregister-file-type'), appDir, packaged: fileType.isPackaged({ appDir }), declined: launcherDeclined() })) console.log(line);
    app.exit(0);
  } catch (error) { console.error(error.message); app.exit(1); }
} else if (!app.requestSingleInstanceLock({ bookFile: bookArgument })) app.exit(0);
else {
  app.on('second-instance', (_event, argv, cwd, data) => {
    const file = data?.bookFile ?? fileType.bookFileArgument(argv, cwd);
    if (file && books) openBookArgument(file);
    else if (file) bookArgument = file;
    if (window) {
      window.restore();
      window.focus();
    }
  });
  app.whenReady().then(launch).catch(fail);
}
function openBookArgument(file) {
  return books.call('book.openFile', { file }).catch((error) =>
    send('workspace:event', { type: 'book.error', payload: { message: 'Could not open ' + file + ': ' + error.message } }));
}
function fail(error) {
  console.error(error.stack || error);
  // Started from a desktop launcher there is no console: the reason is shown before Adam exits.
  if (!process.argv.some((arg) => arg.startsWith('--verify-'))) try { dialog.showErrorBox('Adam could not start', String(error?.message ?? error)); } catch {}
  app.exit(1);
}
function bind(name, fn) {
  ipcMain.handle(name, (event, ...args) => {
    if (
      !window ||
      window.isDestroyed() ||
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== origin
    )
      throw Error('Untrusted app frame');
    return fn(...args);
  });
}
function send(channel, event) {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed())
    window.webContents.send(channel, event);
}
async function launch() {
  const stateDir = app.getPath('userData');
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  // The process law (runtime/processes.cjs): every process tree Adam starts is guarded so that it
  // dies with its owner, and with Adam itself however it ends. Scopes a crashed run of this
  // Adam could not end are killed now (this state folder has one Adam at a time).
  const processes = require('../../runtime/processes.cjs');
  processes.configure({ prefix: require('node:crypto').createHash('sha256').update(stateDir).digest('hex').slice(0, 12) });
  processes.sweep();
  const settings = configuration(stateDir, {
    workspace: process.argv.find((a) => a.startsWith('--workspace='))?.slice(12),
  });
  // The library key: the folder's path as the platform compares paths (case-insensitive on
  // Windows, where settings.root is the native realpath's spelling). On Linux, the path itself.
  const workspaceKey = require('node:crypto')
    .createHash('sha256')
    .update(platform.pathKey(settings.root))
    .digest('hex')
    .slice(0, 24);
  // One library per project folder: the list of its book files. Everything else a book owns is
  // in its file; open books keep their runtime parts (sockets, materialised files, a protected
  // book's decrypted copy) in a memory-backed runtime folder. A runtime folder left by a crash is
  // wiped first: its book's sealed file has everything up to the last seal.
  const runtime = new Runtime(runtimeRoot({ stateDir }));
  runtimeDir = runtime.dir;
  for (const left of runtime.sweep())
    console.warn('Removed the runtime folder of a book that was open when Adam last stopped' + (left.decrypted ? ' (a protected book; its sealed file holds everything up to its last seal)' : '') + ': ' + left.folder);
  const library = new Library({ dir: path.join(stateDir, 'libraries', workspaceKey), runtime, appVersion: app.getVersion(),
    onSealError: (error) => send('workspace:event', { type: 'book.error', payload: { message: error.message } }) });
  if (!library.exists()) library.save();
  window = new BrowserWindow({
    width: 1150,
    height: 780,
    minWidth: 420,
    minHeight: 400,
    // No host decoration: Adam draws its own bar, which is also the drag handle.
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    show: false,
    title: 'Adam',
    icon: path.join(appDir, 'packaging', 'icons', process.platform === 'win32' ? 'adam.ico' : 'adam-256.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const wc = window.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (event) => event.preventDefault());
  wc.session.setPermissionRequestHandler((sender, permission, cb, details) =>
    cb(
      sender === wc &&
        wc.getURL() === origin &&
        permission === 'media' &&
        details.mediaTypes?.every((t) => t === 'audio'),
    ),
  );
  wc.session.setPermissionCheckHandler(
    (sender, permission, _origin, details) =>
      sender === wc &&
      wc.getURL() === origin &&
      permission === 'media' &&
      details.mediaType === 'audio',
  );
  // Wallet secrets are encrypted with the OS keyring where there is one.
  const keyring = safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
  const vault = safeStorage.isEncryptionAvailable() ? {
    protection: keyring ? 'os-keyring' : 'file-permissions',
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (data) => safeStorage.decryptString(Buffer.from(data, 'base64')),
  } : undefined;
  const { TerminalSessions } = await import('../../runtime/terminal.mjs');
  const sharedVoiceProfile = path.join(app.getPath('appData'), 'Adam Voice', 'codex-profile');
  const profile =
    process.env.ADAM_VOICE_PROFILE ||
    (fs.existsSync(sharedVoiceProfile) ? sharedVoiceProfile : path.join(stateDir, 'codex-profile'));
  const { Codex } = require('../../agents/voice/codex.cjs');
  // The books of this folder. Opening one makes its workspace; switching closes the running one
  // first (books-host.cjs, workspace.close) and has the window load its state again.
  let loaded = false;
  const checking = process.argv.some((arg) => arg.startsWith('--verify-'));
  // Linux: Adam's launcher entry, icon and file type for this user, written at the first start
  // and when they have changed (file-type.cjs ensure). Never by a check or a run on other state.
  if (!checking && !process.env.ADAM_STATE_DIR) {
    try { fileType.ensure({ appDir, packaged: fileType.isPackaged({ appDir }), declined: launcherDeclined() }); } catch (error) { console.error('Could not register Adam with the desktop: ' + error.message); }
  }
  // A check has no one to press Ok on an error dialog: an uncaught error is printed and fails it.
  if (checking) process.on('uncaughtException', (error) => { console.error('UNCAUGHT ' + (error?.stack ?? error)); process.exit(1); });
  // A failed check sets process.exitCode and quits; Electron would end with 0 regardless.
  if (checking) app.on('quit', () => { if (process.exitCode) process.exit(process.exitCode); });
  // The window's spell checker, set from each book's own settings (workspace-config.cjs). With no
  // language chosen it checks in the languages it started with: the system's. Chromium fetches a
  // language's dictionary the first time that language is used.
  // The talk key while another program has the keyboard, when the book asks for it (app/electron/global-talk.cjs).
  const globalTalk = require('./global-talk.cjs').createGlobalTalk({ globalShortcut: require('electron').globalShortcut,
    focused: () => Boolean(window && !window.isDestroyed() && window.isFocused()), send: (event) => send('workspace:event', event) });
  window.on('focus', () => globalTalk.focusChanged());
  window.on('blur', () => globalTalk.focusChanged());
  app.on('will-quit', () => globalTalk.close());
  const spelling = (() => {
    const own = () => window.webContents.session;
    let system = null;
    return {
      available: () => own().availableSpellCheckerLanguages,
      apply({ spellcheck, spellLanguages }) {
        const session = own();
        system ??= session.getSpellCheckerLanguages();
        const known = session.availableSpellCheckerLanguages;
        const wanted = spellLanguages.filter((code) => known.includes(code));
        session.setSpellCheckerEnabled(spellcheck !== false);
        session.setSpellCheckerLanguages(wanted.length ? wanted : system);
      },
    };
  })();
  books = new BooksHost({
    library, appVersion: app.getVersion(), vault: vault ?? require('../../wallet/wallet.cjs').PLAIN, defaultTitle: path.basename(settings.root) || 'Book 1',
    // Deletes a book's provider sessions where Codex (this profile) and Claude Code keep them, when
    // the book is protected or a protected book is deleted (provider-sessions.cjs).
    // A check never reaches the user's own Claude Code folder: its state folder stands in for it.
    sessionPurge: require('../../agents/providers/provider-sessions.cjs').createSessionPurge({ codexClient: () => new Codex(profile),
      ...(checking ? { claudeHome: path.join(stateDir, 'claude-config') } : {}) }),
    notify: (event) => send('workspace:event', event),
    beforeStop: async () => { voice?.stop(); closeSubscriptions(); },
    switched: async () => {
      if (!loaded || !window || window.isDestroyed()) return;
      await new Promise((resolve) => { window.webContents.once('did-finish-load', resolve); window.webContents.reload(); });
    },
    openWorkspace: async ({ db, session, entry }) => {
      // Each book's browser sessions archive their traffic in the book (its kept files).
      const browser = new Browsers(window, { files: bookFile.within(bookFile.files(db, { runtimeDir: session.filesDir }), 'browser-har/'),
        recordings: bookFile.documents(db).of('browser-recordings'), version: app.getVersion() });
      const workspace = await createWorkspace({
        book: { db, entry, filesDir: session.filesDir },
        runtimeDir: session.runtimeDir,
        books,
        settings,
        browser,
        send: (event) => send('workspace:event', event),
        // Checks type into the terminal, so they get a plain shell: a user's own shell may open with
        // a prompt of its own (a theme's setup wizard) that swallows what is typed.
        terminal: new TerminalSessions({ shell: platform.shell({ checking }) }),
        vault,
        codexClient: () => new Codex(profile),
        // The keys, the microphone and the talk key are the person's at this computer, the same in
        // every book (workspace-config.cjs INPUT): kept in the app's own folder.
        input: {
          read: () => { try { return JSON.parse(fs.readFileSync(path.join(stateDir, 'input-settings.json'), 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } },
          write: (values) => { const file = path.join(stateDir, 'input-settings.json'); fs.writeFileSync(file + '.tmp', JSON.stringify(values, null, 2), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); },
        },
        spelling,
        globalTalk,
        // Exports go where the user picks in a save dialog, offered in Documents, never the project.
        // Checks write theirs into the isolated state folder instead of asking.
        exporter: require('../../canvas/export/export-window.cjs').createExporter({
          window: () => window, app, dialog, BrowserWindow, session: require('electron').session,
          verifyDir: checking ? path.join(stateDir, 'verify-exports') : null,
        }),
        openUrl: (result) => shell.openExternal(require('../../agents/voice/codex.cjs').loginURL(result)),
        // Files or folders for the conversation's context. Only macOS has one picker for both;
        // elsewhere the caller asks for one kind.
        pickPaths: async ({ defaultPath, kind = 'any' }) => {
          const both = process.platform === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile'];
          const choice = await dialog.showOpenDialog(window, {
            title: 'Add to context', buttonLabel: 'Add to context', defaultPath,
            properties: [...(kind === 'directories' ? ['openDirectory'] : kind === 'files' ? ['openFile'] : both), 'multiSelections', 'showHiddenFiles'],
          });
          return choice.canceled ? [] : choice.filePaths;
        },
      });
      // What the voice can do, for access.report and Settings. Its file and command access is the
      // helper thread's sandbox: the workspace folder, writable, with no network and no prompts.
      const inWorkspace = { permitted: true, scope: settings.root, via: 'the helper\'s own shell and file tools' };
      workspace.describeVoice({
        tools: { ...voiceCommands },
        files: {
          read: { permitted: true, scope: 'any file your user account can read', via: inWorkspace.via },
          create: inWorkspace,
          edit: inWorkspace,
        },
        commands: { permitted: true, scope: 'run from ' + settings.root + '; writes are confined to it and to temporary folders', via: 'the helper\'s own shell, without approval prompts' },
        network: { permitted: false, why: 'The helper sandbox has no network. Use a browser panel or dispatch work that needs it.' },
      });
      voiceTools.splice(0, voiceTools.length, ...workspace.voiceTools(voiceCommands));
      return workspace;
    },
  });
  bind('spelling:learn', (word) => {
    if (typeof word !== 'string' || !word.trim() || word.length > 100 || /\s/.test(word.trim())) throw Error('Not a word');
    return window.webContents.session.addWordToSpellCheckerDictionary(word.trim());
  });
  // Renderer subscriptions: one MessageChannel each; the host's frames go straight to the port.
  const subscriptions = new Map();
  const closeSubscriptions = () => {
    for (const [id, entry] of subscriptions) { entry.unsubscribe(); entry.port.close(); subscriptions.delete(id); }
  };
  bind('subscription:open', (request) => {
    if (subscriptions.size >= 64) throw Error('Too many subscriptions');
    const id = crypto.randomUUID();
    const { port1, port2 } = new MessageChannelMain();
    // Registered before subscribing: the host sends the first frame (the snapshot of what is
    // there now) while it subscribes, and that frame must reach the port like every later one.
    const entry = { port: port1, unsubscribe: () => {} };
    subscriptions.set(id, entry);
    try {
      entry.unsubscribe = books.subscribe(request, (frame) => {
        if (subscriptions.has(id)) port1.postMessage(frame);
      });
    } catch (error) {
      subscriptions.delete(id);
      port1.close();
      throw error;
    }
    port1.on('close', () => { if (subscriptions.has(id)) { entry.unsubscribe(); subscriptions.delete(id); } });
    port1.start();
    window.webContents.postMessage('subscription:port', { id }, [port2]);
    return { id };
  });
  bind('subscription:close', (id) => {
    const entry = subscriptions.get(id);
    if (!entry) return { closed: false };
    entry.unsubscribe();
    entry.port.close();
    subscriptions.delete(id);
    return { closed: true };
  });
  bind('workspace:command', async (name, args) => {
    // A book file from anywhere, or a copy of this one: the user picks the file.
    if (name === 'book.openFile' && !args?.file) {
      const choice = await dialog.showOpenDialog(window, { title: 'Open a .librorum file', buttonLabel: 'Open book', properties: ['openFile'],
        defaultPath: app.getPath('documents'), filters: [{ name: 'Adam librorum', extensions: ['librorum'] }] });
      if (choice.canceled) return { cancelled: true };
      return books.call('book.openFile', { file: choice.filePaths[0] });
    }
    if (name === 'book.saveCopy' && !args?.file) {
      const choice = await dialog.showSaveDialog(window, { title: 'Save a copy of the book', buttonLabel: 'Save copy',
        defaultPath: path.join(app.getPath('documents'), platform.portableFileName(books.entry?.title ?? 'Book') + '.librorum'), filters: [{ name: 'Adam librorum', extensions: ['librorum'] }] });
      if (choice.canceled) return { cancelled: true };
      return books.call('book.saveCopy', { file: choice.filePath });
    }
    return books.call(name, args, { window: true });
  });
  // The voice's tool names and the operations they call (agents/voice/voice-tools.cjs).
  const voiceCommands = { ...require('../../agents/voice/voice-tools.cjs').VOICE_COMMANDS };
  // The voice's tools are the open workspace's; the list is refilled when a book opens, and a
  // call (which ends when the book closes) takes the list as it is when it starts.
  const voiceTools = [];
  const open = () => { if (!books.workspace) throw Error('The book is locked; unlock it from the footer first.'); return books.workspace; };
  // Who opens a call's session is the user's choice (voice/session.cjs): Codex on the ChatGPT
  // account, or Adam itself with the endpoint key of Settings, Accounts. What a call is given is
  // the same for both.
  const voiceNotify = (event) => send('voice:event', event);
  const voiceMemory = {
    record: (turn) => books.workspace?.voiceMemory.record(turn),
    recordCall: (entry) => books.workspace?.voiceMemory.recordCall?.(entry),
    event: (entry) => books.workspace?.voiceMemory.event?.(entry),
    briefing: (options) => books.workspace ? books.workspace.voiceMemory.briefing(options) : null,
  };
  const readVoiceSettings = () => { try { return JSON.parse(require('node:fs').readFileSync(path.join(stateDir, 'voice-settings.json'), 'utf8')); } catch { return {}; } };
  // A voice service Adam opens itself with a key (the OpenAI endpoint, xAI): the same coordination
  // as on the ChatGPT sign-in carries the call there (port/port-server.cjs). The voice talks and
  // hands over; the helpers act.
  const xaiKeyNow = () => process.env.XAI_API_KEY || books.workspace?.xaiKey() || '';
  const xaiUrlNow = () => (/^ws:\/\/127\.0\.0\.1:\d+\//.test(process.env.ADAM_XAI_URL ?? '') ? process.env.ADAM_XAI_URL : undefined);
  // The services the one voice coordination carries a call on besides the ChatGPT sign-in.
  const CARRIED = ['realtime', 'xai'];
  const coordinatedVoice = (id) => CARRIED.includes(id);
  const portServerNow = () => {
    const saved = readVoiceSettings();
    if (!coordinatedVoice(saved.session)) return null;
    const { PortServer } = require('../../agents/voice/port/port-server.cjs');
    const { PROVIDERS } = require('../../agents/voice/port/providers.cjs');
    const { REALTIME } = require('../../agents/voice/settings.cjs');
    const { XAI } = require('../../agents/voice/xai-settings.cjs');
    if (saved.session === 'xai') return new PortServer({ provider: PROVIDERS.xai, notify: voiceNotify, readSettings: readVoiceSettings, voices: XAI.voices,
      auth: async () => (xaiKeyNow() ? { headers: { Authorization: 'Bearer ' + xaiKeyNow() } } : null), transport: { get url() { return xaiUrlNow(); } },
      choose: (settings) => ({ voice: XAI.voices.includes(settings.xaiVoice) ? settings.xaiVoice : '' }) });
    return new PortServer({ provider: PROVIDERS.openai, notify: voiceNotify, readSettings: readVoiceSettings, voices: REALTIME.voices,
      auth: async () => { const found = books.workspace?.endpointAccess() ?? null; return found?.apiKey ? { headers: { Authorization: 'Bearer ' + found.apiKey }, baseUrl: found.baseUrl } : null; },
      choose: (settings) => ({ model: settings.realtimeModel || REALTIME.defaultModel, transcriptionModel: settings.transcriptionModel || REALTIME.defaultTranscription,
        voice: REALTIME.voices.includes(settings.realtimeVoice) ? settings.realtimeVoice : REALTIME.defaultVoice }) });
  };
  const readVoiceSession = () => {
    try { return JSON.parse(require('node:fs').readFileSync(path.join(stateDir, 'voice-settings.json'), 'utf8')).session ?? 'codex'; }
    catch { return 'codex'; }
  };
  const startsWithBook = (ownBind) => (name, fn) => ownBind(name, name === 'start' ? (...args) => { open(); return fn(...args); } : fn);
  // Thinking on the Models route "Thinking in a call": a run there with the helpers' tools,
  // continuing the run of the turn before so the route keeps the conversation.
  // onRun(runId): the run as soon as it exists, for a call that tells it on its own session.
  // record, base: the call's record, which only grows, and whose it is; the request adds what is new.
  const thinkOnRoute = async ({ request, opening = '', id, signal, continues, onRun, record = null, base = null, coordinator = null }) => {
    const book = open();
    const view = book.currentVoiceView();
    if (base || record?.length) book.callContext.set(id, { record, base, coordinator });
    const watch = (run) => { if (typeof run?.commandId === 'string' && (run.commandId === 'work-' + id || run.commandId === 'work-' + id + '-fresh')) try { onRun(run.runId); } catch {} };
    if (onRun) book.agents.on('added', watch);
    try {
      // A run cut off a moment ago may still be ending: it is waited for briefly, then continued.
      const attempt = async (left) => book.coordinate(request, id, signal, undefined, continues ?? undefined, 'assistant', undefined, view).catch(async (error) => {
        if (!continues || left <= 0 || signal?.aborted || !/is still/.test(String(error?.message))) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return attempt(left - 1);
      });
      const run = await attempt(15).catch((error) => {
        // The run before cannot be continued (still ending, or gone): start afresh, with the
        // opening the new conversation has not read.
        if (!continues || !/already continued|is still|not found/.test(String(error?.message))) throw error;
        if (book.callContext.has(id)) book.callContext.set(id + '-fresh', book.callContext.get(id));
        return book.coordinate(opening && !request.startsWith(opening) ? opening + '\n\n' + request : request, id + '-fresh', signal, undefined, undefined, 'assistant', undefined, view);
      });
      if (coordinator && !run.tools.some(tool => tool.success && ['sessions.dispatch', 'sessions.fork', 'sessions.steer', 'sessions.stop', 'sessions.delete', 'call.pass', 'call.report'].includes(tool.toolName)))
        throw Error('The coordinator ended without recording a decision. Its inbox is still pending.');
      return { text: run.output, runId: run.runId };
    } finally { if (onRun) book.agents.off('added', watch); book.callContext.delete(id); book.callContext.delete(id + '-fresh'); }
  };
  // A call is a session of the book's AHP host, beside the runs that work for it.
  const callSessions = () => {
    const agents = books.workspace?.agents;
    if (!agents) return null;
    return { open: (call) => agents.openCall(call), act: (runId, action, options) => agents.callAct(runId, action, options),
      link: (runId, child) => agents.callLink(runId, child), close: (runId) => agents.closeCall(runId),
      on: (fn) => { agents.on('action', fn); return () => agents.off('action', fn); } };
  };
  const codexVoice = (ownBind) => createCodexBackend({
    onUserTurn: () => books.workspace?.captureVoiceView(),
    userData: stateDir,
    assistantRoute: () => books.workspace?.thinkingRoute() ?? null,
    think: (turn) => thinkOnRoute(turn),
    // The request filter (Settings, Coordination): does what the user said ask for something?
    gate: (ask) => books.workspace?.requestGate(ask) ?? null,
    sessions: callSessions,
    coordinatorInbox: (key, temporary) => open().orchestration.open(key, temporary),
    profile,
    workspaceRoot: settings.root,
    workspaceTools: voiceTools,
    callWorkspaceTool: (name, args) => {
      if (!Object.hasOwn(voiceCommands, name)) throw Error('Unknown operation ' + name);
      return open().callAsVoice(voiceCommands[name], args);
    },
    observeCommand: (event) => books.workspace?.observeVoiceCommand(event),
    steer: (runId, text) => books.workspace?.agents.steer(runId, text) === true,
    memory: {
      record: (turn) => books.workspace?.voiceMemory.record(turn),
      event: (entry) => books.workspace?.voiceMemory.event?.(entry),
      seed: (items, chars) => books.workspace ? books.workspace.voiceMemory.seed(items, chars) : [],
      briefing: (options) => books.workspace ? books.workspace.voiceMemory.briefing(options) : null,
      helperThread: () => books.workspace?.voiceMemory.helperThread() ?? null,
      saveHelperThread: (record) => books.workspace?.voiceMemory.saveHelperThread(record),
      protected: () => books.workspace?.voiceMemory.protected() ?? true,
    },
    metrics: { record: (sample) => books.workspace?.cacheMetrics.record(sample) },
    contextBriefing: () => books.workspace?.contextBriefing() ?? '',
    // Checks drive the call themselves.
    autoStart: !process.argv.some((arg) => arg.startsWith('--verify-')),
    // A locked book has no workspace for a call to work in.
    bind: startsWithBook(ownBind),
    attachVoice: (relay) => books.workspace?.attachVoice(relay),
    openExternal: (url) => shell.openExternal(url),
    notify: voiceNotify,
    portServer: portServerNow,
    settingsExtra: () => { const { XAI } = require('../../agents/voice/xai-settings.cjs');
      return { xai: { voices: XAI.voices, defaultAgent: XAI.defaultAgent, keyName: XAI.keyName, keyUse: XAI.keyUse,
        keyFrom: process.env.XAI_API_KEY ? 'environment' : books.workspace?.xaiKey() ? 'wallet' : null } }; },
    carrier: () => { const saved = readVoiceSettings(); return coordinatedVoice(saved.session) ? saved.session : ''; },
  });
  const pipelineVoice = (ownBind) => createPipelineBackend({
    onUserTurn: () => books.workspace?.captureVoiceView(),
    userData: stateDir,
    bind: startsWithBook(ownBind),
    notify: voiceNotify,
    access: () => books.workspace?.endpointAccess() ?? null,
    think: thinkOnRoute,
    memory: voiceMemory,
    contextBriefing: () => books.workspace?.contextBriefing() ?? '',
    attachVoice: (relay) => books.workspace?.attachVoice(relay),
  });
  voice = createVoiceBackend({ bind, adapters: { codex: codexVoice, pipeline: pipelineVoice }, readSession: readVoiceSession, carried: CARRIED });
  await books.start(bookArgument);
  wc.on('render-process-gone', () => voice.stop());
  wc.on('did-start-navigation', (_event, _url, inPage, main) => {
    if (main && !inPage) { voice.stop(); closeSubscriptions(); }
  });
  protocol.handle(widgetFrame.SCHEME, async (request) => {
    // A locked book has no widgets to serve.
    const workspace = books.workspace;
    if (!workspace) return new Response('The book is locked', { status: 404 });
    const { status, body, headers } = widgetFrame.serve(request.url, () => workspace.canvas(), workspace.libraries, workspace.theme);
    return new Response(body, { status, headers });
  });
  const toggleMaximize = () => (window.isMaximized() ? window.unmaximize() : window.maximize());
  // Menu commands copy through the host, so they do not depend on the page's clipboard permission.
  bind('clipboard:write', (text) => { clipboard.writeText(String(text ?? '').slice(0, 2_000_000)); return true; });
  bind('window:close', () => window.close());
  bind('window:toggleMaximize', toggleMaximize);
  await window.loadFile(page);
  loaded = true;
  // Maximized, not fullscreen; restoring gives the size set above.
  window.maximize();
  window.show();
  if (process.argv.includes('--verify-workspace')) {
    // The checks hold the open workspace through this: whichever book is open when they ask.
    const workspace = new Proxy({}, { get: (_target, key) => {
      if (key === 'call') return (name, args) => books.call(name, args);
      if (key === 'books') return books;
      const open = books.workspace;
      const value = open?.[key];
      return typeof value === 'function' ? value.bind(open) : value;
    } });
    const browser = new Proxy({}, { get: (_target, key) => {
      const open = books.workspace?.browser;
      const value = open?.[key];
      return typeof value === 'function' ? value.bind(open) : value;
    } });
    try {
      const { verify } = require('../../test/electron-check.cjs');
      await verify({
        window,
        workspace,
        browser,
        app,
        stateDir,
        model: process.argv.includes('--verify-model'),
      });
      console.log('PASS ' + (bundled ? 'packaged' : 'development') + ' workspace checks');
      app.quit();
    } catch (e) {
      console.error(e.stack || e);
      process.exitCode = 1;
      app.quit();
    }
  }
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', (event) => {
  if (!books) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  async function finish() {
    await Promise.resolve(voice?.close()).catch(console.error);
    await require('./quit-recovery.cjs').saveBeforeQuit(books, dialog);
    try { fs.rmdirSync(runtimeDir); } catch {}
    app.exit(process.exitCode || 0);
  }
  finish().catch(error => { quitting = false; console.error(error); });
});
