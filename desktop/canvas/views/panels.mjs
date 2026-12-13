import { button, call, commandList, element, markUpdated, notice, tokenValue } from '../../ui/ui.mjs';
import { voiceView } from '../../agents/voice/voice.mjs';
import { currentTheme, onTheme, styleText, themeClasses } from '../../ui/theme.mjs';
import { frameHeight } from '../layout/layout.mjs';
import { webAddress } from '../../browser/address.mjs';
import { createProjection, projectionRequest } from '../../sources/projection.mjs';
import { openSubscription, supported as subscriptionsSupported } from '../../sources/subscriptions.mjs';
import { branches, paintBranches } from '../blocks/lists.mjs';
import { attachScrollbar } from '../../ui/scrollbar.mjs';

const records = new Map();

// A terminal emulator as the scrollbar sees it: rows of its buffer (scrollbar.mjs).
const emulatorView = (term, node) => ({
  line: 1,
  position: () => term.buffer.active.viewportY,
  total: () => term.buffer.active.length,
  visible: () => term.rows,
  scrollTo: value => term.scrollToLine(Math.round(value)),
  scrollBy: delta => term.scrollLines(Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / 16))),
  subscribe(changed) {
    const handles = [term.onScroll(() => changed('scroll')), term.onWriteParsed(() => changed('content')), term.onResize(() => changed('size'))];
    const sizes = new ResizeObserver(() => changed('size'));
    sizes.observe(node);
    return () => { for (const handle of handles) handle.dispose(); sizes.disconnect(); };
  },
});
let sourceDefinitions;
const listeners = new Map();
const notifyReaders = sourceId => { const record = records.get(sourceId); if (record) for (const reader of listeners.get(sourceId) ?? []) reader(record); };

// Live delivery: a projection kept current from the host's subscription frames. The record the
// readers see mirrors the projection; a revoked or broken subscription reopens with resume.
async function attachSource(sourceId) {
  const record = records.get(sourceId);
  if (!record) return;
  const projection = createProjection(sourceId);
  record.projection = projection;
  const open = async after => {
    try {
      record.close = await openSubscription(projectionRequest(sourceId, after), frame => {
        if (records.get(sourceId) !== record) return;
        if (!projection.apply(frame)) return;
        if (projection.revoked) {
          record.close?.();
          record.error = projection.error;
          notifyReaders(sourceId);
          return;
        }
        record.entries = projection.entries;
        record.status = projection.status;
        record.cursor = projection.cursor;
        record.error = null;
        notifyReaders(sourceId);
      });
      if (records.get(sourceId) !== record) record.close?.();
    } catch (err) {
      record.error = err;
      notifyReaders(sourceId);
    }
  };
  await open();
}

export async function catalog(refresh = false) {
  if (!sourceDefinitions || refresh) sourceDefinitions = await call('sources.list');
  return sourceDefinitions;
}

async function refreshSource(sourceId) {
  const record = records.get(sourceId);
  if (!record) return;
  if (record.loading) { record.dirty = true; return; }
  record.loading = true;
  try {
    do {
      record.dirty = false;
      const page = await call('sources.snapshot', { sourceId });
      if (records.get(sourceId) !== record) return;
      record.entries = page.entries ?? [];
      record.cursor = page.cursor;
      record.status = page.status;
      record.error = null;
      for (const reader of listeners.get(sourceId) ?? []) reader(record);
    } while (record.dirty && records.has(sourceId));
  } catch (err) {
    if (records.get(sourceId) !== record) return;
    record.error = err;
    for (const reader of listeners.get(sourceId) ?? []) reader(record);
  } finally { record.loading = false; }
}

export function subscribe(sourceId, reader) {
  const opened = listeners.has(sourceId);
  if (!opened) {
    listeners.set(sourceId, new Set());
    records.set(sourceId, { entries: [], cursor: null, loading: false });
  }
  listeners.get(sourceId).add(reader);
  reader(records.get(sourceId));
  if (!opened) {
    if (subscriptionsSupported()) attachSource(sourceId);
    else refreshSource(sourceId);
  }
  return () => {
    const subscribers = listeners.get(sourceId);
    subscribers?.delete(reader);
    if (!subscribers?.size) {
      listeners.delete(sourceId);
      records.get(sourceId)?.close?.();
      records.delete(sourceId);
    }
  };
}

// Invalidation events only matter without live subscriptions (snapshot polling mode).
export function sourceEvent(event) {
  if (subscriptionsSupported()) return;
  if (!event || (!event.type?.startsWith('source.') && event.type !== 'sources.changed')) return;
  const sourceId = event.subject?.sourceId ?? event.payload?.sourceId;
  if (sourceId) refreshSource(sourceId);
  else for (const id of records.keys()) refreshSource(id);
}

function fields(config) {
  return config.fields?.length ? config.fields : ['label', 'status'];
}
function field(entry, path) {
  return String(path).split('.').reduce((value, key) =>
    value && typeof value === 'object' && Object.hasOwn(value, key) ? value[key] : undefined, entry);
}
function format(value) {
  return value == null ? '' : typeof value === 'object' ? (value.label ?? value.name ?? '') : String(value);
}
function matches(item, clauses) {
  return (clauses ?? []).every(({ field: key, equals }) => field(item, key) === equals);
}

const sourceConfig = config => Boolean(config && typeof config.sourceId === 'string' && config.sourceId &&
  (!config.fields || Array.isArray(config.fields) && config.fields.every(f => typeof f === 'string')) &&
  (!config.presentation || ['list', 'count'].includes(config.presentation)));

// Text that reads as a number: right-aligned in equal-width digits in a table (h-cell-number).
const NUMBER = /^[-+−]?[\d.,\s]*\d[\d.,]*\s*(%|[kKMG]B?|ms|s)?$/;
// An xterm's colours, from the theme's tokens (it draws on a canvas, so CSS does not reach it).
const terminalColours = () => ({ background: tokenValue('--paper'), foreground: tokenValue('--ink') });
// …and it is told when the theme changes, as the page and the widget frames are. Returns what stops that.
const followTheme = term => (term ? onTheme(() => { term.options.theme = terminalColours(); term.options.fontFamily = tokenValue('--mono'); }) : () => {});

