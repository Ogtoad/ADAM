const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { WebContentsView, session } = require('electron');
const { setTimeout: delay } = require('node:timers/promises');
const { Recorder, MARK, redactJson, redactKnown } = require('./browser-devtools.cjs');

// The elements a selector finds in a page, as browser.dom gives them: tag, attributes (a password
// field's value never), text, outer HTML (cut), box on the page and the computed styles asked for.
const DOM_SCRIPT = String(({ selector, limit, html, styles }) => {
  const all = [...document.querySelectorAll(selector)];
  const secret = (el, name) => name === 'value' && (el.type === 'password' || el.type === 'hidden');
  return { url: location.href, count: all.length, elements: all.slice(0, limit).map((el) => {
    const r = el.getBoundingClientRect();
    const style = styles.length ? getComputedStyle(el) : null;
    return {
      tag: el.tagName.toLowerCase(),
      attributes: Object.fromEntries([...el.attributes].map((a) => [a.name, secret(el, a.name) ? '[redacted]' : a.value.slice(0, 1000)])),
      text: String(el.innerText ?? el.textContent ?? '').slice(0, 2000),
      html: el.outerHTML.slice(0, html),
      box: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
      ...(style ? { styles: Object.fromEntries(styles.map((name) => [name, style.getPropertyValue(name)])) } : {}),
      ...(el.matches('input, textarea, select') && !['password', 'hidden'].includes(el.type) ? { value: String(el.value).slice(0, 1000) } : {}),
    };
  }) };
});
const STORAGE_SCRIPT = `(() => {
  const read = (store) => { const out = {}; try { for (let i = 0; i < store.length; i++) { const key = store.key(i); out[key] = String(store.getItem(key)).slice(0, 4000); } } catch {} return out; };
  return { origin: location.origin, localStorage: read(localStorage), sessionStorage: read(sessionStorage) };
})()`;
const EVALUATE_LIMIT = 64 * 1024;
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
  if (kind === 'account' || kind === 'login') {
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
    // The overlay: the browser a recording is shown in, over the window. It has tabs, each a
    // session of its own, and every tab's traffic goes into the one recording. activeRecording is
    // the tab showing; tabs all of them, in order; overlayBounds where the overlay shows a tab.
    this.activeRecording = null;
    this.tabs = [];
    this.overlayBounds = null;
    // The traffic of the tabs closed while their recording runs, by recording.
    this.closedTabs = new Map();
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
  // The sessions recording into one recording: the overlay's tabs, or the one session recorded.
  tabsOf(item) { return [...this.views.values()].filter((candidate) => candidate.workflow === item); }
  // A tab's part of a recording: its traffic from when it joined (from) up to `to`.
  tabArchive(tab, item, to = Infinity) {
    return tab.recorder.har(this.version, { from: tab.from ?? item.from ?? 0, to, comment: 'Adam workflow recording: ' + item.name });
  }
  // The recording's archive as it stands: one session's as it is, several tabs' (open and closed)
  // in one, in the order the requests were made. `to`: where to stop, for the tab given or (a Map)
  // for each tab.
  writeRecording(record, to = Infinity) {
    const item = record.workflow;
    const tabs = this.tabsOf(item);
    const closed = this.closedTabs.get(item) ?? [];
    const end = (tab) => (to instanceof Map ? to.get(tab) ?? Infinity : tab === record ? to : Infinity);
    if (tabs.length <= 1 && !closed.length) return this.recordings.write(item, this.tabArchive(record, item, end(record)));
    const archive = JSON.parse(this.tabArchive(tabs[0] ?? record, item, end(tabs[0] ?? record)));
    archive.log.entries = [...closed, ...tabs.flatMap((tab) => JSON.parse(this.tabArchive(tab, item, end(tab))).log.entries)]
      .sort((a, b) => String(a.startedDateTime).localeCompare(String(b.startedDateTime)));
    return this.recordings.write(item, JSON.stringify(archive, null, 1));
  }
  changed(record) {
    const tabs = record.workflow && this.tabs.includes(record) ? this.tabs : [];
    const recording = record.workflow && {
      ...this.recordings.describe(record.workflow.id),
      // The tab showing, and the tabs the overlay has.
      sessionId: record.sessionId,
      url: record.view.webContents.getURL() || record.workflow.url,
      ...(tabs.length ? {
        tabs: tabs.map((tab) => ({ sessionId: tab.sessionId, url: tab.view.webContents.getURL(), title: tab.view.webContents.getTitle(), current: tab === record })),
        // A tab opened for the recording can be kept on the page when it stops.
        temporary: tabs.some((tab) => this.temporary(tab)),
      } : {}),
    };
    this.notify({ type: 'browser.recording.changed', payload: { sessionId: record.sessionId, ...(recording && { recording }) } });
  }
  // A tab that was opened for its recording, and closes with it unless it is kept.
  temporary(tab) { return Boolean(tab.tab || (tab.workflow?.temporary && tab === this.tabs[0])); }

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
    record.from = from;
    try { this.writeRecording(record); }
    catch (error) {
      record.workflow = null;
      this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), note: error.message });
      throw error;
    }
    this.activeRecording = record;
    this.tabs = [record];
    for (const candidate of this.views.values()) candidate.view.setVisible(false);
    this.changed(record);
  }

  releaseRecording(record) {
    if (!record || this.activeRecording !== record) return;
    this.activeRecording = null;
    this.tabs = [];
    this.overlayBounds = null;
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
    // Every tab of the recording, and which of them were opened for it.
    const tabs = this.tabsOf(item);
    const opened = new Set(tabs.filter((tab) => tab.tab || (item.temporary && tab.sessionId === item.sessionId)));
    let written = null;
    if (tabs.length) {
      const to = new Map(tabs.map((tab) => [tab, tab.recorder.sequence]));
      await delay(400);                    // response bodies still being fetched
      const still = tabs.filter((tab) => tab.workflow === item);
      if (still.length) {
        written = this.writeRecording(still[0], to);
        for (const tab of still) {
          if (opened.has(tab) && (item.kept || keep) && !tab.panelId && this.placeKept) {
            const url = tab.view.webContents.getURL() || item.url;
            try { tab.panelId = await this.placeKept({ sessionId: tab.sessionId, url }); }
            catch (error) { this.recordings.update(item, { note: 'The browser could not be placed: ' + error.message }); }
          }
        }
        for (const tab of still) tab.workflow = null;
      }
    }
    this.closedTabs.delete(item);
    if (item.status !== 'stopped')
      this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), ...(keep ? { kept: true } : {}) });
    this.releaseRecording(record);
    // The tabs opened for the recording close with it, unless they were kept.
    let closed = false;
    if (!item.kept) for (const tab of opened) if (this.views.has(tab.sessionId) && this.close(tab.owner, tab.sessionId) && tab.sessionId === item.sessionId) closed = true;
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
    // With the account saved, the session the sign-in opens is kept too, once the site has set it.
    if (result.saved || result.unchanged) setTimeout(() => { if (this.views.has(sessionId)) this.saveSession(sessionId).catch(() => {}); }, 5000).unref?.();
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
      ...(workflow ? { workflow: { recordingId: workflow.id, name: workflow.name, requests: [...recorder.requests.values()].filter((entry) => entry.index > (this.views.get(sessionId).from ?? workflow.from ?? 0)).length,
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
    if (['cookies', 'oauth'].includes(kind)) throw Error('browser.signIn: ' + name + ' is ' + (kind === 'cookies' ? 'a site\'s session, which a new panel on that site starts with' : 'an OAuth sign-in, which is not typed into a page'));
    const result = await view.webContents.executeJavaScript(
      '(' + fillCredential.toString() + ')(' + [username, secret, kind, Boolean(submit)].map((value) => JSON.stringify(value)).join(',') + ')', true);
    if (!result.filled.length) throw Error('browser.signIn: no sign-in field was found on ' + use.slice(8) + ' for credential ' + name);
    return { credential: name, origin: use.slice(8), ...result };
  }
  // The site's session cookies, kept in the wallet: web app interfaces use them, and a panel
  // opened later on that site starts signed in.
  async saveSession(id) {
    const { view } = this.session(id);
    if (!this.wallet) throw Error('browser.saveSession: the Secrets Wallet is unavailable');
    const origin = new URL(view.webContents.getURL()).origin;
    if (!/^https?:/.test(origin)) throw Error('browser.saveSession: the panel shows no web site');
    const cookies = await view.webContents.session.cookies.get({ url: origin });
    return this.wallet.keepCookies({ origin, cookies: cookies.map((cookie) => ({ name: cookie.name, value: cookie.value, domain: cookie.domain, path: cookie.path,
      ...(Number.isFinite(cookie.expirationDate) ? { expires: Math.floor(cookie.expirationDate) } : {}), secure: cookie.secure, httpOnly: cookie.httpOnly })) });
  }
  // A new panel starts with the sessions kept in the wallet.
  async restoreSessions(view) {
    for (const { origin, cookies } of this.wallet?.allCookies?.() ?? []) {
      for (const cookie of cookies) {
        try {
          await view.webContents.session.cookies.set({ url: origin, name: cookie.name, value: cookie.value, ...(cookie.path ? { path: cookie.path } : {}),
            ...(cookie.domain ? { domain: cookie.domain } : {}), ...(cookie.secure ? { secure: true } : {}), ...(cookie.httpOnly ? { httpOnly: true } : {}),
            ...(Number.isFinite(cookie.expires) ? { expirationDate: cookie.expires } : {}) });
        } catch { /* a cookie the site's rules refuse is left out */ }
      }
    }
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
    this.overlayBounds = bounds;
    this.showBounds(record, bounds);
    return true;
  }

  recordingNavigate({ sessionId, url }, signal) {
    const record = this.activeRecording;
    if (record?.sessionId !== sessionId) throw Error('The recording browser is unavailable');
    return this.navigate(record.owner, { sessionId, url }, signal);
  }

  // ----- the overlay's tabs
  // A new tab in the overlay, at url, recorded into the overlay's recording from its first request.
  // It shows at once and loads after.
  async openTab({ url }, signal) {
    const lead = this.activeRecording;
    const item = lead?.workflow;
    if (!item) throw Error('No browser overlay is open');
    return this.open(lead.owner, { url }, signal, null, (record) => {
      if (this.activeRecording?.workflow !== item) throw Error('The browser overlay was closed');
      record.workflow = item;
      record.from = 0;
      record.tab = true;
      this.tabs.push(record);
      this.showTab({ sessionId: record.sessionId });
    });
  }
  // Show one of the overlay's tabs.
  showTab({ sessionId }) {
    const record = this.tabs.find((tab) => tab.sessionId === sessionId);
    if (!record) throw Error('The overlay has no tab ' + sessionId);
    this.activeRecording = record;
    for (const tab of this.tabs) if (tab !== record) tab.view.setVisible(false);
    this.showBounds(record, this.overlayBounds ?? HIDDEN);
    this.changed(record);
    return { sessionId };
  }
  // Close one of the overlay's tabs; its traffic stays in the recording. The last tab stops the
  // recording, as Stop does.
  closeTab({ sessionId }) {
    const record = this.tabs.find((tab) => tab.sessionId === sessionId);
    if (!record) throw Error('The overlay has no tab ' + sessionId);
    if (this.tabs.length === 1) return this.stopRecording(record.workflow.id);
    this.close(record.owner, sessionId);
    return { closed: sessionId };
  }
  // A tab of a recording with others goes: what it recorded is kept, and the tab beside it shows.
  leaveTabs(record) {
    const item = record.workflow;
    const others = this.tabsOf(item).filter((tab) => tab !== record);
    if (!others.length) return false;
    const kept = this.closedTabs.get(item) ?? [];
    try { kept.push(...JSON.parse(this.tabArchive(record, item)).log.entries); } catch {}
    this.closedTabs.set(item, kept);
    record.workflow = null;
    const at = this.tabs.indexOf(record);
    this.tabs = this.tabs.filter((tab) => tab !== record);
    if (item.sessionId === record.sessionId) this.recordings.update(item, { sessionId: others[0].sessionId });
    if (this.activeRecording === record) {
      this.activeRecording = null;
      const next = this.tabs[Math.min(Math.max(0, at), this.tabs.length - 1)];
      if (next) this.showTab({ sessionId: next.sessionId });
    } else if (this.activeRecording) this.changed(this.activeRecording);
    try { if (this.tabs[0]) this.writeRecording(this.tabs[0]); } catch {}
    return true;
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
  // attach: called with the session once it is made, before its page loads (an overlay tab).
  async open(owner, { sessionId, url, bounds, panelId }, signal, workflow, attach) {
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
      // A page that opens a window: in the overlay it opens as a tab of its own, elsewhere not at all.
      view.webContents.setWindowOpenHandler(({ url: wanted }) => {
        const record = this.views.get(sessionId);
        if (record && this.tabs.includes(record) && /^https?:/.test(wanted)) this.openTab({ url: wanted }).catch(() => {});
        return { action: 'deny' };
      });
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
      // An overlay tab's title and address are shown on the tab.
      const retitle = () => { const record = this.views.get(id); if (record && this.tabs.includes(record) && this.activeRecording) this.changed(this.activeRecording); };
      for (const name of ['page-title-updated', 'did-navigate', 'did-navigate-in-page']) view.webContents.on(name, retitle);
      view.webContents.on('context-menu', (_event, params) => {
        if (!this.tabs.some((tab) => tab.sessionId === id))
          this.notify({ type: 'browser.contextmenu', payload: { sessionId: id, x: params.x, y: params.y, zoom: this.window.webContents.getZoomFactor() || 1 } });
      });
      this.window.contentView.addChildView(view);
      this.showBounds(this.session(id), HIDDEN);
      if (workflow || attach) {
        try { if (workflow) this.beginRecording(this.session(id), workflow, 0); else attach(this.session(id)); }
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
    // Sites whose session the wallet keeps are signed in before the first page loads.
    if (created) await this.restoreSessions(view).catch(() => {});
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
  // The DevTools window of a session, on the user's screen (an agent's own reading is browser.dom,
  // browser.storage, browser.evaluate, browser.console and browser.network).
  devtools(owner, id) {
    this.session(id).view.webContents.openDevTools({ mode: 'detach' });
    return true;
  }

  // ----- developer tools for agents: the page's elements, its storage, and scripts run in it.
  // What they give is redacted as console and network output are (browser-devtools.cjs): by name,
  // by shape and by the values the wallet and the session's sign-ins know. A script's result is
  // redacted only as far as those recognise what it holds.
  redacted(record, value) {
    const known = [...(record.secrets ?? []), ...(this.wallet?.knownValues?.() ?? [])];
    const text = redactKnown(JSON.stringify(redactJson(value ?? null)), known);
    try { return JSON.parse(text); } catch { return text; }
  }
  async dom(id, { selector = 'body', limit = 20, html = 4000, styles = [] } = {}) {
    const record = this.session(id);
    const options = { selector: String(selector), limit: Math.max(1, Math.min(100, limit)), html: Math.max(0, Math.min(20000, html)), styles: Array.isArray(styles) ? styles.slice(0, 40).map(String) : [] };
    try { return this.redacted(record, await record.view.webContents.executeJavaScript('(' + DOM_SCRIPT + ')(' + JSON.stringify(options) + ')')); }
    catch (error) { throw Error('browser.dom: ' + (error.message || 'the selector could not be read') + ' (a CSS selector, such as "main h2" or "#login input")'); }
  }
  async storage(id) {
    const record = this.session(id);
    const wc = record.view.webContents;
    const stores = await wc.executeJavaScript(STORAGE_SCRIPT);
    // (A cookie's value is never given: the wallet keeps a site's session.)
    const cookies = await wc.session.cookies.get({ url: wc.getURL() }).catch(() => []);
    return this.redacted(record, { ...stores, cookies: cookies.map((cookie) => ({ name: cookie.name, value: MARK, domain: cookie.domain, path: cookie.path,
      httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, expires: cookie.expirationDate ?? null })) });
  }
  async evaluate(id, { expression }) {
    const record = this.session(id);
    if (typeof expression !== 'string' || !expression.trim()) throw Error('browser.evaluate: give expression, JavaScript to run in the page');
    let value;
    try { value = await record.view.webContents.executeJavaScript(expression, true); }
    catch (error) { return { error: String(error?.message ?? error).slice(0, 2000), see: 'browser.console has the error the page threw, with its line' }; }
    let text;
    try { text = JSON.stringify(value === undefined ? null : value); } catch { text = JSON.stringify(String(value)); }
    const cut = text.length > EVALUATE_LIMIT;
    const result = this.redacted(record, cut ? text.slice(0, EVALUATE_LIMIT) : JSON.parse(text));
    return { result, ...(cut ? { cut: true, note: 'The result was longer than ' + EVALUATE_LIMIT + ' characters and was cut: return less (a part, a count, a summary).' } : {}) };
  }
  close(owner, id) {
    // A browser a recording closed itself is already gone when its panel follows.
    if (!this.views.has(id)) return false;
    const view = this.resolve(owner, id);
    const record = this.views.get(id);
    // The archive on disk is final once the session closes, and so is a recording running in it.
    clearTimeout(record.harTimer);
    try { this.writeHar(id); } catch {}
    if (record.workflow && this.leaveTabs(record)) { /* the recording goes on in its other tabs */ }
    else if (record.workflow) {
      const item = record.workflow;
      record.workflow = null;
      this.recordings.update(item, { status: 'stopped', stopped: new Date().toISOString(), note: 'Stopped when its browser was closed' });
    }
    try { if (view.webContents.debugger.isAttached()) view.webContents.debugger.detach(); } catch {}
    this.window.contentView.removeChildView(view);
    view.webContents.close();
    this.views.delete(id);
    this.tabs = this.tabs.filter((tab) => tab !== record);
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
