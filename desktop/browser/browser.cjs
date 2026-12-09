const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { WebContentsView, session } = require('electron');
const { setTimeout: delay } = require('node:timers/promises');
const { Recorder } = require('./browser-devtools.cjs');
const { browserUse } = require('../wallet/wallet.cjs');
const { createRecordings, inspect: inspectRecording } = require('./browser-recordings.cjs');
const { within } = require('../books/librorum-file.cjs');

const PRELOAD = path.join(__dirname, 'browser-preload.cjs');
const LIMITS = { secrets: 64, value: 8192, pendingUserMs: 10 * 60 * 1000 };
const HIDDEN = { x: 0, y: 0, width: 0, height: 0 };

// Runs in the page: fill a saved login or token into the sign-in form that is showing.
function fillCredential(username, secret, kind, submit) {
  const visible = (el) => el.offsetParent !== null && !el.disabled && !el.readOnly;
  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const password = [...document.querySelectorAll('input[type=password]')].find(visible);
  const filled = [];
  let anchor = password;
  if (kind === 'login') {
    const scope = password?.form ?? document;
    const user = [...scope.querySelectorAll('input[type=email],input[type=text],input[autocomplete=username],input:not([type])')]
      .filter(visible).find((el) => !password || (el.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (user && username) { set(user, username); filled.push('username'); anchor ??= user; }
    if (password) { set(password, secret); filled.push('password'); }
  } else {
    const active = document.activeElement?.tagName === 'INPUT' && visible(document.activeElement) ? document.activeElement : null;
    anchor = password ?? active;
    if (anchor) { set(anchor, secret); filled.push('token'); }
  }
  let submitted = false;
  if (submit && filled.length && anchor?.form) {
    if (anchor.form.requestSubmit) anchor.form.requestSubmit(); else anchor.form.submit();
    submitted = true;
  }
  return { filled, submitted, passwordField: Boolean(password) };
}

class Browsers {
  // files: where each session's HTTP Archive is kept up to date (the book's kept files, under
  // browser-har/; handed to agents as a real file materialised in the book's runtime folder), and
  // recordings: the index of workflow recordings (a document of the book). wallet: set by the workspace.
  // notify: workspace events for the renderer. placeKept: place a recording's temporary browser
  // on the canvas if the user asks to keep using it.
  constructor(window, { files = null, recordings = null, version = '0' } = {}) {
    this.window = window;
    this.views = new Map();
    this.files = files;
    this.version = version;
    this.wallet = null;
    this.notify = () => {};
    this.placeKept = null;
    this.activeRecording = null;
    this.stopping = null;
    this.recordings = files ? createRecordings({ files: within(files, 'recordings/'), doc: recordings }) : null;
  }
  // Developer tools are part of every session: the page's debugging protocol is recorded from
  // the first request. If it cannot be attached the session still works and says why.
  record(sessionId, view) {
    const record = this.views.get(sessionId);
    // Everything typed into a sign-in form of this session, and every value the wallet holds, is
    // redacted from what the session's developer tools and archives show.
    record.secrets = new Set();
    const recorder = new Recorder({ redact: (text) => (this.wallet ? this.wallet.redact(text) : text),
      secrets: () => [...record.secrets, ...(this.wallet?.knownValues?.() ?? [])], onChange: () => this.scheduleHar(sessionId) });
    record.recorder = recorder;
    const dbg = view.webContents.debugger;
    try {
      dbg.attach('1.3');
      dbg.on('message', (_event, method, params) => recorder.onEvent(method, params, (requestId) => dbg.sendCommand('Network.getResponseBody', { requestId })));
      dbg.on('detach', (_event, reason) => { recorder.recording = false; recorder.stopped = 'Recording stopped: ' + reason; });
      for (const domain of ['Network', 'Runtime', 'Log']) dbg.sendCommand(domain + '.enable').catch(() => {});
    } catch (error) {
      recorder.recording = false;
      recorder.stopped = 'Recording unavailable: ' + error.message;
    }
  }
  harPath(sessionId) { return this.files?.exists(sessionId + '.har') ? this.files.materialise(sessionId + '.har') : null; }
  scheduleHar(sessionId) {
    const record = this.views.get(sessionId);
    if (!record || !this.files || record.harTimer) return;
    record.harTimer = setTimeout(() => { record.harTimer = null; this.writeHar(sessionId); }, 3000);
    record.harTimer.unref?.();
  }
  writeHar(sessionId) {
    const record = this.views.get(sessionId);
    if (!record?.recorder || !this.files) return null;
    const text = record.recorder.har(this.version);
    this.files.write(sessionId + '.har', text);
    if (record.workflow) this.writeRecording(record);
    return { path: this.files.materialise(sessionId + '.har'), bytes: Buffer.byteLength(text), entries: record.recorder.entries().length };
  }
  writeRecording(record, to = Infinity) {
    const item = record.workflow;
    return this.recordings.write(item, record.recorder.har(this.version, { from: item.from ?? 0, to, comment: 'Adam workflow recording: ' + item.name }));
  }
  changed(record) {
    const recording = record.workflow && {
      ...this.recordings.describe(record.workflow.id),
      url: record.view.webContents.getURL() || record.workflow.url,
    };
    this.notify({ type: 'browser.recording.changed', payload: { sessionId: record.sessionId, ...(recording && { recording }) } });
  }

  // ----- workflow recordings
  // Start recording a workflow: on a browser session that is open (sessionId), or in a browser
  // opened for it (url) that closes again when the recording stops, unless the user keeps it.
  async startRecording({ name, sessionId, url }, signal) {
    if (!this.recordings) throw Error('browser.record: no archive folder is configured for this workspace');
    if (Boolean(sessionId) === Boolean(url)) throw Error('browser.record: give either sessionId (record in an open browser) or url (open a browser for the recording)');
    if (this.activeRecording) throw Error('Stop the recording “' + this.activeRecording.workflow.name + '” first');
    if (sessionId) {
      const record = this.session(sessionId);
      const item = this.recordings.create({ name, sessionId, temporary: false });
      this.beginRecording(record, item, record.recorder.sequence);
      return this.recordings.describe(item.id);
    }
    const address = new URL(url);
    if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password)
      throw Error('browser.record: url must be an HTTP or HTTPS address');
    const item = this.recordings.create({ name, url: address.href, temporary: true });
    try {
      await this.open('local-owner', { url: address.href }, signal, item);
    } catch (error) {
      if (item.status !== 'stopped')
        this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), note: error.message });
      throw error;
    }
    return this.recordings.describe(item.id);
  }

  beginRecording(record, item, from) {
    record.workflow = this.recordings.update(item, { status: 'recording', sessionId: record.sessionId, from });
    try { this.writeRecording(record); }
    catch (error) {
      record.workflow = null;
      this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), note: error.message });
      throw error;
    }
    this.activeRecording = record;
    for (const candidate of this.views.values()) candidate.view.setVisible(false);
    this.changed(record);
  }

  releaseRecording(record) {
    if (!record || this.activeRecording !== record) return;
    this.activeRecording = null;
    if (this.window.isDestroyed()) return;
    for (const candidate of this.views.values()) this.showBounds(candidate, candidate.bounds ?? HIDDEN);
    this.window.webContents.focus();
  }

  stopRecording(reference, { keep = false } = {}) {
    if (!this.recordings) throw Error('browser.stopRecording: no recordings in this workspace');
    const item = this.recordings.get(reference);
    if (this.stopping?.item === item) return this.stopping.result;
    if (item.status === 'stopped') throw Error('browser.stopRecording: recording ' + item.name + ' is not running. Use browser.recordings.');
    const result = this.finishRecording(item, keep).finally(() => {
      if (this.stopping?.item === item) this.stopping = null;
    });
    this.stopping = { item, result };
    return result;
  }

  async finishRecording(item, keep) {
    const record = this.activeRecording;
    let written = null;
    if (record?.workflow === item) {
      const to = record.recorder.sequence;
      await delay(400);                    // response bodies still being fetched
      if (record.workflow === item) {
        written = this.writeRecording(record, to);
        if (item.temporary && (item.kept || keep) && !record.panelId && this.placeKept) {
          const url = record.view.webContents.getURL() || item.url;
          try { record.panelId = await this.placeKept({ sessionId: record.sessionId, url }); }
          catch (error) { this.recordings.update(item, { note: 'The browser could not be placed: ' + error.message }); }
        }
        record.workflow = null;
      }
    }
    if (item.status !== 'stopped')
      this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), ...(keep ? { kept: true } : {}) });
    this.releaseRecording(record);
    let closed = false;
    if (item.temporary && !item.kept && record && this.views.has(item.sessionId))
      closed = this.close(record.owner, item.sessionId);
    this.changed({ sessionId: item.sessionId });
    return { ...this.recordings.describe(item.id), ...(written ? { bytes: written.bytes } : {}), browserClosed: closed,
      next: 'Study it with browser.recording, then api.workflows { recording: "' + item.name + '" } for the calls behind it, api.saveContract and program.save.' };
  }
  keepRecordingBrowser(reference) {
    const item = this.recordings.get(reference);
    this.recordings.update(item, { kept: true });
    const record = [...this.views.values()].find((candidate) => candidate.workflow === item);
    this.changed(record ?? { sessionId: item.sessionId });
    return this.recordings.describe(item.id);
  }
  listRecordings() { return this.recordings ? this.recordings.list() : []; }
  inspectRecording(reference, options) {
    if (!this.recordings) throw Error('browser.recording: no recordings in this workspace');
    const record = [...this.views.values()].find((candidate) => candidate.workflow && (candidate.workflow.id === reference || candidate.workflow.name.toLowerCase() === String(reference).toLowerCase()));
    if (record) this.writeRecording(record);
    return inspectRecording(this.recordings, reference, options);
  }
  // A recording's requests, redacted, as the API tools read them.
  recordingEntries(reference) {
    this.inspectRecording(reference, { limit: 1 });
    return this.recordings.entries(this.recordings.get(reference));
  }

  // ----- sign-in seen in the page (from the preload, browser-preload.cjs)
  onSignIn(sessionId, event, data) {
    const record = this.views.get(sessionId);
    if (!record || !data || typeof data !== 'object') return;
    const text = (value, max = LIMITS.value) => (typeof value === 'string' && value.length <= max ? value : '');
    const fields = Object.fromEntries(Object.entries(data.fields && typeof data.fields === 'object' ? data.fields : {}).slice(0, 8)
      .map(([key, value]) => [String(key).slice(0, 60), text(value, 400)]).filter(([, value]) => value));
    const found = { kind: text(data.kind, 20), username: text(data.username, 200).trim(), password: text(data.password), otp: text(data.otp, 40).trim() };
    // Whatever was typed is redacted from this session's traffic, whether or not it is saved.
    for (const value of [found.username, found.password, found.otp, ...Object.values(fields)]) {
      if (value && record.secrets.size < LIMITS.secrets) record.secrets.add(value);
    }
    let origin;
    try { origin = new URL(event?.senderFrame?.url || record.view.webContents.getURL()).origin; } catch { return; }
    if (!/^https?:/.test(origin)) return;
    if (found.kind === 'username') { record.pendingUser = { origin, username: found.username, at: Date.now() }; return; }
    if (found.kind !== 'password' || !found.password || !this.wallet) return;
    const pending = record.pendingUser?.origin === origin && Date.now() - record.pendingUser.at < LIMITS.pendingUserMs ? record.pendingUser.username : '';
    let result;
    try { result = this.wallet.captureLogin({ origin, username: found.username || pending, password: found.password, fields }); }
    catch (error) { result = { saved: false, reason: error.message }; }
    if (result.saved) this.notify({ type: 'browser.login.saved', payload: { sessionId, name: result.name, site: origin, updated: Boolean(result.updated) } });
    else if (!result.unchanged && this.wallet.options?.().saveLogins) this.notify({ type: 'browser.login.skipped', payload: { sessionId, site: origin, reason: result.reason } });
  }
  // Reading a session's page and developer tools is open to any agent of this workspace.
  session(id) {
    const record = this.views.get(id);
    if (!record) throw Error('Unknown browser session ' + id + '. Use browser.sessions to list the open ones.');
    return record;
  }
  sessions() {
    return [...this.views].map(([sessionId, { view, recorder, workflow }]) => ({
      sessionId, url: view.webContents.getURL(), title: view.webContents.getTitle(),
      recording: recorder?.recording ?? false, ...(recorder?.stopped ? { note: recorder.stopped } : {}),
      requests: recorder?.entries().length ?? 0, consoleMessages: recorder?.messages.length ?? 0, har: this.harPath(sessionId),
      ...(workflow ? { workflow: { recordingId: workflow.id, name: workflow.name, requests: [...recorder.requests.values()].filter((entry) => entry.index > (workflow.from ?? 0)).length,
        temporary: workflow.temporary, kept: Boolean(workflow.kept) } } : {}),
    }));
  }
  page(id) { return this.inspect(this.session(id).owner, id); }
  console(id, options) { return this.session(id).recorder.console(options); }
  network(id, options) { return this.session(id).recorder.network(options); }
  request(id, requestId) { return this.session(id).recorder.request(requestId); }
  har(id) {
    this.session(id);
    const written = this.writeHar(id);
    if (!written) throw Error('browser.har: no archive folder is configured for this workspace');
    return written;
  }
  recorder(id) { return this.session(id).recorder; }
  // Sign in with a saved credential. The wallet releases it only for the page's own origin.
  async signIn(id, { credential, submit = false }) {
    const { view } = this.session(id);
    if (!this.wallet) throw Error('browser.signIn: the Secrets Wallet is unavailable');
    const use = browserUse(view.webContents.getURL());
    const { name, kind, username, secret } = this.wallet.use(credential, use);
    const result = await view.webContents.executeJavaScript(
      '(' + fillCredential.toString() + ')(' + [username, secret, kind, Boolean(submit)].map((value) => JSON.stringify(value)).join(',') + ')', true);
    if (!result.filled.length) throw Error('browser.signIn: no sign-in field was found on ' + use.slice(8) + ' for credential ' + name);
    return { credential: name, origin: use.slice(8), ...result };
  }
  credentialsFor(id) {
    const { view } = this.session(id);
    if (!this.wallet) return [];
    try { return this.wallet.allowedFor(browserUse(view.webContents.getURL())).map(({ name, kind, username }) => ({ name, kind, ...(username ? { username } : {}) })); }
    catch { return []; }
  }
  resolve(owner, id) {
    const record = this.views.get(id);
    if (!record || record.owner !== owner) throw Error('Browser session is unavailable');
    return record.view;
  }
  bounds(owner, { sessionId, bounds }) {
    this.resolve(owner, sessionId);
    this.validateBounds(bounds);
    const record = this.session(sessionId);
    record.bounds = bounds;
    if (!this.activeRecording) this.showBounds(record, bounds);
  }

  recordingBounds({ sessionId, bounds }) {
    const record = this.activeRecording;
    if (record?.sessionId !== sessionId) return false;
    this.validateBounds(bounds);
    this.showBounds(record, bounds);
    return true;
  }

  recordingNavigate({ sessionId, url }, signal) {
    const record = this.activeRecording;
    if (record?.sessionId !== sessionId) throw Error('The recording browser is unavailable');
    return this.navigate(record.owner, { sessionId, url }, signal);
  }

  validateBounds(bounds) {
    if (!bounds || !['x', 'y', 'width', 'height'].every((k) => Number.isFinite(bounds[k])))
      throw Error('Invalid browser placement');
  }

  showBounds({ view }, bounds) {
    // The bounds come in the page's own pixels; the view is placed in the window's, which differ
    // by the page's zoom. The window knows its zoom; the page can only guess it.
    const zoom = this.window.webContents.getZoomFactor() || 1;
    view.setBounds(
      Object.fromEntries(
        Object.entries(bounds)
          .filter(([k]) => ['x', 'y', 'width', 'height'].includes(k))
          .map(([k, v]) => [k, Math.max(0, Math.round(v * zoom))]),
      ),
    );
    view.setVisible(bounds.width > 0 && bounds.height > 0);
  }
  // signal: stops the page load when the call that asked for it is cancelled.
  // panelId: the canvas panel the browser is shown in, when it has one.
  async open(owner, { sessionId, url, bounds, panelId }, signal, workflow) {
    const u = new URL(url);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
      throw Error('Enter an HTTP or HTTPS address');
    const created = !sessionId;
    if (!sessionId) {
      sessionId = randomUUID();
      const partition = session.fromPartition('adam-browser-' + sessionId);
      partition.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
      partition.setPermissionCheckHandler(() => false);
      const view = new WebContentsView({
        webPreferences: {
          session: partition,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webviewTag: false,
          preload: PRELOAD,
        },
      });
      view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      const restrict = (event, details) => {
        if (!/^https?:/.test(typeof details === 'string' ? details : details.url))
          event.preventDefault();
      };
      view.webContents.on('will-navigate', restrict);
      view.webContents.on('will-redirect', restrict);
      // An in-memory partition of its own (no "persist:" prefix): its cookies and cache are never
      // written to the app's profile, and are cleared when the session closes, so nothing of one
      // book's browsing is left for the next book to find.
      this.views.set(sessionId, { owner, view, sessionId, partition, ...(panelId ? { panelId } : {}) });
      this.record(sessionId, view);
      const id = sessionId;
      view.webContents.ipc.on('adam-browser:sign-in', (event, data) => {
        if (event.senderFrame && event.senderFrame !== view.webContents.mainFrame) return;
        this.onSignIn(id, event, data);
      });
      view.webContents.on('context-menu', (_event, params) => {
        if (this.activeRecording?.sessionId !== id)
          this.notify({ type: 'browser.contextmenu', payload: { sessionId: id, x: params.x, y: params.y, zoom: this.window.webContents.getZoomFactor() || 1 } });
      });
      this.window.contentView.addChildView(view);
      this.showBounds(this.session(id), HIDDEN);
      if (workflow) {
        try { this.beginRecording(this.session(id), workflow, 0); }
        catch (error) { this.close(owner, id); throw error; }
      }
    }
    const view = this.resolve(owner, sessionId);
    if (bounds) this.bounds(owner, { sessionId, bounds });
    const stop = () => { try { view.webContents.stop(); } catch {} };
    signal?.addEventListener('abort', stop, { once: true });
    // The session is the caller's from here on, whatever becomes of the load: its panel shows the
    // page, or Chromium's own page for the failure, and can be sent somewhere else. A load that was
    // given up for another (a site that sends www-less addresses on, as many do) is no failure.
    let failed;
    try { await view.webContents.loadURL(u.href); }
    catch (error) { if (error.code !== 'ERR_ABORTED' && error.errno !== -3) failed = error.message; }
    finally { signal?.removeEventListener('abort', stop); }
    if (signal?.aborted) { if (created) try { this.close(owner, sessionId); } catch {} throw signal.reason ?? Error('The browser was not opened: the call was cancelled'); }
    return { sessionId, url: view.webContents.getURL() || u.href, ...(failed ? { failed } : {}) };
  }
  list(owner) {
    return [...this.views]
      .filter(([, record]) => record.owner === owner)
      .map(([sessionId, { view }]) => ({
        sessionId,
        viewId: sessionId,
        url: view.webContents.getURL(),
        title: view.webContents.getTitle(),
      }));
  }
  async navigate(owner, { sessionId, url }, signal) {
    this.resolve(owner, sessionId);
    return this.open(owner, { sessionId, url }, signal);
  }
  inspectElement(owner, { sessionId, selector }) {
    if (typeof selector !== 'string' || !selector || selector.length > 512)
      throw Error('Invalid selector');
    const expression =
      '(' +
      function inspect(selector) {
        const el = document.querySelector(selector);
        if (!el) return null;
        const style = getComputedStyle(el),
          bounds = el.getBoundingClientRect();
        return {
          tag: el.tagName,
          text: el.innerText?.slice(0, 2000),
          display: style.display,
          color: style.color,
          box: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height },
        };
      }.toString() +
      ')(' +
      JSON.stringify(selector) +
      ')';
    return this.resolve(owner, sessionId).webContents.executeJavaScript(expression);
  }
  inspect(owner, id) {
    const wc = this.resolve(owner, id).webContents;
    return wc.executeJavaScript(
      '({url:location.href,title:document.title,text:document.body.innerText.slice(0,12000),headings:[...document.querySelectorAll("h1,h2,h3")].slice(0,40).map(e=>e.textContent.slice(0,200))})',
    );
  }
  devtools(owner, id) {
    this.resolve(owner, id).webContents.openDevTools({ mode: 'detach' });
    return true;
  }
  close(owner, id) {
    // A browser a recording closed itself is already gone when its panel follows.
    if (!this.views.has(id)) return false;
    const view = this.resolve(owner, id);
    const record = this.views.get(id);
    // The archive on disk is final once the session closes, and so is a recording running in it.
    clearTimeout(record.harTimer);
    try { this.writeHar(id); } catch {}
    if (record.workflow) {
      const item = record.workflow;
      record.workflow = null;
      this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), note: 'Stopped when its browser was closed' });
    }
    try { if (view.webContents.debugger.isAttached()) view.webContents.debugger.detach(); } catch {}
    this.window.contentView.removeChildView(view);
    view.webContents.close();
    this.views.delete(id);
    if (this.activeRecording === record) {
      this.releaseRecording(record);
      this.changed({ sessionId: id });
    }
    record.partition?.clearStorageData().catch(() => {});
    record.partition?.clearCache().catch(() => {});
    return true;
  }
  // The book closes: every session goes, its archive written to the book first.
  dispose() {
    for (const [id, { owner }] of this.views) { try { this.close(owner, id); } catch {} }
    this.files = null;
  }
}
module.exports = { Browsers };