function genericView(config, hooks) {
  const body = element(config.presentation === 'count' ? 'p' : 'ul', config.presentation === 'count' ? 'source-count' : 'source-rows');
  const metadata = element('p', 'panel-status h-notice');
  // What each entry showed last time, so a row whose text changed is marked as just updated.
  let shown = null;
  const release = subscribe(config.sourceId, record => {
    const before = shown;
    shown = new Map();
    const rows = record.entries.filter(entry =>
      (!config.entryKinds?.length || config.entryKinds.includes(entry.kind)) && matches(entry, config.where));
    if (config.order?.length) rows.sort((a, b) => {
      for (const { field: key, direction } of config.order) {
        const order = format(field(a, key)).localeCompare(format(field(b, key)), undefined, { numeric: true });
        if (order) return direction === 'desc' ? -order : order;
      }
      return 0;
    });
    body.replaceChildren();
    if (config.presentation === 'count') body.textContent = String(rows.length);
    else for (const entry of rows.slice(0, 250)) {
      const row = element('li');
      const [primary, ...more] = fields(config).map(key => format(field(entry, key)));
      const label = primary || entry.label || entry.title || entry.path || entry.id;
      const configured = config.onClick;
      const activate = configured && Object.values(configured.argsFromFields ?? {}).every(path => field(entry, path) !== undefined)
        ? configured : null;
      row.append(activate ? button(label, async () => {
        try {
          const args = Object.fromEntries(Object.entries(activate.argsFromFields ?? {})
            .map(([key, path]) => [key, field(entry, path)]));
          await hooks.activate(activate.operationId, args);
        } catch (err) { notice(err); }
      }) : element('span', '', label));
      for (const text of more) if (text) row.append(element('span', 'quiet', text));
      body.append(row);
      shown.set(entry.id, row.textContent);
      if (before?.has(entry.id) && before.get(entry.id) !== row.textContent) markUpdated(row);
    }
    metadata.textContent = record.error?.message
      ?? ({ stale: 'Source stale', unavailable: 'Source unavailable' }[record.status?.state ?? record.status] ?? '');
    if (!metadata.textContent && config.presentation !== 'count') {
      if (!rows.length) metadata.textContent = 'No entries';
      if (rows.length > 250) metadata.textContent = `Showing 250 of ${rows.length}`;
    }
  });
  return { root: body, title: config.title || config.sourceId, foot: [metadata], dispose: release };
}

function terminalView(config) {
  const { sessionId, interactive = true } = config;
  const root = element('div');
  const shell = interactive && typeof window.Terminal === 'function'
    ? new window.Terminal({ fontFamily: tokenValue('--mono'), fontSize: 12, cursorBlink: false,
      scrollback: 3000, theme: terminalColours() }) : null;
  const output = element(shell ? 'div' : 'pre', shell ? 'output terminal-surface' : 'output scrolling');
  const footer = element('p', 'panel-status h-notice');
  const toolStatus = element('p', 'panel-status h-notice');
  output.tabIndex = -1;
  output.setAttribute('aria-label', 'Terminal output');
  output.setAttribute('role', 'log');
  root.append(output);
  if (!shell) attachScrollbar(output, { follow: true });
  let cursor = 0;
  let timer;
  let disposed = false;
  let dimensions;
  let pending = false;
  let final = false;
  let opened = false;
  const untheme = followTheme(shell);
  const input = shell?.onData(text => write(text));
  let pendingInput = Promise.resolve();
  const decisions = element('section', 'run-decisions');
  const controls = element('details', 'run-controls h-disclosure');
  const cancelTurn = button('Cancel turn', () => runCommand('agent.cancelTurn', {}));
  const cancelHandoff = button('Cancel handoff', () => runCommand('agent.cancelHandoff', {}));
  let currentRun;
  let decisionSignature;
  let runCommandPending = false;
  if (config.runId) {
    controls.append(element('summary', 'quiet', 'Run controls'), commandList('run-actions', cancelTurn, cancelHandoff));
    controls.hidden = true;
    root.insertBefore(decisions, output);
    root.append(controls);
    output.hidden = true;
  }

  async function runCommand(command, args) {
    if (!currentRun || runCommandPending) return;
    const { runId, turnId } = currentRun;
    runCommandPending = true;
    const toggled = [...decisions.querySelectorAll('button'), cancelTurn, cancelHandoff];
    for (const control of toggled) control.disabled = true;
    try { await call(command, { runId, turnId, ...args }); }
    catch (err) { notice(err); }
    finally {
      runCommandPending = false;
      for (const control of toggled) control.disabled = false;
      await update();
    }
  }

  function renderDecisions(tools) {
    const needsApproval = tools.filter(tool => tool.status === 'pending-confirmation');
    const signature = JSON.stringify(needsApproval.map(tool => [tool.toolCallId, tool.displayName, tool.invocationMessage]));
    if (signature === decisionSignature) return;
    decisionSignature = signature;
    decisions.replaceChildren();
    for (const tool of needsApproval) {
      const request = element('article', 'decision');
      const name = tool.displayName ?? tool.toolName ?? 'Tool request';
      request.append(element('h3', '', name));
      if (typeof tool.invocationMessage === 'string' && tool.invocationMessage !== name) {
        request.append(element('p', 'quiet', tool.invocationMessage));
      }
      const response = approved => runCommand('agent.confirmTool', { toolCallId: tool.toolCallId, approved });
      request.append(commandList('decision-actions', button('Approve', () => response(true)), button('Decline', () => response(false))));
      decisions.append(request);
    }
  }

  async function updateRun() {
    const run = await call('agent.status', { runId: config.runId });
    if (disposed || !run) return;
    currentRun = run;
    const end = ['complete', 'error', 'cancelled'].includes(run.state);
    const text = (run.output ?? '') + (run.error ? '\n' + run.error : '');
    output.hidden = !text;
    if (output.textContent !== text) {
      const follow = output.scrollHeight - output.scrollTop - output.clientHeight < 26;
      output.textContent = text;
      if (follow) output.scrollTop = output.scrollHeight;
      output.dataset.overflow = String(output.scrollHeight - output.scrollTop > output.clientHeight + 4);
    }
    footer.textContent = (end ? 'Result · ' : 'Work · ') + run.state;
    const tools = run.tools ?? [];
    toolStatus.textContent = tools.filter(tool => tool.status !== 'pending-confirmation')
      .map(tool => (tool.displayName ?? tool.toolName ?? tool.name) + ' · ' + (tool.status ?? tool.state)).join('   ');
    renderDecisions(tools);
    final = end;
    controls.hidden = final;
    cancelTurn.disabled = end || runCommandPending || run.cancelRequested;
    cancelHandoff.disabled = runCommandPending || Boolean(run.cancelRequested);
  }

  async function update() {
    if (pending || disposed || final) return;
    pending = true;
    try {
      if (config.runId) { await updateRun(); return; }
      const result = await call('terminal.read', { sessionId, after: cursor });
      if (disposed) return;
      cursor = result.next ?? result.cursor ?? cursor;
      const follow = output.scrollHeight - output.scrollTop - output.clientHeight < 26;
      if (shell) {
        if (result.truncated) shell.write('\r\n[Earlier output is unavailable]\r\n');
        if (result.data) shell.write(Uint8Array.from(atob(result.data), char => char.charCodeAt(0)));
        else if (result.text) shell.write(result.text);
      } else {
        if (result.truncated) output.append('\n[Earlier output is unavailable]\n');
        const text = result.text ?? '';
        if (text) output.append(text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n'));
        if (output.textContent.length > 120000) output.textContent = output.textContent.slice(-110000);
        if (follow) output.scrollTop = output.scrollHeight;
        output.dataset.overflow = String(output.scrollHeight - output.scrollTop > output.clientHeight + 4);
      }
      if (result.exited || result.closed) ended('Session ended');
      else if (interactive) footer.textContent = 'Focus terminal to type';
    } catch (err) {
      // The panel stays in the book; its shell does not outlive Adam. After a restart the host
      // no longer knows the session: say so, and offer a new shell in this panel.
      if (interactive && !config.runId && /Unknown terminal session/.test(err.message)) ended('This terminal ended when Adam closed');
      else footer.textContent = err.message;
    }
    finally { pending = false; }
  }

  // The session is over: nothing more is read or written until the user starts it again.
  function ended(text) {
    final = true;
    footer.textContent = text;
    if (stopButton) stopButton.hidden = true;
    if (again) again.hidden = false;
  }

  // A new shell under this panel's session, on a cleared screen.
  async function startAgain() {
    try {
      await call('terminal.open', { sessionId });
      if (disposed) return;
      cursor = 0;
      dimensions = null;
      final = false;
      shell?.reset();
      if (!shell) output.textContent = '';
      again.hidden = true;
      stopButton.hidden = false;
      footer.textContent = '';
      resize();
      await update();
      shell?.focus();
    } catch (err) { notice(err); }
  }

  async function write(text) {
    pendingInput = pendingInput.then(async () => {
      if (disposed || final) return;
      await call('terminal.write', { sessionId, text });
      await update();
    }).catch(notice);
    await pendingInput;
  }

  function resize() {
    if (!interactive || !output.clientWidth || !output.clientHeight) return;
    const styles = getComputedStyle(output);
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = styles.font || '12px monospace';
    const cols = Math.max(2, Math.floor(output.clientWidth / measure.measureText('M').width));
    const rows = Math.max(2, Math.floor(output.clientHeight / Number.parseFloat(styles.lineHeight)));
    // An ended session has nothing to size; the next one is sized when it starts.
    if (final || dimensions === cols + ':' + rows) return;
    dimensions = cols + ':' + rows;
    shell?.resize(cols, rows);
    call('terminal.resize', { sessionId, cols, rows }).catch(err => {
      dimensions = null;
      if (!final) footer.textContent = err.message;
    });
  }

  let stopButton;
  let again;
  if (interactive) {
    output.onclick = () => shell?.focus();
    if (!shell) footer.textContent = 'Terminal emulator unavailable';
    stopButton = button('Stop session', async () => {
      try { await call('terminal.stop', { sessionId }); await update(); } catch (err) { notice(err); }
    }, 'quiet');
    if (!config.runId) { again = button('Start again', startAgain, 'quiet'); again.hidden = true; }
  }
  output.onscroll = () => {
    output.dataset.overflow = String(output.scrollHeight - output.scrollTop > output.clientHeight + 4);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(output);
  timer = setInterval(() => { if (!shell || opened) update(); }, 600);
  if (!shell) update();
  const foot = [footer, toolStatus, ...(stopButton ? [commandList('panel-actions', ...[stopButton, again].filter(Boolean))] : [])];
  return { root, title: config.title || 'Terminal', foot, visible(shown) {
    if (shown && shell && !opened) {
      opened = true;
      shell.open(output);
      attachScrollbar(output, { view: emulatorView(shell, output), label: 'Terminal output' });
      resize();
      update();
    }
  }, event(event) {
    if ((!shell || opened) && (event.subject?.sessionId === sessionId || event.payload?.sessionId === sessionId ||
        (config.runId && event.payload?.runId === config.runId))) update();
  }, dispose() {
    disposed = true;
    clearInterval(timer);
    observer.disconnect();
    untheme();
    input?.dispose();
    shell?.dispose();
  } };
}

// A subprocess an agent launched: its command, its output as it streams, and how it stands.
// One started through Adam is a live terminal the user can type into and stop, and may first
// wait here for the user's approval; the voice helper's own commands are shown read-only.
const SHELL_STATES = { 'awaiting-approval': 'Waiting for your approval', running: 'Running', exited: 'Exited', failed: 'Failed', stopped: 'Stopped', declined: 'Not run', gone: 'Ended' };
function shellView(config) {
  const { processId, interactive } = config;
  const root = element('div', 'shell');
  const command = element('pre', 'shell-command', config.command);
  const origin = element('p', 'panel-status h-notice', { voice: 'Started by the voice assistant', worker: 'Started by a dispatched helper', connection: 'Run by a connection of this book' }[config.startedBy] ?? '');
  const approve = button('Run', () => decide(true), 'primary');
  const decline = button('Decline', () => decide(false));
  const approval = commandList('shell-approval', approve, decline);
  approval.hidden = true;
  const emulator = interactive && typeof window.Terminal === 'function'
    ? new window.Terminal({ fontFamily: tokenValue('--mono'), fontSize: 12, cursorBlink: true, scrollback: 3000,
      theme: terminalColours() }) : null;
  const output = element(emulator ? 'div' : 'pre', emulator ? 'output terminal-surface' : 'output scrolling');
  output.setAttribute('role', 'log');
  output.setAttribute('aria-label', 'Process output');
  output.tabIndex = -1;
  const status = element('p', 'panel-status h-notice shell-state');
  const stop = button('Stop', async () => {
    try { await call('shell.stop', { processId }); await update(); } catch (err) { notice(err); }
  }, 'quiet');
  stop.hidden = true;
  // A process an agent started ends with that run or voice call (the process law); the user can
  // take it over here, and it then runs until it is stopped or the book closes.
  const keep = button('Keep running', async () => {
    try { await call('shell.keep', { processId }); await update(); } catch (err) { notice(err); }
  }, 'quiet');
  keep.title = 'Keep this process when the agent that started it finishes; it still ends when the book closes';
  keep.hidden = true;
  const ENDS = { run: 'ends with the helper run that started it', call: 'ends with the voice call that started it' };
  root.append(command, approval, output);
  attachScrollbar(command, { label: 'Command' });
  if (!emulator) attachScrollbar(output, { follow: true });
  let cursor = 0, revision = -1, state, opened = false, disposed = false, pending = false, final = false, dimensions;
  const untheme = followTheme(emulator);
  const input = emulator?.onData(text => { if (state === 'running') call('shell.write', { processId, text }).catch(notice); });
  async function decide(approved) {
    approve.disabled = decline.disabled = true;
    try { await call('shell.decide', { processId, approved }); } catch (err) { notice(err); }
    approve.disabled = decline.disabled = false;
    await update();
  }
  function show(view) {
    state = view.state;
    root.dataset.state = state;
    approval.hidden = state !== 'awaiting-approval';
    output.hidden = ['awaiting-approval', 'declined', 'gone'].includes(state);
    stop.hidden = !(interactive && state === 'running');
    keep.hidden = !(interactive && ['running', 'awaiting-approval'].includes(state) && ENDS[view.endsWith]);
    origin.textContent = ({ voice: 'Started by the voice assistant', worker: 'Started by a dispatched helper', connection: 'Run by a connection of this book' }[config.startedBy] ?? '')
      + (view.kept ? ' · kept by you until the book closes' : ['running', 'awaiting-approval'].includes(state) && ENDS[view.endsWith] ? ' · ' + ENDS[view.endsWith] : '');
    const code = view.exitCode != null && state !== 'running' && state !== 'stopped' ? ' · exit code ' + view.exitCode : '';
    status.classList.toggle('is-busy', state === 'running');
    status.textContent = (SHELL_STATES[state] ?? state) + code + (view.reason ? ' · ' + view.reason : '')
      + (state === 'running' && interactive ? ' · click the output to type' : '');
    final = state === 'gone' || (['exited', 'failed', 'stopped', 'declined'].includes(state) && interactive);
  }
  async function update() {
    if (pending || disposed) return;
    pending = true;
    try {
      const view = await call('shell.view', { processId, after: cursor });
      if (disposed) return;
      if (emulator) {
        if (view.truncated) emulator.write('\r\n[Earlier output is unavailable]\r\n');
        if (view.data) emulator.write(Uint8Array.from(atob(view.data), char => char.charCodeAt(0)));
        cursor = view.next ?? cursor;
      } else if (view.revision !== revision) {
        const follow = output.scrollHeight - output.scrollTop - output.clientHeight < 26;
        revision = view.revision;
        output.textContent = view.text ?? '';
        if (follow) output.scrollTop = output.scrollHeight;
      }
      show(view);
    } catch (err) {
      // After a restart the widget is still on the page but its process is gone.
      root.dataset.state = 'gone';
      approval.hidden = true;
      stop.hidden = true;
      keep.hidden = true;
      output.hidden = true;
      status.textContent = /Unknown process/.test(err.message) ? 'This process ended with an earlier session' : err.message;
      final = true;
    } finally { pending = false; }
  }
  function resize() {
    if (!emulator || !opened || !output.clientWidth || !output.clientHeight) return;
    const styles = getComputedStyle(output);
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = styles.font || '12px monospace';
    const cols = Math.max(2, Math.floor(output.clientWidth / measure.measureText('M').width));
    const rows = Math.max(2, Math.floor(output.clientHeight / Number.parseFloat(styles.lineHeight)));
    if (dimensions === cols + ':' + rows) return;
    dimensions = cols + ':' + rows;
    emulator.resize(cols, rows);
    call('shell.resize', { processId, cols, rows }).catch(() => { dimensions = null; });
  }
  output.onclick = () => emulator?.focus();
  const observer = new ResizeObserver(resize);
  observer.observe(output);
  const timer = setInterval(() => { if (!final && (!emulator || opened)) update(); }, 700);
  if (!emulator) update();
  return { root, title: config.title || 'Shell', foot: [origin, status, commandList('panel-actions', keep, stop)],
    visible(shown) {
      if (shown && emulator && !opened) {
        opened = true;
        emulator.open(output);
        attachScrollbar(output, { view: emulatorView(emulator, output), label: 'Process output' });
        resize();
        update();
      }
    },
    event(event) { if (event.type === 'shell.changed' && event.payload?.processId === processId && (!emulator || opened)) { final = false; update(); } },
    dispose() { disposed = true; clearInterval(timer); observer.disconnect(); untheme(); input?.dispose(); emulator?.dispose(); } };
}

// The stylesheets of a widget frame, as text (a sandboxed frame cannot load the app's files):
// the tokens, the shared classes and the frame's own page, in the order the host's frames use
// (ui/style-classes.cjs FRAME_STYLES), so a class renders the same in both. Asking for CSS
// keeps a dev server (Vite) from answering with the stylesheet as a script.
export const FRAME_STYLES = ['tokens.css', 'classes.css', 'frame.css'];
const frameCss = typeof fetch === 'function' && typeof document !== 'undefined'
  ? Promise.all(FRAME_STYLES.map(name => fetch(new URL('../../ui/' + name, import.meta.url), { headers: { accept: 'text/css' } }).then(response => (response.ok ? response.text() : ''))))
    .then(texts => styleText(texts.join('\n'))).catch(() => '')
  : Promise.resolve('');

const hiddenBounds = { x: 0, y: 0, width: 0, height: 0 };
function browserView(config, hooks) {
  const root = element('div');
  const address = element('input', 'browser-address');
  address.type = 'text';
  address.value = config.url;
  address.setAttribute('aria-label', 'Browser address');
  const controls = element('form', 'browser-controls');
  controls.onsubmit = event => { event.preventDefault(); navigate(address.value); };
  const surface = element('div', 'browser-surface');
  let sessionId = config.sessionId;
  let windowBounds;
  let preferredBounds;
  let opening;
  let disposed = false;
  let visible = false;
  const openDevtools = async () => {
    if (!sessionId) return;
    try { await call('browser.devtools', { sessionId }); } catch (err) { notice(err); }
  };
  const recordButton = button('Record', startRecording, 'browser-record h-button-quiet');
  const signInNote = element('p', 'browser-notice quiet');
  signInNote.hidden = true;
  let noteTimer;
  const quietNote = text => {
    clearTimeout(noteTimer);
    signInNote.textContent = text;
    signInNote.hidden = false;
    noteTimer = setTimeout(() => { signInNote.hidden = true; }, 9000);
  };
  function startRecording() {
    if (!sessionId) return;
    hooks.ask('Record a workflow', [{ key: 'name', label: 'Workflow name' }],
      ({ name }) => call('browser.record', { name, sessionId }), 'Record', recordButton);
  }
  controls.append(address, recordButton, button('DevTools', openDevtools, 'h-button-quiet'));
  // Developer tools kept by Adam: what the session recorded, and sign-in from the wallet.
  const tools = element('details', 'browser-tools h-disclosure');
  const summary = element('summary', 'quiet', 'Developer tools');
  const signIn = element('menu', 'panel-actions');
  const requests = element('ul', 'browser-log');
  const messages = element('ul', 'browser-log');
  const archive = element('p', 'panel-status h-notice');
  tools.append(summary, signIn, element('h4', 'access-heading', 'Network'), requests, element('h4', 'access-heading', 'Console'), messages, archive);
  attachScrollbar(requests, { follow: true, label: 'Network log' });
  attachScrollbar(messages, { follow: true, label: 'Console log' });
  async function refreshTools() {
    if (!sessionId || disposed) return;
    try {
      const session = (await call('browser.sessions')).find(item => item.sessionId === sessionId);
      if (!session) return;
      summary.textContent = 'Developer tools · ' + session.requests + ' requests · ' + session.consoleMessages + ' console messages · '
        + (session.recording ? 'recording' : session.note ?? 'not recording');
      if (!tools.open) return;
      const [network, lines, credentials] = await Promise.all([call('browser.network', { sessionId, limit: 40 }), call('browser.console', { sessionId, limit: 40 }),
        call('browser.credentials', { sessionId })]);
      requests.replaceChildren(...network.requests.reverse().map(request => {
        const row = element('li');
        row.dataset.state = request.status >= 400 || request.state.startsWith('failed') ? 'bad' : 'ok';
        row.append(element('span', 'quiet', request.method + ' ' + (request.status ?? '…')), element('span', '', request.url));
        return row;
      }));
      messages.replaceChildren(...lines.reverse().map(line => {
        const row = element('li');
        row.dataset.state = line.level === 'error' ? 'bad' : 'ok';
        row.append(element('span', 'quiet', line.level), element('span', '', line.text));
        return row;
      }));
      signIn.replaceChildren(...credentials.map(credential => {
        const item = element('li');
        item.append(button('Sign in as ' + (credential.username || credential.name), async () => {
          try { await call('browser.signIn', { sessionId, credential: credential.name }); } catch (err) { notice(err); }
        }));
        return item;
      }));
      archive.textContent = session.har ? 'Archive: ' + session.har : '';
    } catch {}
  }
  tools.ontoggle = refreshTools;
  const toolsTimer = setInterval(refreshTools, 2500);
  root.append(controls, signInNote, surface, tools);
  let title = 'Browser';
  try { title = new URL(config.url).host || title; } catch {}

  async function navigate(text) {
    if (opening || disposed) return;
    if (!text.trim()) return;
    let url;
    try { url = webAddress(text); } catch (err) { notice(err); return; }
    opening = true;
    try {
      const result = await call('browser.open', { ...(sessionId && { sessionId }), ...(config.panelId && { panelId: config.panelId }), url, bounds: preferredBounds || hiddenBounds });
      sessionId = result.sessionId;
      if (disposed) {
        await call('browser.close', { sessionId });
        return;
      }
      address.value = result.url ?? url;
      hooks.browserSession({ sessionId, url: address.value });
      if (result.failed) notice('The page did not load: ' + result.failed);
    } catch (err) {
      notice(err);
    } finally {
      opening = false;
      geometry();
    }
  }
  function geometry() {
    const rect = surface.getBoundingClientRect();
    const x = Math.max(0, rect.left);
    const y = Math.max(0, rect.top);
    const right = Math.min(window.innerWidth, rect.right);
    const card = document.querySelector('.voice')?.getBoundingClientRect();
    let bottom = Math.min(window.innerHeight, rect.bottom);
    if (card && card.left < right && card.right > x && card.top < bottom && card.bottom > y) {
      bottom = Math.max(y, card.top - 8);
    }
    const shown = visible && surface.isConnected && right > x && bottom > y;
    // In the page's own pixels; the host places the native view in the window's (browser.cjs bounds).
    preferredBounds = shown ? { x, y, width: right - x, height: bottom - y } : hiddenBounds;
    if (!sessionId || opening) return;
    const previous = windowBounds;
    const next = JSON.stringify(preferredBounds);
    if (next === previous) return;
    windowBounds = next;
    const target = sessionId;
    call('browser.bounds', { sessionId: target, bounds: preferredBounds }).catch(err => {
      if (disposed || target !== sessionId) return;
      if (err.message.includes('unavailable')) {
        sessionId = null;
        if (visible) navigate(config.url);
      } else notice(err);
    });
  }
  const observer = new ResizeObserver(geometry);
  observer.observe(surface);
  return {
    root, title, geometry,
    visible(shown) {
      visible = shown;
      geometry();
      if (shown && !sessionId) navigate(config.url);
    },
    // The panel's own menu (right click on it, or in its page).
    actions: () => [
      { label: 'Reload', run: () => navigate(address.value) },
      { label: 'DevTools', run: openDevtools },
    ],
    event(event) {
      const payload = event.payload ?? {};
      if (!sessionId || payload.sessionId !== sessionId) return;
      if (event.type === 'browser.login.saved') quietNote((payload.updated ? 'Updated saved login “' : 'Saved login “') + payload.name + '” for ' + payload.site);
      else if (event.type === 'browser.login.skipped') quietNote('Sign-in on ' + payload.site + ' not saved: ' + payload.reason);
      else if (event.type === 'browser.contextmenu') {
        const rect = surface.getBoundingClientRect();
        // The point comes in the view's units; the menu opens in the page's.
        const zoom = payload.zoom || 1;
        hooks.menu?.(rect.left + payload.x / zoom, rect.top + payload.y / zoom);
      }
    },
    dispose() {
      disposed = true;
      clearTimeout(noteTimer);
      clearInterval(toolsTimer);
      observer.disconnect();
      if (sessionId) call('browser.close', { sessionId }).catch(() => {});
    },
  };
}

// Interactive widget. The spec (structure) comes from the panel config; live state (values,
// progress, rows, text, status) comes from the "workspace.widgets" projection and is applied in
// place, so an agent's update never rebuilds the form or steals focus. Value changes are reported
// as the "change" action (debounced); buttons report their id.
const WIDGET_SOURCE = 'workspace.widgets';
const widgetConfig = config => Boolean(config && typeof config.title === 'string' &&
  Array.isArray(config.spec?.elements) && config.spec.elements.length);

function widgetView(config, hooks) {
  const root = element('form', 'widget');
  root.noValidate = true;
  const state = {};
  // Values changed here that the host has not taken yet: what it says of them meanwhile is older
  // than what is on screen, and is not let over it.
  const unsent = new Map();
  const touch = key => unsent.set(key, state[key]);
  const live = new Map();          // element key -> apply(entry) for keyed live elements
  const inputs = new Map();        // value key -> set(value) for form controls
  const statusLine = element('p', 'panel-status h-notice');
  let changeTimer;
  let pendingStatus = '';
  const respond = action => {
    clearTimeout(changeTimer);
    const sent = Object.fromEntries(unsent);
    return hooks.respond(action, sent).then(result => {
      for (const [key, value] of unsent) if (sent[key] === value) unsent.delete(key);
      return result;
    }).catch(notice);
  };
  const changed = () => {
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => respond('change'), 600);
  };
  const editing = node => node === document.activeElement;
  const fieldInput = (el, index) => {
    const id = 'widget-' + config.panelId + '-' + index;
    const label = element('label', 'widget-field h-field', el.label);
    label.htmlFor = id;
    const input = element(el.type === 'multiline' ? 'textarea' : 'input', el.type === 'multiline' ? 'h-textarea' : 'h-input');
    if (el.type !== 'multiline') input.type = el.type === 'number' ? 'number' : el.type === 'date' ? 'date' : 'text';
    input.id = id;
    input.name = el.key;
    input.value = el.value ?? '';
    state[el.key] = input.value;
    if (el.placeholder) input.placeholder = el.placeholder;
    input.oninput = () => { state[el.key] = input.value; touch(el.key); changed(); };
    // A setter answers false when it left the control as it is (the user is in it).
    inputs.set(el.key, value => { if (editing(input)) return false; if (input.value !== value) input.value = value; });
    label.append(input);
    return label;
  };
  const select = el => {
    const label = element('label', 'widget-field h-field', el.label);
    const input = element('select', 'h-select');
    input.name = el.key;
    for (const option of el.options) {
      const node = element('option', '', option.label);
      node.value = option.id;
      input.append(node);
    }
    input.value = el.value ?? el.options[0].id;
    state[el.key] = input.value;
    input.onchange = () => { state[el.key] = input.value; touch(el.key); changed(); };
    inputs.set(el.key, value => { if (editing(input)) return false; if (value != null) input.value = value; });
    label.append(input);
    return label;
  };
  const choice = el => {
    const group = element('fieldset', 'widget-choice');
    if (el.label) group.append(element('legend', '', el.label));
    if (el.value !== undefined) state[el.key] = el.value;
    const radios = [];
    for (const option of el.options) {
      const label = element('label', 'widget-option');
      const radio = element('input');
      radio.type = 'radio';
      radio.name = el.key;
      radio.value = option.id;
      radio.checked = el.value === option.id;
      radio.onchange = () => { state[el.key] = option.id; touch(el.key); respond('change'); };
      radios.push(radio);
      label.append(radio, element('span', '', option.label));
      group.append(label);
    }
    inputs.set(el.key, value => { for (const radio of radios) radio.checked = radio.value === value; });
    return group;
  };
  const checklist = el => {
    const group = element('fieldset', 'widget-checklist');
    if (el.label) group.append(element('legend', '', el.label));
    const list = element('ul');
    const done = new Set((el.items ?? []).filter(item => item.done).map(item => item.id));
    state[el.key] = [...done];
    let items = el.items ?? [];
    let boxes = [];
    const renderItems = () => {
      list.replaceChildren();
      boxes = [];
      for (const item of items) {
        const row = element('li');
        const label = element('label', 'widget-option');
        const box = element('input');
        box.type = 'checkbox';
        box.name = el.key;
        box.value = item.id;
        box.checked = done.has(item.id);
        box.onchange = () => {
          if (box.checked) done.add(item.id); else done.delete(item.id);
          state[el.key] = items.map(i => i.id).filter(id => done.has(id));
          row.dataset.done = String(box.checked);
          touch(el.key);
          respond('change');
        };
        row.dataset.done = String(box.checked);
        boxes.push({ box, row, id: item.id });
        label.append(box, element('span', '', item.label));
        row.append(label);
        list.append(row);
      }
    };
    renderItems();
    inputs.set(el.key, value => {
      if (!Array.isArray(value)) return;
      done.clear();
      for (const id of value) done.add(id);
      for (const { box, row, id } of boxes) { box.checked = done.has(id); row.dataset.done = String(box.checked); }
    });
    if (el.bind) {
      group.dataset.bound = el.bind.sourceId;
      releases.push(subscribe(el.bind.sourceId, record => {
        items = boundEntries(el.bind, record).map(entry => ({ id: entry.id, label: format(field(entry, el.bind.fields[0])) || entry.id }));
        renderItems();
      }));
    }
    group.append(list);
    return group;
  };
  // Entries of a bound element: filtered, sorted and limited like a source panel's rows.
  const releases = [];
  const boundEntries = (bind, record) => {
    const rows = record.entries.filter(entry =>
      (!bind.entryKinds?.length || bind.entryKinds.includes(entry.kind)) && matches(entry, bind.where));
    if (bind.order?.length) rows.sort((a, b) => {
      for (const { field: key, direction } of bind.order) {
        const order = format(field(a, key)).localeCompare(format(field(b, key)), undefined, { numeric: true });
        if (order) return direction === 'desc' ? -order : order;
      }
      return 0;
    });
    return rows.slice(0, bind.limit ?? 250);
  };
  const table = el => {
    const node = element('table', 'widget-table h-table');
    const head = element('thead');
    const headRow = element('tr');
    for (const column of el.columns) headRow.append(element('th', '', column));
    head.append(headRow);
    const body = element('tbody');
    // A cell whose text changed since the last fill is marked as just updated (not on the first fill).
    let shown = null;
    const fill = rows => {
      const before = shown;
      shown = (rows ?? []).map(cells => cells.map(cell => String(cell ?? '')));
      body.replaceChildren();
      shown.forEach((cells, r) => {
        const row = element('tr');
        cells.forEach((text, c) => {
          const cell = element('td', NUMBER.test(text) ? 'h-cell-number' : '', text);
          row.append(cell);
          if (before && before[r]?.[c] !== text) markUpdated(cell);
        });
        body.append(row);
      });
    };
    node.append(head, body);
    if (el.bind) {
      node.dataset.bound = el.bind.sourceId;
      releases.push(subscribe(el.bind.sourceId, record =>
        fill(boundEntries(el.bind, record).map(entry => el.bind.fields.map(key => format(field(entry, key)))))));
    } else {
      fill(el.rows);
      if (el.key) live.set(el.key, entry => { if (entry.rows?.[el.key]) fill(entry.rows[el.key]); });
    }
    return node;
  };
  // A scripted element: its frame is served by the host with its own origin and runs the
  // author's JavaScript. The frame reaches the workspace only by messages handled here: a call
  // goes to the host and runs with the author's tools; state, sources and workspace events are
  // forwarded to it as it asks for them.
  const frameEvents = new Map();   // event type -> Set of post functions, fed by this view's event()
  const framePosts = new Set();    // every scripted frame of this widget, to tell how it is shown
  let shownAs = 'page';
  // What a script asks for beyond its tools is given only when the user has just clicked or
  // typed (in the frame or the page), so a widget cannot do it by itself.
  const userActed = () => navigator.userActivation?.isActive === true;
  const scripted = (el, index, frame) => {
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = 'adam-widget://frame/' + encodeURIComponent(config.panelId) + '/' + index;
    const post = message => frame.contentWindow?.postMessage({ adamHost: true, ...message }, '*');
    const following = new Set();
    const latest = new Map();   // source topic -> what its frame was last sent
    framePosts.add(post);
    // The frame's window as last heard from. A frame that is going (its page turned) sends its
    // last calls while it unloads, and they arrive when it is no longer this frame's window.
    let lastWindow = null;
    const answer = (message, work) => Promise.resolve().then(work).then(
      result => { if (message.id !== undefined) post({ type: 'result', id: message.id, result }); },
      err => { if (message.id !== undefined) post({ type: 'result', id: message.id, error: err.message }); });
    const onMessage = async event => {
      const message = event.data;
      if (!event.source || !message || message.adamWidget !== true) return;
      if (event.source === frame.contentWindow) lastWindow = event.source;
      else if (event.source !== lastWindow || message.type !== 'call') return;
      if (message.type === 'display') answer(message, () => {
        const mode = message.mode === 'full' ? 'full' : 'page';
        if (mode === 'full' && !userActed()) throw Error('A widget takes the whole window only when the user has just clicked or typed in it: call adam.display("full") from a click or key handler');
        if (!hooks.display?.(mode)) throw Error('This widget cannot be shown ' + (mode === 'full' ? 'over the whole window' : 'on the page') + ' now');
        return { mode };
      });
      else if (message.type === 'copy') answer(message, async () => {
        if (!config.spec.permissions?.includes('clipboard')) throw Error('This widget may not copy: its spec does not declare permissions: ["clipboard"]');
        if (!userActed()) throw Error('A widget copies only when the user has just clicked or typed in it: call adam.copy from a click or key handler');
        const text = String(message.text ?? '');
        if (text.length > 1_000_000) throw Error('Too much text to copy');
        await hooks.copy(text);
        return { copied: text.length };
      });
      else if (message.type === 'call') {
        try { post({ type: 'result', id: message.id, result: await hooks.script(String(message.name), message.args ?? {}) }); }
        catch (err) { post({ type: 'result', id: message.id, error: err.message }); }
      } else if (message.type === 'resize') {
        // The frame is as tall as what it holds, so nothing in it needs scrolling. A height the
        // spec asks for is the least it gets, not a limit: content taller than that still shows
        // whole. (In a panel the user made shorter, the panel's body scrolls: layout.css.)
        if (Number.isFinite(message.height)) frame.style.height = frameHeight(message.height, el.height) + 'px';
      } else if (message.type === 'error') notice('Widget “' + config.title + '”: ' + message.message, 10000);
      else if (message.type === 'ready') { post({ type: 'event', topic: 'state', payload: liveState }); post({ type: 'event', topic: 'display', payload: { mode: shownAs } }); retheme(); }
      else if (message.type === 'listen' && typeof message.topic === 'string') {
        const topic = message.topic;
        // Asked again: the frame loaded anew (its panel came back to the page) and its script
        // starts over, so it is told what the source holds now rather than left to wait for a change.
        if (following.has(topic)) { if (latest.has(topic)) post({ type: 'event', topic, payload: latest.get(topic) }); return; }
        if (following.size >= 24) return;
        following.add(topic);
        if (topic.startsWith('source:')) releases.push(subscribe(topic.slice(7), record => {
          latest.set(topic, { entries: record.entries, status: record.status?.state ?? record.status ?? null, error: record.error?.message });
          post({ type: 'event', topic, payload: latest.get(topic) });
        }));
        else if (topic.startsWith('event:')) {
          const type = topic.slice(6);
          if (!frameEvents.has(type)) frameEvents.set(type, new Set());
          frameEvents.get(type).add(payload => post({ type: 'event', topic, payload }));
        } else if (topic === 'state') stateListeners.add(payload => post({ type: 'event', topic, payload }));
      }
    };
    // The frame follows the page's theme and density.
    const retheme = (theme = currentTheme()) => post({ type: 'theme', css: theme.css, classes: themeClasses(theme) });
    window.addEventListener('message', onMessage);
    // (The listener stays a moment after the view goes, for what the frame sends as it closes.)
    releases.push(() => { framePosts.delete(post); setTimeout(() => window.removeEventListener('message', onMessage), 1000); }, onTheme(retheme));
  };
  let liveState = {};
  const stateListeners = new Set();
  const html = (el, index) => {
    const frame = element('iframe', 'widget-html');
    frame.setAttribute('sandbox', '');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.title = 'Widget content';
    frame.style.height = (el.height ?? 160) + 'px';
    // Scripts need the host's frame protocol, which only the desktop app has.
    if (el.script && window.frame) { scripted(el, index, frame); return frame; }
    frame.setAttribute('loading', 'lazy');
    // A drawing with a viewBox and no fixed size has a known shape: with no height asked for,
    // the frame takes that shape at whatever width the column gives it, so nothing is cut off.
    const svg = /^\s*<svg\b([^>]*)>/i.exec(el.html);
    const box = svg && /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(svg[1]);
    const fixedWidth = svg && /\bwidth\s*=\s*["']\s*[\d.]+(px)?\s*["']/i.test(svg[1]);
    if (el.height === undefined && box && !fixedWidth && Number(box[1]) > 0) {
      const ratio = Number(box[2]) / Number(box[1]);
      const fit = new ResizeObserver(() => {
        if (frame.clientWidth) frame.style.height = Math.max(40, Math.min(480, Math.round(frame.clientWidth * ratio))) + 'px';
      });
      fit.observe(frame);
      releases.push(() => fit.disconnect());
    }
    // The app's tokens and shared classes work inside the frame too; the frame is filled once they are read.
    // Then the theme in effect, with its classes on <html>, as on the page; a theme switch refills it.
    const fill = (theme = currentTheme()) => frameCss.then(css => {
      frame.srcdoc = '<!doctype html><html class="' + themeClasses(theme) + '"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
        '<meta name="color-scheme" content="dark">' +
        '<style>' + css + '</style><style>' + styleText(theme.css) + '</style><style>html,body{height:100%}svg,img{max-height:100vh}</style>' + el.html;
    });
    fill();
    releases.push(onTheme(fill));
    return frame;
  };
  const progress = el => {
    const label = element('label', 'widget-progress', el.label ?? '');
    const bar = element('progress');
    bar.max = 1;
    const percent = element('span', 'quiet');
    const set = (value, changed = false) => {
      const text = Math.round(value * 100) + '%';
      bar.value = value;
      if (changed && percent.textContent !== text) markUpdated(percent);
      percent.textContent = text;
    };
    set(el.value);
    label.append(bar, percent);
    if (el.key) live.set(el.key, entry => { if (typeof entry.progress?.[el.key] === 'number') set(entry.progress[el.key], true); });
    return label;
  };
  const text = (el, index) => {
    const node = element('p', 'widget-text h-text', el.text);
    if (el.on?.click !== undefined) {
      node.classList.add('h-link');
      node.tabIndex = 0;
      node.setAttribute('role', 'button');
      node.onclick = () => fire(index, 'click');
      node.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fire(index, 'click'); } };
    }
    if (el.key) live.set(el.key, entry => {
      if (typeof entry.text?.[el.key] !== 'string' || node.textContent === entry.text[el.key]) return;
      node.textContent = entry.text[el.key];
      markUpdated(node);
    });
    return node;
  };
  // An event bound in the spec runs in the host, as this widget; an unbound button reports to the agent.
  const fire = (index, event, itemId, value) => hooks.invoke(index, event, itemId, value).catch(notice);
  const actions = (el, index) => commandList('widget-actions', ...el.buttons.map(b => button(b.label, event => {
    const bound = b.on?.click !== undefined || el.on?.click !== undefined;
    // The pressed button is busy until its work answers; the others wait.
    const pressed = event?.currentTarget;
    pressed?.classList.add('is-busy');
    // …and only those: a button that was already off (a list with nothing bound to it) stays off.
    const waiting = [...root.querySelectorAll('button')].filter(node => !node.disabled);
    for (const node of waiting) node.disabled = true;
    (bound ? fire(index, 'click', b.id) : respond(b.id)).finally(() => {
      pressed?.classList.remove('is-busy');
      for (const node of waiting) node.disabled = false;
    });
  }, b.primary ? 'primary' : '')));
  // A navigation list: each entry is a button, indented by level, that fires the list's click binding.
  const list = (el, index) => {
    const group = element('nav', 'widget-list');
    if (el.label) group.append(element('p', 'h-label', el.label));
    const entries = element('ul', 'h-nav');
    // Nested entries carry their branches (lists.mjs), for a theme that draws them.
    const branched = branches(el.items.map(item => Math.max(0, Math.min(3, Number(item.indent) || 0))));
    for (const [at, item] of el.items.entries()) {
      const entry = element('li');
      const control = button(item.label, () => fire(index, 'click', String(item.id)),
        ['h-nav-item', item.indent ? 'h-indent-' + item.indent : '', item.class ?? ''].filter(Boolean).join(' '));
      paintBranches(control, branched[at]);
      if (el.on?.click === undefined) control.disabled = true;
      entry.append(control);
      entries.append(entry);
    }
    group.append(entries);
    return group;
  };
  const builders = { field: fieldInput, select, choice, checklist, table, progress, actions, text, html, list };
  config.spec.elements.forEach((el, index) => {
    const node = builders[el.kind](el, index);
    // Shared classes named in the spec go on the element as they are.
    if (el.class) node.classList.add(...el.class.split(/\s+/).filter(Boolean));
    // A change binding fires after the value settles, with the new value.
    if (el.on?.change !== undefined && el.key) {
      let timer;
      node.addEventListener('change', () => { clearTimeout(timer); timer = setTimeout(() => fire(index, 'change', undefined, state[el.key]), 250); });
    }
    root.append(node);
  });
  root.onsubmit = event => {
    event.preventDefault();
    const primary = config.spec.elements.find(el => el.kind === 'actions')?.buttons.find(b => b.primary);
    if (primary) respond(primary.id);
  };
  // Live state arrives as this widget's entry in the projection.
  const release = subscribe(WIDGET_SOURCE, record => {
    const entry = record.entries.find(item => item.id === config.widgetId);
    if (!entry) return;
    for (const [key, value] of Object.entries(entry.values ?? {})) {
      if (!inputs.has(key) || unsent.has(key)) continue;
      if (inputs.get(key)(value) !== false) state[key] = value;
    }
    for (const apply of live.values()) apply(entry);
    pendingStatus = entry.status ?? '';
    statusLine.textContent = pendingStatus;
    // A scripted element sees the same live state.
    liveState = { values: entry.values ?? {}, status: entry.status ?? '', text: entry.text ?? {}, rows: entry.rows ?? {}, progress: entry.progress ?? {}, data: entry.data ?? {} };
    for (const tell of stateListeners) tell(liveState);
  });
  return { root, title: config.title, foot: [statusLine],
    // Workspace events a scripted element asked to follow.
    event(event) { for (const tell of frameEvents.get(event.type) ?? []) tell({ type: event.type, payload: event.payload ?? {}, subject: event.subject }); },
    // The panel was put over the whole window, or back on the page: its scripts are told.
    display(mode) { shownAs = mode; for (const post of framePosts) post({ type: 'event', topic: 'display', payload: { mode } }); },
    dispose() { clearTimeout(changeTimer); release(); for (const free of releases) free(); } };
}

export const definitions = {
  voice: {
    validate: config => config && typeof config === 'object', create: (config, hooks) => voiceView(hooks, config),
    effects: ['show', 'highlight', 'focus', 'point'], resize: false,
    size: { preferredAvailableWidthFraction: .12, widthToHeight: .82, minimum: { width: 92, height: 112 } },
  },
  source: {
    validate: sourceConfig, create: genericView, effects: ['show', 'highlight', 'focus', 'point'], resize: true,
    size: { preferredAvailableWidthFraction: .34, widthToHeight: 1.8, minimum: { width: 170, height: 85 }, narrowLayout: 'stack' },
  },
  terminal: {
    validate: config => typeof config?.sessionId === 'string', create: terminalView, resize: true,
    effects: ['show', 'highlight', 'focus', 'point'],
    size: { preferredAvailableWidthFraction: .66, widthToHeight: 2.5, minimum: { width: 210, height: 110 } },
  },
  shell: {
    validate: config => typeof config?.processId === 'string' && typeof config.command === 'string', create: shellView, resize: true,
    effects: ['show', 'highlight', 'focus', 'point'],
    size: { preferredAvailableWidthFraction: .66, widthToHeight: 2.5, minimum: { width: 210, height: 110 } },
  },
  browser: {
    validate: config => typeof config?.url === 'string', create: browserView, resize: true,
    effects: ['show', 'highlight', 'focus', 'point'],
    size: { preferredAvailableWidthFraction: .66, widthToHeight: 1.8, minimum: { width: 210, height: 140 } },
  },
  widget: {
    validate: widgetConfig, create: widgetView, resize: false, effects: ['show', 'highlight', 'focus', 'point'],
    size: { preferredAvailableWidthFraction: .34, widthToHeight: 1.4, minimum: { width: 170, height: 60 } },
  },
};
