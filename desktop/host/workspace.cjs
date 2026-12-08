const { suggestedPlacement } = require('./panel-layout.cjs');
const { anchorPlacement } = require('../renderer/panel-anchor.mjs');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const { AsyncLocalStorage } = require('node:async_hooks');
const { pageReference } = require('./page-reference.cjs');
const path = require('node:path');
const { LiveSources, installWorkspaceSources } = require('../sources/index.js');
const { Scheduler } = require('../sources/schedules.js');
const { Canvas } = require('./canvas.cjs');
const { ManagedAgents } = require('./agents.cjs');
const { Commands, originator } = require('./commands.cjs');
const { canvasDiff, authorOf } = require('./canvas-diff.cjs');
// The voice assistant's reads that are about one thing on the page, and the panel that thing is:
// reading it is taken as being about to speak of it, so it is pointed out (callAsVoice), where it
// is: the page is not turned for a read.
const voicePoints = {
  'widget.read': (args) => args?.panelId,
  'shell.read': (_args, result) => result?.panelId,
};
const { LocalAPI } = require('./local-api.cjs');
const cancel = require('./cancel.cjs');
const { coordinate: coordinateAssignment } = require('./coordinate.cjs');
const { createPermissions, registerShell } = require('./shell.cjs');
const { createWallet, registerWallet } = require('./wallet.cjs');
const { createApis, registerApis } = require('./api.cjs');
const { registerRecordings } = require('./browser-recordings.cjs');
const { documents, files: keptFiles, within } = require('./librorum-file.cjs');
const scope = { workspaceId: 'workspace' };
const host = { id: 'node-host', kind: 'host' },
  user = { id: 'local-owner', kind: 'user' };
const str = { type: 'string' },
  int = { type: 'integer' },
  obj = { type: 'object' },
  bool = { type: 'boolean' };
const publicTools = [
  'source.put',
  'source.info',
  'canvas.read',
  'canvas.geometry',
  'canvas.edit',
  'canvas.placePanel',
  'canvas.pin',
  'canvas.turnPage',
  'sources.list',
  'sources.snapshot',
  'changes.search',
  'agent.status',
  'agent.dispatch',
  'content.read',
  'browser.inspect',
  'browser.list',
  'browser.inspectElement',
  'browser.navigate',
  'ui.effect',
  'schedule.add',
  'schedule.list',
  'schedule.remove',
  'canvas.overview',
  'canvas.selection',
  'widget.create',
  'widget.set',
  'widget.replace',
  'widget.read',
  'widget.list',
  'widget.close',
  'widget.await',
  'canvas.write',
  'canvas.erase',
  'canvas.revise',
  'panel.open',
  'panel.close',
  'panel.arrange',
  'page.new',
  'page.show',
  'workspace.config',
  'workspace.configure',
  'theme.list',
  'theme.read',
  'theme.save',
  'connections.list',
  'connections.connect',
  'connections.disconnect',
  'connections.reconnect',
  'access.report',
  'guide.list',
  'guide.read',
  'wallet.names',
  'browser.sessions',
  'browser.page',
  'browser.console',
  'browser.network',
  'browser.request',
  'browser.har',
  'browser.signIn',
  'browser.record',
  'browser.stopRecording',
  'browser.recordings',
  'browser.recording',
  'api.observed',
  'api.workflows',
  'api.saveContract',
  'api.list',
  'program.save',
  'program.run',
  'trigger.list',
  'trigger.save',
  'canvas.search',
  'read.page',
  'read.block',
  'canvas.move',
  'page.list',
  'page.read',
  'operation.status',
  'agent.show',
  'agent.diagnose',
  'agent.logs',
  'canvas.goto',
  'widget.actions',
  'widget.classes',
  'widget.define',
  'context.list',
  'context.add',
  'context.remove',
  'library.list',
  'library.request',
  'chapter.list',
  'chapter.create',
  'chapter.rename',
  'chapter.open',
  'chapter.move',
  'page.move',
  'book.list',
  'book.rename',
  'document.export',
  'cache.metrics',
];
// Tools a dispatched helper may call through its run-bound broker. Ownership and caps are
// enforced per command.
const workerTools = [
  'call.tell',
  'source.put',
  'source.info',
  'canvas.overview',
  'canvas.selection',
  'widget.create',
  'widget.set',
  'widget.replace',
  'widget.read',
  'widget.list',
  'widget.close',
  'widget.await',
  'ui.effect',
  'canvas.write',
  'canvas.erase',
  'canvas.revise',
  'panel.open',
  'panel.close',
  'panel.arrange',
  'workspace.config',
  'workspace.configure',
  'sources.list',
  'sources.snapshot',
  'access.report',
  'guide.list',
  'guide.read',
  'shell.run',
  'shell.read',
  'shell.wait',
  'shell.write',
  'shell.stop',
  'shell.list',
  'canvas.search',
  'read.page',
  'read.block',
  // The whole text of a page, which changing what is on it needs: the overview and a search give
  // the start of each block only.
  'page.read',
  'canvas.move',
  'chapter.list',
  'chapter.move',
  'page.move',
  'operation.status',
  'result.read',
  'result.search',
  'context.list',
  'context.add',
  'context.remove',
  'library.list',
  'library.request',
  'mcp.tools',
  'mcp.call',
  'cache.metrics',
  // Reading the embedded browser, so a helper can see what a page it was asked about shows and
  // does (credentials, cookies and tokens are redacted before any agent reads them). Nothing here
  // opens, navigates, signs in or records: those stay with the user and the voice assistant.
  'browser.sessions',
  'browser.page',
  'browser.console',
  'browser.network',
  'browser.request',
  'browser.har',
  'browser.recordings',
  'browser.recording',
];
// What a helper thinking for a voice call mostly calls (models.cjs, codexToolNotes).
// The sessions of a call are of one kind. The one a turn of the call starts and the one another
// session hands work to have the same tools: the workspace's, and these. helper.* is what a
// session does with the call's sessions: see the ones there are now, read one, search what
// earlier ones did and what the page said before a change, start, steer, stop and delete one,
// and pass. call.tell speaks on the call. (voice.* is what a voice model that has tools of its
// own calls; a session of a call does not.) Which of them a session uses is its own judgement
// of the work in front of it.
const CALL_SESSION_TOOLS = ['helper.sessions', 'helper.subscribe', 'helper.inbox', 'helper.read', 'helper.history', 'helper.start', 'helper.steer', 'helper.stop', 'helper.delete', 'helper.pass', 'call.tell'];
// What a session of a call is told outright on Codex, so that it need not look its tools up.
const CALL_TOOLS = [...CALL_SESSION_TOOLS, 'canvas.overview', 'canvas.selection', 'page.read', 'canvas.write', 'canvas.revise', 'canvas.erase', 'canvas.search', 'ui.effect'];
// A session a call's turn started (the route "Thinking in a call"), or one that was handed work on a call.
const ofCall = (run) => run?.route === 'assistant' || String(run?.origin ?? '').startsWith('voice-tool-');
// The workspace of one book. book: the open book file ({ db, entry() } from the app: the database
// that holds everything the book owns, and the library's entry for it, { id, title, protected }).
// runtimeDir: the book's runtime folder (sockets, materialised files; book-session.cjs).
// books: the app's books (books-host.cjs); agents reach only its agentCall (book.list, book.rename).
// exporter: { choose, printToPDF } from the app: the save dialog for exports and Electron's PDF printer.
async function createWorkspace({ book, runtimeDir, settings, browser, send, terminal, codexClient = null, openUrl = null, vault, pickPaths = null, exporter = {}, books = null, spelling = null, globalTalk = null }) {
  const { db } = book;
  const docs = documents(db);
  const docOf = (name) => docs.of(name);
  // Prompt-cache measurements of every model route, kept with the book (counts and timings only).
  const cacheMetrics = require('./cache-metrics.cjs').createCacheMetrics({ docs });
  // A protected book held in memory writes no kept files out (book-session.cjs filesDir).
  const kept = keptFiles(db, { runtimeDir: book.filesDir === undefined ? runtimeDir : book.filesDir });
  // The Secrets Wallet comes first: the model endpoint's API key is kept in it too.
  const wallet = createWallet({ doc: docOf('wallet'), vault, notify: send });
  const orchestration = require('./orchestrator.cjs').createOrchestrationStore(db, text => wallet.redact(text));
  const MODEL_KEY = 'OpenAI-compatible endpoint';
  const modelKey = {
    read: () => { try { return wallet.use(MODEL_KEY, 'api:models').secret; } catch { return ''; } },
    write: (value) => {
      const existing = wallet.list().find((item) => item.name === MODEL_KEY);
      if (!value) { if (existing) wallet.remove(existing.id); return; }
      wallet.save({ id: existing?.id, name: MODEL_KEY, kind: 'api-key', secret: value, allow: existing?.allow.length ? existing.allow : ['api:models'] });
    },
  };
  const models = require('./models.cjs').createModels({ stateDir: runtimeDir, doc: docOf('models'), codexClient, openUrl, notify: (event) => send(event), keyStore: modelKey, cacheMetrics,
    // The sessions kept for a call are named in the book while they exist (models.cjs sweep).
    callSessions: docOf('call-sessions') });
  // What an Adam that was stopped in the middle of a call left with the providers is removed now.
  Promise.resolve().then(() => models.sweep()).catch(() => {});
  const viewId = 'primary';
  let canvas;
  const sources = new LiveSources(db, {
    authorize: (actor, op, resource) =>
      ['node-host', 'local-owner', 'orchestrator'].includes(actor.id) &&
      (!resource.scope || resource.scope.workspaceId === scope.workspaceId) &&
      (op !== 'publish' || actor.id === host.id),
    validateTarget: (_actor, s, target) => {
      if (
        s.workspaceId !== 'workspace' ||
        target.canvasId !== 'workspace' ||
        target.viewId !== viewId
      )
        return false;
      if (!target.element) return true;
      const doc = canvas.read(),
        { id, kind } = target.element;
      return kind === 'block'
        ? doc.pages.some((p) => p.blocks.some((b) => b.id === id))
        : id === 'panel.voice' || doc.panels.some((p) => p.id === id);
    },
  });
  // Every write to the live store passes here, so a cancelled command cannot make one.
  const transaction = sources.transaction.bind(sources);
  sources.transaction = (operation) => { cancel.checkpoint(); return transaction(operation); };
  // The book's document rows, in the same file as the live store.
  canvas = new Canvas(db, { describe: () => { const entry = book.entry(); return { id: entry.id, title: entry.title, protected: Boolean(entry.protected) }; },
    title: book.entry().title });
  const adapters = installWorkspaceSources(sources, {
    root: settings.root,
    ...scope,
    directoryIgnore: [
      '.git',
      'node_modules',
      '.venv',
      '__pycache__',
      'extracted',
      'packages',
      'readable',
      'outputs',
      'work',
      '.gitnexus',
    ],
  });
  const facts = [
    'canvas.updated',
    'worker.result.ready',
    'voice.state',
    'call.told',
    'agent.changed',
  ];
  for (const type of facts)
    sources.registerSignal(
      type,
      (f) => f.scope.workspaceId === 'workspace' && typeof f.subject.id === 'string',
    );
  const fact = (type, subject, payload) => sources.publish(host, { type, subject, scope, payload });
  const recent = () =>
    sources
      .recent(user, { selector: { scope }, limit: 12 })
      .map((e) => ({ type: e.type, subject: e.subject, utc: e.utcTime }));
  const agents = new ManagedAgents({
    db,
    recent,
    modelEnabled: models.enabled(),
  });
  cancel.install();
  const cmds = new Commands();
  let api;   // the local MCP server, started once every command is registered
  let gone = false;   // set as the book's sources close: a late process exit is then not recorded
  const add = (...args) => cmds.add(...args);
  const principal = { id: 'local-owner', grants: new Set() };
  const call = (name, args) => cmds.call(name, args, principal);
  const { createManagedProjector } = require('../sources/managed-projector.js');
  const { project, reconcile, close: closeProjector } = createManagedProjector({
    sources,
    adapters,
    agents,
    scope,
    host,
    onOutput: send,
  });
  await agents.reconcile();
  reconcile();
  agents.on('changed', project);
  let geometry;
  let voicePageView;
  const dispatchView = new AsyncLocalStorage();
  const runViews = new Map();
  const captureView = () => pageReference(canvas.read(), geometry, sources.entries('workspace.widgets'));
  agents.on('added', run => {
    if (run.role === 'call' || run.state !== 'running') return;
    runViews.set(run.runId, runViews.get(run.parentRunId) ?? dispatchView.getStore() ?? captureView());
  });
  agents.on('changed', run => {
    if (run.state !== 'running') runViews.delete(run.runId);
  });
  const reader = caller => runViews.get(caller.runId) ?? (caller.kind === 'voice' ? voicePageView : null) ?? captureView();
  add('read.page', { number: int }, [], ({ number }, caller) => reader(caller).readPage(number),
    'Read the page the user refers to in the captured chapter, in the context of this request. Give its 1-based number or omit for the displayed page. Returns content, ids, text offsets, and pinned objects separately. Does not turn the page.');
  add('read.block', { blockId: str }, ['blockId'], ({ blockId }, caller) => reader(caller).readBlock(blockId),
    'Read the complete block behind a read.page item, by blockId, in the same captured chapter and revision.');
  // Delegated work runs in the background. Its panel is opened only when it needs the user (a
  // tool waiting for approval) or when someone asks to see it.
  const attention = new Set();
  agents.on('changed', (run) => {
    if (!run?.runId || attention.has(run.runId) || !run.tools?.some((tool) => tool.status === 'pending-confirmation')) return;
    attention.add(run.runId);
    send({ type: 'run.attention', payload: { runId: run.runId, label: run.prompt?.slice(0, 120) ?? 'Managed worker', reason: 'A tool is waiting for your approval' } });
  });
  // A view snapshots the latest projection. A transaction may journal thousands of
  // entries on first discovery, but needs only one invalidation per source.
  const invalidatedSources = new Set();
  let notificationPending = false;
  function notifyView(event) {
    if (!['source.entry.changed', 'source.status.changed'].includes(event.type)) {
      send(event);
      return;
    }
    invalidatedSources.add(event.subject.sourceId);
    if (notificationPending) return;
    notificationPending = true;
    queueMicrotask(() => {
      notificationPending = false;
      for (const sourceId of invalidatedSources)
        send({ type: 'sources.changed', payload: { sourceId } });
      invalidatedSources.clear();
    });
  }
  let sessionNotes = null;   // what the journal says to the voice call (session-notes.cjs), once the voice is set up
  const unsubscribe = sources.subscribe(
    user,
    { selector: { scope }, start: { mode: 'live' } },
    (frame) => {
      if (frame.kind === 'event') { notifyView(frame.event); sessionNotes?.observe(frame.event); }
    },
  );
  const releaseView = sources.registerView(user, viewId, (frame) => send(frame.event));
  function waitResult(runId, signal) {
    return new Promise((resolve, reject) => {
      const done = (run) => {
        if (run?.runId !== runId || !['complete', 'cancelled', 'error'].includes(run.state)) return;
        clean();
        if (run.state === 'complete') resolve(run);
        // The failure carries the run, so whoever reports it can say where it stopped.
        else reject(Object.assign(Error(run.error || run.state), { runId }));
      };
      const abort = () => {
        clean();
        reject(signal.reason);
      };
      const clean = () => {
        agents.off('changed', done);
        signal?.removeEventListener('abort', abort);
      };
      agents.on('changed', done);
      signal?.addEventListener('abort', abort, { once: true });
      done(agents.get(runId));
      if (signal?.aborted) abort();
    });
  }
  // The sessions one request creates carry its id as their origin, so whoever asked can find and
  // follow them (agent.sessions, AHP listSessions).
  const originated = (origin) => new Proxy(agents, { get: (target, key) => key === 'dispatch'
    ? (assignment) => target.dispatch({ ...assignment, ...(origin ? { origin: String(origin).slice(0, 160) } : {}) })
    : typeof target[key] === 'function' ? target[key].bind(target) : target[key] });
  const coordinate = (prompt, id, signal, beforeAdmission, continues, route, selection, view = captureView()) =>
    // Dispatched work is told what the user linked to the conversation's context.
    dispatchView.run(view, () => coordinateAssignment({ agents: originated(id), waitResult, send }, prompt + contextLinks.assignment(), id, signal, beforeAdmission, continues, route, selection));
  const scheduler = new Scheduler(sources, {
    dispatch: async (command, ctx) => {
      // A scheduled program run; its result lands in the program's source.
      if (typeof command.program === 'string') { await apis.run(command.program, {}, { trigger: 'schedule' }); return; }
      if (typeof command.prompt !== 'string') throw Error('Scheduled assignment needs a prompt');
      const run = await agents.dispatch({
        prompt: command.prompt,
        commandId: ctx.occurrenceId,
        deadline: Date.parse(ctx.deadline),
      });
      const abort = () =>
        agents.cancel({ runId: run.runId, turnId: run.turnId }, true).catch(() => {});
      ctx.signal.addEventListener('abort', abort, { once: true });
      try {
        if (ctx.signal.aborted) await abort();
        await waitResult(run.runId, ctx.signal);
      } finally {
        ctx.signal.removeEventListener('abort', abort);
      }
    },
  });
  // API contracts and programs authenticate from the Secrets Wallet at runtime.
  if (browser) {
    browser.wallet = wallet;
    // Workflow recordings open a browser panel of their own and close it when they stop.
    browser.notify = send;
    browser.panels = { open: (url) => call('panel.open', { url }), close: (panelId) => call('panel.close', { panelId }) };
  }
  const apis = createApis({ doc: docOf('apis'), wallet, sources, scope, scheduler, notify: send });
  const schedules = docs.read('schedules') ?? [];
  const unschedule = new Map(schedules.map((def) => [def.id, scheduler.add(def)]));
  // A schedule dispatches work each time it is due: nothing repeats more often than once a minute.
  const MIN_EVERY_MS = 60_000;
  add(
    'schedule.add',
    { id: str, cron: str, everyMs: int, dueAt: str, prompt: str },
    ['id'],
    (args) => {
      const { prompt, ...rule } = args,
        def = { ...rule, scope, ...(prompt ? { command: { prompt } } : {}) };
      if (schedules.some((item) => item.id === def.id)) throw Error('schedule.add: a schedule with id ' + def.id + ' already exists; remove it first (schedule.remove) or use another id');
      if (def.everyMs !== undefined && def.everyMs < MIN_EVERY_MS) throw Error('schedule.add: everyMs is at least ' + MIN_EVERY_MS + ' (one minute); got ' + def.everyMs);
      const undo = scheduler.add(def);
      try {
        docs.write('schedules', [...schedules, def]);
        schedules.push(def);
        unschedule.set(def.id, undo);
      } catch (e) {
        undo();
        throw e;
      }
      return def;
    },
    'Add a schedule that dispatches a prompt when it is due: one of cron (five fields, UTC), everyMs (at least one minute) or dueAt (one time). It is kept with the book until removed with schedule.remove.',
  );
  add('schedule.list', {}, [], () => schedules, 'List the book\'s schedules.');
  add('schedule.remove', { id: str }, ['id'], ({ id }) => {
    const at = schedules.findIndex((item) => item.id === id);
    if (at < 0) throw Error('schedule.remove: there is no schedule with id ' + id);
    docs.write('schedules', schedules.filter((item) => item.id !== id));
    schedules.splice(at, 1);
    unschedule.get(id)?.();
    unschedule.delete(id);
    return { removed: id };
  }, 'Remove a schedule by id; it stops at once.');
  // A result too long to hand a model whole is kept in a file it can search and read in ranges.
  const results = require('./results.cjs').createResults({ files: within(kept, 'results/') });
  require('./results.cjs').registerResults({ add, results });
  // The guide: read on request, never placed in a prompt.
  require('./guide.cjs').registerGuide({ add });
  const lookups = ['result.read', 'result.search'];
  // threshold: how much the caller's model should be handed at once.
  const held = (name, value, threshold) => lookups.includes(name) ? value : results.hold(value, { threshold, tool: name });
  // Why a delegated run ended the way it did: where it stopped, the error, what it had done,
  // and what changed in the workspace meanwhile, so a failure can be explained and a retry judged.
  const tail = (text, max) => { const value = String(text ?? ''); return value.length > max ? '…' + value.slice(-max) : value; };
  function diagnose(runId) {
    const run = agents.get(runId);
    if (!run) throw Error('Unknown run ' + runId + '. Use agent.status to list runs.');
    const tools = (run.tools ?? []).map((tool) => ({ tool: tool.toolName, status: tool.status, ...(tool.pastTenseMessage ? { outcome: tool.pastTenseMessage } : {}) }));
    const lastTool = tools.at(-1);
    const ended = ['complete', 'error', 'cancelled'].includes(run.state);
    const stage = !ended ? (run.inferenceActive ? 'still running: the model is working' : 'still running')
      : run.state === 'complete' ? 'finished'
        : run.errorType === 'deadline' ? 'ran out of time'
          : run.cancelRequested || run.state === 'cancelled' ? 'cancelled' + (lastTool ? ' after ' + lastTool.tool : '')
            : run.admission === 'pending' ? 'before it started: ' + (run.errorType === 'modelUnavailable' ? 'no provider is configured for helpers' : 'it was never started')
              : lastTool ? 'after its tool call ' + tools.length + ' (' + lastTool.tool + ', ' + lastTool.status + ')'
                : run.output ? 'while writing its answer' : 'before the provider produced any output';
    const since = Date.parse(run.created);
    const changes = sources.recent(user, { selector: { scope }, limit: 200 })
      .filter((event) => Date.parse(event.utcTime) >= since && ['source.entry.changed', 'canvas.updated'].includes(event.type))
      .slice(0, 40).map((event) => ({ time: event.utcTime, type: event.type, ...(event.subject?.sourceId ? { sourceId: event.subject.sourceId, entryId: event.subject.entryId, op: event.payload?.op } : {}) }));
    const canChangeFiles = models.stepsBy(run.route ?? run.role, run.selection) === 'provider';
    return {
      runId, role: run.role, assignment: run.prompt.slice(0, 600), state: run.state, stage,
      ...(run.error ? { error: run.error, errorType: run.errorType } : {}),
      started: run.created, ...(run.modifiedAt ? { lastActivity: run.modifiedAt } : {}),
      // Where it ran: in Adam's own process, on the provider routed for its role.
      ranOn: models.routeFor(run.route ?? run.role, run.selection) + ', in Adam\'s own process' + (models.routeFor(run.route ?? run.role, run.selection) !== 'openai' && models.stepsBy(run.route ?? run.role, run.selection) === 'adam' ? ', each step run by Adam' : ''),
      tools, toolCalls: tools.filter((tool) => tool.tool !== 'workspace.recent').length, output: tail(run.output, 1500),
      // The run's last recorded events, in order; agent.logs has the whole log.
      events: agents.logTail(runId, 'events', 15).map((entry) => entry.at.slice(11, 19) + ' ' + entry.text.slice(0, 300)),
      changedMeanwhile: changes,
      limits: canChangeFiles ? 'A helper works in the workspace folder with its provider\'s own file and command tools, and in Adam through its tools (canvas, widgets, sources, shell.run with approval).'
        : 'This helper\'s model has no file or command tools of its own; it acts only through its Adam tools (canvas, widgets, sources, shell.run with approval).',
      retry: run.state === 'complete' ? 'Not needed.'
        : run.errorType === 'deadline' ? 'It ran out of time; a smaller or clearer assignment may finish.'
          : /sandbox|file|script|folder|directory/i.test(run.prompt) && !canChangeFiles ? 'If the assignment was to change files, retrying the same way will fail again: do it with your own shell or run_command instead.'
            : run.errorType === 'hostRestart' || run.errorType === 'hostShutdown' ? 'Adam stopped while it worked; the same assignment can be dispatched again.'
              : 'The same assignment may fail the same way; read the error and the run\'s log (agent.logs) first.',
    };
  }
  add('agent.diagnose', { runId: str }, ['runId'], ({ runId }) => diagnose(runId),
    'Explain how a delegated run ended: the stage it stopped at, the specific error, the provider it ran on, the tools it called and their outcome, the end of its output and its last logged events, what changed in the workspace while it ran, what such a helper cannot do, and whether a retry makes sense.');
  add('agent.logs', { runId: str, stream: { type: 'string', enum: ['all', 'events', 'output'] }, after: int, limit: int }, ['runId'], ({ runId, stream = 'all', after = 0, limit = 200 }) => {
    if (!agents.get(runId)) throw Error('Unknown run ' + runId + '. Use agent.status to list runs.');
    const page = agents.logs(runId, { stream, after, limit });
    return { runId, stream, total: page.total, next: page.next,
      entries: page.entries.map((entry) => ({ seq: entry.seq, at: entry.at, stream: entry.stream, text: entry.text })),
      ...(page.total ? {} : { note: 'Nothing was logged for this run on that stream.' }) };
  }, 'Read a delegated run\'s full log, kept in the workspace: events (dispatched, started, the provider call, each tool call and its result, how it ended) and the text it wrote, in order with times. stream narrows it (all, events, output); after and limit page through it using next.');
  add('agent.show', { runId: str }, ['runId'], ({ runId }) => {
    const run = agents.get(runId);
    if (!run) throw Error('Unknown run ' + runId + '. Use agent.status to list runs.');
    send({ type: 'run.attention', payload: { runId, label: run.prompt?.slice(0, 120) ?? 'Managed worker', reason: 'Shown on request' } });
    return { runId, shown: true };
  }, 'Open the panel of a delegated run on the canvas, when the user asks to see what it is doing. Runs otherwise work in the background.');
  add('operation.status', { operationId: str }, ['operationId'], (a, p) => cmds.status(a.operationId, p),
    'What became of a call that timed out: running, succeeded (with its result), failed or cancelled. A timeout error carries the operation id. Check before retrying, so nothing is done twice.');
  registerWallet({ add, wallet });
  registerApis({ add, apis, recorderOf: (sessionId) => browser.recorder(sessionId), recordingOf: (name) => browser.recordingEntries(name) });
  if (browser) registerRecordings({ add, browser });
  const { createWorkspaceConfig, registerWorkspaceConfig } = require('./workspace-config.cjs');
  // Themes: built-in ones and the book's own (kept files under themes/); the config names one.
  const themesStore = require('./themes.cjs').createThemes({ files: within(kept, 'themes/') });
  const workspaceConfig = createWorkspaceConfig({ doc: docOf('workspace-config'), notify: send, themes: themesStore, spelling, globalTalk });
  registerWorkspaceConfig({ add, config: workspaceConfig, themes: themesStore });
  require('./themes.cjs').registerThemes({ add, themes: themesStore, current: () => workspaceConfig.read().theme, notify: send });
  // The theme in effect, for widget frames: its name, stylesheet and the density.
  const currentTheme = () => {
    const { theme, density } = workspaceConfig.read();
    try { return { name: theme, css: themesStore.read(theme), density }; }
    catch { const fallback = require('./themes.cjs').DEFAULT; return { name: fallback, css: themesStore.read(fallback), density }; }
  };
  // Outside feeds are backend connections, made by agents; they start from what was stored.
  const { createConnections, registerConnections } = require('./connections.cjs');
  const connections = createConnections({ doc: docOf('connections'), adapters, notify: send, root: settings.root, mail: within(kept, 'mail/'), workspaceId: scope.workspaceId });
  registerConnections({ add, connections });
  // Sources kept in the book: what agents and their scripts deliver with source.put.
  const { createBookSources, registerBookSources } = require('./book-sources.cjs');
  const bookSources = createBookSources({ sources, workspaceId: scope.workspaceId, scope, doc: docOf('book-sources'), files: within(kept, 'sources/'),
    taken: (sourceId) => sources.sources.has(sourceId) });
  registerBookSources({ add, bookSources, authorOf: (principal) => (principal?.kind === 'worker' ? 'worker' : principal?.kind === 'voice' ? 'voice' : principal?.kind === 'client' ? 'client' : 'user') });
  // External MCP servers the user connected (mcp-servers.cjs), what the workspace shares with
  // outside clients (sharing.cjs), and the live view of agent sessions (session-view.cjs).
  const { createMcpServers, registerMcpServers } = require('./mcp-servers.cjs');
  const mcp = createMcpServers({
    doc: docOf('mcp-servers'), wallet, commands: cmds, notify: send,
    onChange: () => { principal.grants = new Set(cmds.handlers.keys()); api?.toolsChanged(); },
  });
  registerMcpServers({ add, mcp, call: (name, args, caller) => cmds.call(name, args, caller) });
  // The owner's own attachment: the public tools and every connected external tool.
  const ownerTools = () => [...publicTools, ...mcp.operations()];
  // A helper's tools, as far as this workspace has them (one without an embedded browser has no
  // browser tools to give).
  const helperTools = () => workerTools.filter((name) => cmds.handlers.has(name));
  // What a turn of a call is given beside its request: the call's record, and whose it is
  // (main.cjs thinkOnRoute puts it here under the turn's id, for the run that turn becomes).
  const callContext = new Map();
  const coordinatorOf = run => callContext.get(run?.origin)?.coordinator;
  const coordinatorTools = [...CALL_SESSION_TOOLS, 'helper.fork', 'result.read', 'result.search'];
  const managedWorker = run => dispatches.get(run?.origin)?.managed === true;
  const toolsOf = run => {
    if (coordinatorOf(run)) return coordinatorTools;
    const tools = helperTools();
    if (managedWorker(run)) {
      const grants = tools.filter(name => name !== 'call.tell');
      if (dispatches.get(run.origin).branch) grants.push('helper.read');
      return grants;
    }
    if (ofCall(run)) return [...new Set([...tools, ...CALL_SESSION_TOOLS.filter(name => cmds.handlers.has(name))])];
    if (run?.route === 'wake' && triggers.ownsInbox(run.origin)) tools.push('trigger.inbox');
    return tools;
  };
  const serverToolsOf = run => coordinatorOf(run) ? [] : mcp.permittedFor('worker');
  const sharingLib = require('./sharing.cjs');
  const sharing = sharingLib.createSharing({ doc: docOf('sharing') });
  // A session shown waiting on a command's approval counts as the reader's look at that command.
  // Sessions on other AHP hosts (Harness2's, another agent host): followed, and journaled as the
  // same session.* signals as Adam's own, with the host's name on them (ahp-follow.cjs).
  // (Rows of another host's sessions left by a book that did not close are not anyone's now.)
  for (const entry of sources.entries(adapters.ids.processes)) if (entry.id.startsWith('remote.')) adapters.removeProcess(entry.id);
  const followedHosts = require('./ahp-follow.cjs').createFollowedHosts({ doc: docOf('ahp-hosts'), notify: send,
    publish: (type, runId, payload) => fact(type, { kind: 'run', id: runId }, payload),
    process: (entry) => { if (entry.removed) adapters.removeProcess(entry.id); else adapters.setProcess(entry); } });
  add('sessions.hosts', {}, [], () => ({ hosts: followedHosts.list(), ...(process.env.ADAM_REHEARSE ? { rehearsal: true } : {}) }),
    'The other AHP hosts whose sessions this book follows, with each one\'s state (connecting, following, waiting to try again). Their sessions are journaled as session.* signals with host set, and listed under Processes.');
  add('sessions.host.add', { name: str, socket: str, worktree: str, wake: { type: 'boolean' } }, ['name'], (a) => followedHosts.add(a),
    'Follow the sessions of another AHP host: name is a short lowercase name for it; socket is the path of its AHP socket, or worktree the folder of a repository Harness2 hosts (its socket follows from that). Adam only listens there. For the user only.');
  add('sessions.host.wake', { name: str, wake: { type: 'boolean' } }, ['name', 'wake'], (a) => followedHosts.wake(a),
    'Whether a followed host\'s sessions wake the assistant: with wake true, a session there that waits for the user\'s approval, or ends, is flagged, and the assistant is woken for it when no call is in progress. For the user only.');
  add('sessions.host.remove', { name: str }, ['name'], (a) => followedHosts.remove(a), 'Stop following an AHP host. For the user only.');
  const sessionView = require('./session-view.cjs').createSessionView({ agents, shown: (processIds, principal) => shell.shown(processIds, principal) });
  require('./session-view.cjs').registerSessionView({ add, view: sessionView });
  const sourceListeners = new Set();
  sharingLib.registerSignals({ add, sources, user, scope, onChange: (fn) => { sourceListeners.add(fn); return () => sourceListeners.delete(fn); } });
  add('canvas.read', {}, [], () => canvas.read());
  // What each save took away and put in its place is kept in the book (page-history.cjs), so that
  // text a change removed can be found and written back (helper.history).
  const pageHistory = require('./page-history.cjs').createPageHistory({ db: sources.db, markdown: require('./export.cjs').markdownBlock });
  // A save says what it changed and whose change it is (canvas-diff.cjs). A save the window sends
  // itself is the user's own editing; one a tool makes is by whoever called that tool first, so
  // text the voice writes through canvas.write is the voice's; anything else is the host's.
  add('canvas.save', { canvas: obj, baseRevision: int }, ['canvas', 'baseRevision'], (args, caller) =>
    sources.transaction(() => {
      const pages = new Set(args.canvas.pages.map((p) => p.id)),
        catalog = sources.list(user, scope);
      const before = canvas.read();
      const existing = new Map(before.panels.map((panel) => [panel.id, panel]));
      for (const panel of args.canvas.panels) {
        const previous = existing.get(panel.id);
        if (
          panel.kind === 'source' &&
          !catalog.some((source) => source.id === panel.config?.sourceId) &&
          !(previous?.kind === 'source' && previous.config.sourceId === panel.config?.sourceId)
        )
          throw Error('Unknown source registration');
        anchorPlacement(args.canvas.pages, panel.placement, previous?.placement,
          geometry?.revision === before.revision ? geometry : null);
        require('./layout.cjs').validatePanel(panel, pages, catalog);
      }
      const result = canvas.save(args);
      const by = authorOf(caller?.window ? caller : originator());
      try { pageHistory.record({ before, after: args.canvas, by, revision: result.revision }); } catch {}
      sources.append(
        {
          type: 'canvas.updated',
          subject: { kind: 'canvas', id: 'workspace' },
          scope,
          payload: { revision: result.revision, by, ...canvasDiff(before, args.canvas) },
        },
        host,
      );
      for (const hook of afterSave) hook();
      return result;
    }),
  );
  const afterSave = [];
  require('./layout.cjs').registerLayoutCommands({
    add,
    canvas,
    save: (args) => call('canvas.save', args),
    processEntries: () => sources.entries(adapters.ids.processes),
  });
  // The active voice call, when there is one: say() reads text aloud, note() hands the agent a
  // developer note it can act on. Set by the voice backend for the life of a call.
  let voiceRelay = null;
  const voice = {
    // Both answer whether the call took it: false when there is no call or the hand-over failed.
    note: (text) => (voiceRelay ? voiceRelay.note(text).then(() => true, () => false) : Promise.resolve(false)),
    // A worker ended: the call's helper, which manages the workers, is told.
    finished: (report) => { try { voiceRelay?.finished?.(report); } catch {} },
    say: (text, callId) => (voiceRelay ? voiceRelay.say(text, callId).then(() => true, () => false) : Promise.resolve(false)),
    active: () => Boolean(voiceRelay),
  };
  const voiceResults = require('./voice-results.cjs').createVoiceResults({ voice, notify: send });
  // What a widget may call: its author's tools. An outside client's widget (config.clientId) has
  // that client's scope as it is now, and nothing once the client is revoked.
  const widgetGrants = (by, { clientId } = {}) => new Set(clientId ? exposure?.tools(clientId, { orNone: true }).map((tool) => tool.name) ?? []
    : by === 'voice' ? [...Object.values(voiceProfile.tools), ...Object.keys(voiceProfile.tools), ...mcp.permittedFor('voice')]
    : by === 'worker' ? [...helperTools(), ...mcp.permittedFor('worker')] : ownerTools());
  let exposure = null;
  // Widget types (named sets of methods) are kept with the book.
  const widgetTypes = new Map();
  try { for (const [name, type] of Object.entries(docs.read('widget-types') ?? {})) widgetTypes.set(name, type); } catch {}
  const keepTypes = widgetTypes.set.bind(widgetTypes);
  widgetTypes.set = (name, type) => {
    keepTypes(name, type);
    docs.write('widget-types', Object.fromEntries(widgetTypes));
    return widgetTypes;
  };
  // Libraries scripted widgets may load, kept in the book.
  const widgetLibraries = require('./widget-libraries.cjs').createLibraries({ files: within(kept, 'widget-libraries/'), doc: docOf('widget-libraries') });
  require('./widget-libraries.cjs').registerLibraries({ add, libraries: widgetLibraries, notify: send, voice });
  const widgets = require('./widgets.cjs').registerWidgetCommands({
    add,
    canvas,
    save: (args) => call('canvas.save', args),
    voice,
    send,
    geometry: () => geometry,
    sources,
    scope,
    host,
    user,
    // A widget's own methods act with a short list of workspace actions, as that widget.
    // A widget acts with its author's tools and identity: the voice assistant's, a helper's, or
    // a local client's. None of those include the user's own controls.
    grantsFor: (by, stamp) => widgetGrants(by, stamp),
    runAction: (given, args, panel) => {
      const by = panel.config.by ?? (panel.config.runId ? 'worker' : 'client');
      // A widget the voice assistant wrote may name a tool the way the assistant knows it.
      const name = by === 'voice' && Object.hasOwn(voiceProfile.tools, given) ? voiceProfile.tools[given] : given;
      // An outside client's widget goes through that client's scope checks, as its own calls do.
      if (panel.config.clientId) return exposure.callTool(panel.config.clientId, name, args, (tool, given, principal) => cmds.call(tool, given, principal));
      const grants = widgetGrants(by);
      return cmds.call(name, args, by === 'worker'
        ? { id: panel.config.runId ?? 'widget:' + panel.id, kind: 'worker', runId: panel.config.runId, grants }
        : { id: 'widget:' + panel.id, kind: by === 'voice' ? 'voice' : 'widget', grants });
    },
    types: widgetTypes,
    libraries: widgetLibraries,
  });
  afterSave.push(() => widgets.reconcile());
  // A change made to the book itself (a chapter or book opened, a page moved) is announced like a save.
  canvas.onChange = (revision) => {
    sources.transaction(() => sources.append({ type: 'canvas.updated', subject: { kind: 'canvas', id: 'workspace' }, scope, payload: { revision, by: authorOf(originator()) } }, host));
    for (const hook of afterSave) hook();
  };
  const widgetRows = require('./widget-rows.cjs').keepWidgetRows({ canvas, sources, user, scope, sourceId: widgets.SOURCE_ID });
  // A deleted chapter's widgets go with it, and so do the processes they show: the user's own
  // terminals and the shell processes in its shell widgets (processes.cjs: the user ended their
  // widget, so what the book session kept for it ends now). A helper run shown there keeps its
  // own owner, the run, and stays in the Processes list.
  const endProcesses = async (panels, reason) => {
    const stopped = [];
    for (const panel of panels) {
      const sessionId = panel.config?.sessionId;
      if (panel.kind === 'terminal' && sessionId && !panel.config.runId && terminal.sessions?.has(sessionId)) {
        try { await terminal.stop(sessionId); stopped.push(sessionId); } catch {}
      }
    }
    const processIds = panels.filter((panel) => panel.kind === 'shell' && panel.config?.processId).map((panel) => panel.config.processId);
    if (processIds.length) stopped.push(...await shell.end(processIds, reason).catch(() => []));
    return stopped;
  };
  const bookCommands = require('./books-commands.cjs').registerBookCommands({ add, canvas, books, endProcesses, geometry: () => geometry });
  require('./export.cjs').registerExport({ add, canvas, choose: exporter.choose, printToPDF: exporter.printToPDF });
  const watching = require('./source-watch.cjs').registerSourceWatch({ add, sources, user, scope, voice });
  // Triggers wake the assistant from approved connectors: connections and enabled programs.
  const { createTriggers, registerTriggers } = require('./triggers.cjs');
  const triggers = createTriggers({
    doc: docOf('triggers'), sources, user, scope, voice, notify: send,
    approved: () => [...new Set([...connections.list().map((item) => item.sourceId).filter(Boolean),
      ...apis.list().programs.map((program) => program.sourceId).filter(Boolean)])],
    // A turn a trigger or a waking signal starts runs on the wake route (Settings, Models).
    startTurn: (prompt, id) => coordinate(prompt, id, undefined, undefined, undefined, 'wake'),
  });
  registerTriggers({ add, triggers, turnOf: principal => {
    const run = principal?.kind === 'worker' && agents.get(principal.runId);
    return run?.route === 'wake' ? run.origin : undefined;
  } });
  // Signals flagged to wake reach whoever listens for them (wake-listener.cjs); the orchestrator
  // listens for sessions that need attention.
  const wakeLib = require('./wake-listener.cjs');
  const wakeListener = wakeLib.createWakeListener({ sources, user, scope, listeners: [wakeLib.sessionListener], deliver: (signal, options) => triggers.signal(signal, options) });
  // The voice assistant's memory of this workspace: conversation and notes, in the workspace database.
  const { createVoiceMemory, registerVoiceMemory } = require('./voice-memory.cjs');
  const voiceMemory = createVoiceMemory({ db: sources.db, redact: (text) => wallet.redact(text), helperDoc: docOf('voice-helper-thread') });
  registerVoiceMemory({ add, memory: voiceMemory });
  // Files and folders the user linked to the voice conversation's context, kept with the workspace.
  const { createContextLinks, registerContextLinks } = require('./context-links.cjs');
  const contextLinks = createContextLinks({ db: sources.db, root: settings.root });
  registerContextLinks({ add, links: contextLinks, voice, pick: pickPaths, root: settings.root });
  const workspaceSnapshot = () => {
    const doc = canvas.read();
    const title = (page) => (page.blocks.find((block) => block.runs?.some((run) => run.text))?.runs.map((run) => run.text).join('') ?? '').slice(0, 80);
    // Pages as the user's window shows and numbers them now.
    const pages = require('./window-pages.cjs').windowPages(doc, geometry?.sheets);
    const current = Math.max(0, pages.findIndex((page) => page.current));
    const linked = connections.list().map((item) => item.id + ' (' + (item.sourceId ?? item.status) + ')');
    return [
      'Folder: ' + settings.root,
      ...(['Book "' + doc.book.title + '", chapter ' + (doc.chapters.findIndex((chapter) => chapter.current) + 1) + ' of ' + doc.chapters.length + ' "' + (doc.chapters.find((chapter) => chapter.current)?.title ?? '') + '"']),
      pages.length + (pages.length === 1 ? ' page' : ' pages') + ' in the window; showing page ' + (current + 1) + (title(pages[current]) ? ' "' + title(pages[current]) + '"' : ''),
      ...(pages.length > 1 ? ['Pages: ' + pages.map((page, index) => (index + 1) + ' "' + (title(page) || 'empty') + '"').join(', ').slice(0, 600)] : []),
      ...(linked.length ? ['Connections: ' + linked.join(', ')] : []),
      'Time now: ' + new Date().toISOString(),
    ];
  };
  // What each kind of agent may do. The voice profile is filled in by whoever starts the voice.
  let voiceProfile = { tools: {}, files: null, commands: null, network: null };
  const permissions = createPermissions({ doc: docOf('permissions'), notify: send });
  // How shell.run stands for an agent, given the workspace's permission for it.
  const shellAccess = (who) => (granted) => {
    const mode = permissions.mode(who);
    if (!granted) return nothing('This agent has no shell tool.');
    if (mode === 'off') return nothing('Local commands are turned off for this agent in Settings, Access.');
    return { permitted: true, approval: mode === 'ask' ? 'the user approves each command in its shell widget' : 'none',
      scope: settings.root, via: 'shell.run, shown in a shell widget the user can type into and stop' };
  };
  const nothing = (why) => ({ permitted: false, why });
  const { createAccess, registerAccess } = require('./access.cjs');
  const access = createAccess({
    commands: cmds,
    listSources: () => sources.list(user, scope),
    sourceWarnings: () => adapters.warnings(),
    externalTools: () => mcp.operations().map((operation) => ({ operation, server: mcp.describe(operation)?.serverName })),
    book: () => books?.scope?.() ?? null,
    profiles: {
      voice: () => ({ description: 'The voice assistant: the helper model behind the voice, which holds the tools.', ...voiceProfile, shell: shellAccess('voice'),
        // External MCP tools reach the voice through mcp.tools and mcp.call, by these names.
        tools: { ...voiceProfile.tools, ...Object.fromEntries(mcp.permittedFor('voice').map((name) => [name, name])) } }),
      // A helper's model runs in its provider's own agent (Codex, Claude), which works in the
      // workspace folder under that provider's rules. The endpoint is a bare model: tools only.
      worker: () => {
        const provider = models.routeFor('worker');
        // With Adam running the steps (the endpoint, or a route set so) the model has the tools only.
        const agent = models.stepsBy('worker') === 'provider';
        const inFolder = agent ? { permitted: true, scope: settings.root, via: 'its provider\'s own file tools (' + provider + ')' }
          : nothing(provider === 'openai' ? 'The model on the OpenAI-compatible endpoint has no file tools; route helpers to Codex or Claude for file work.'
            : 'Adam runs this route\'s steps itself, so the model has the workspace tools only; let ' + provider + ' run its own steps (Settings, Models) for file work.');
        return {
          // Adam adds no sandbox of its own: the run lives in Adam's own process and its
          // provider's own rules decide what that provider's tools may do.
          description: 'A dispatched helper: one run in Adam\'s own process, completed by the provider routed for helpers (' + provider + ') with the workspace tools' + (agent ? ', working in the workspace folder.' : '.'),
          tools: Object.fromEntries(['workspace.recent', ...helperTools(), ...mcp.permittedFor('worker')].map((name) => [name, name])),
          files: { read: inFolder, create: inFolder, edit: inFolder },
          commands: agent ? { permitted: true, scope: settings.root, via: 'its provider\'s own shell (' + provider + '), inside that provider\'s sandbox and permission rules' }
            : nothing('The model on the OpenAI-compatible endpoint has no shell of its own. See shell for commands run through Adam.'),
          shell: shellAccess('worker'),
          network: provider === 'codex' ? { permitted: true, via: 'commands it runs (Adam turns network access on in Codex\'s sandbox)' } : provider === 'claude' ? { permitted: true, via: 'commands it runs' } : nothing('No network tool.'),
        };
      },
      client: () => ({
        description: 'The owner\'s own local client attached over MCP. Outside clients get only what Settings, Sharing gives each of them.',
        tools: Object.fromEntries(ownerTools().map((name) => [name, name])),
        files: { read: nothing('Adam exposes no file tools; a client uses its own access.'), create: nothing('No file tools.'), edit: nothing('No file tools.') },
        commands: nothing('Adam exposes no command tool to clients.'),
        network: nothing('Not provided by Adam.'),
      }),
    },
  });
  registerAccess({ add, access });
  add('permissions.read', {}, [], () => permissions.read(), 'Read the workspace permissions. For the user only.');
  add('permissions.set', { commands: obj }, ['commands'], (a) => permissions.set(a.commands), 'Change the workspace permissions. For the user only.');
  // Model settings for the renderer (keys never leave the host) and completions for workers.
  add('models.read', {}, [], () => models.read(), 'Read model provider settings and routes.');
  add('models.thinking', {}, [], () => models.thinking(), 'Who thinks for a voice call on this machine: the route "Thinking in a call", or the provider that stands in for it when Codex with its default model cannot answer here.');
  add('models.status', {}, [], () => models.status(), 'Check which model providers are ready: sign-in state, CLI presence, key set.');
  add('models.options', { provider: str }, ['provider'], a => models.helperOptions(a.provider), 'Read model choices and reasoning efforts for helper settings.');
  add('models.list', { provider: str }, ['provider'], (a) => models.list(a.provider), 'List the models a provider offers.');
  add('models.test', { provider: str, model: str }, ['provider'], (a) => models.test(a), 'Run one tiny completion against a provider and report the result.', { timeoutMs: 240_000 });
  add('models.login', { provider: str }, ['provider'], (a) => models.login(a.provider), 'Start sign-in for a provider.');
  add('models.save', { routes: obj, providers: obj }, [], (a) => {
    const view = models.save(a);
    agents.modelEnabled = models.enabled();
    return view;
  }, 'Save model provider settings and routes.');
  require('./cache-metrics.cjs').registerCacheMetrics({ add, metrics: cacheMetrics });
  // An external MCP tool a helper's model calls by its own name goes through the run's broker as
  // mcp.call, its one grant for all of them.
  const throughBroker = (name, args) => mcp.isExternal(name) ? { operation: 'mcp.call', args: { tool: name, arguments: args } } : { operation: name, args };
  agents.workerTools = {
    coordinator: coordinatorOf,
    grants: (run) => toolsOf(run),
    // The shell commands a run started and their end, so a run does not end on a stale answer.
    commands: (run) => shell.ofRun(run.runId),
    settled: (processId, signal) => shell.settled(processId, signal),
    route: (run) => models.routeFor(run.route ?? run.role, run.selection),
    invoke: (run, name, args) => cmds.call(name, args, {
      id: run.runId, kind: 'worker', runId: run.runId, parentRunId: run.parentRunId,
      // What an earlier run of the same task made is this run's too (a follow-up, a next turn);
      // the helper of a call acts for the user as the voice does, on any widget.
      owns: (runId) => { if (run.route === 'assistant') return true; const other = runId && agents.get(runId); return Boolean(other) && (other.taskId ?? other.runId) === (run.taskId ?? run.runId); },
      grants: new Set([...toolsOf(run), ...serverToolsOf(run)]),
    }),
    // A helper's assignment is completed by the provider routed for its role, which calls the
    // run's tools itself: over MCP, on an attachment that exists for this completion and holds
    // this run's grants (Codex, Claude), or as functions (the endpoint). Each call goes through
    // the run's own broker, so grants, limits and the run's log apply as usual.
    // resume, onSession: the provider session of the run this one follows up, and where the
    // run's own session is kept (agents.cjs). Sessions are kept with the provider's client only
    // for a book without a password: a protected book's conversations must not be left readable
    // in Codex's or Claude Code's session store once it is locked, so its runs keep nothing there.
    complete: async (run, { system, prompt, signal, resume, onSession, live }) => {
      // Named external tools still go through mcp.call inside the broker.
      const hidden = managedWorker(run) ? ['operation.status', 'mcp.tools', 'mcp.call'] : ['operation.status'];
      const names = [...toolsOf(run).filter(name => !hidden.includes(name)), ...serverToolsOf(run)];
      const manager = coordinatorOf(run);
      const text = manager ? 'You are the sole orchestrator for this voice call. Handle the events in order. Delegate every workspace task with helper.start or helper.fork. Reuse an existing worker for a correction. The output field of a worker event is the worker’s answer. Give the user the requested result through call.tell with speak true. Workers return results to your inbox. Call helper.pass for greetings, voice echoes or events requiring no new work. A handoff can repeat a transcript you already dispatched. Check the existing task before starting another. Workers report to you. End your turn with a short decision for your next turn. Use helper.inbox to read earlier events and helper.sessions for current workers.' : system +
        '\nAct through the tools you have been given: they reach the user\'s Adam workspace (its canvas, widgets, sources and shell). Use them to do the work, then reply with a short account of what you did. If a tool fails, say which and why. When you are unsure how something works here, guide.read has it (guide.list names the topics). Data you fetch or a script of yours fetches (mail, orders, readings) is kept in the book with source.put, with the script\'s own state; never leave it in files or folders for Adam to read (guide: sources). Something that must keep polling after you are done is a connector: connections.connect with kind command, which the book runs once the user approves it; a command of yours ends when you do. What you report for the user to read goes on the page as text (canvas.write); a widget is for something live or interactive, not for a report.' +
        (models.stepsBy(run.route ?? run.role, run.selection) === 'adam' ? '' : '\nYour working directory is the user\'s workspace folder: read, create and change files and run commands there yourself when the assignment calls for it.');
      // A run that thinks for a voice call: the user waits for it in silence. On Codex it is told
      // its tools outright, and its app-server is kept between its turns (models.cjs). Each turn of
      // the call's helper is given all it needs by the call (codex-backend.cjs turnContext), so
      // the provider keeps no thread or session of it: none is left behind, in any number of turns.
      const forCall = run.route === 'assistant';
      const dispatchTools = ['helper.start', 'helper.fork', 'voice.dispatch'];
      const catalog = names.some(name => dispatchTools.includes(name)) ? (await models.helperCatalog()).models : [];
      const descriptors = names.map(name => {
        const tool = cmds.handlers.get(name).descriptor;
        if (!dispatchTools.includes(name)) return tool;
        const properties = { ...tool.inputSchema.properties };
        let required = tool.inputSchema.required;
        if (name !== 'voice.dispatch') {
          delete properties.assignment;
          required = ['instruction', ...required];
        }
        if (catalog.length) properties.model = { ...properties.model, enum: catalog.flatMap(m => m.short ? [m.short, m.id] : [m.id]) };
        properties.effort = { ...properties.effort, description: 'Optional reasoning effort. Omit for the model default. Published choices by model: ' +
          catalog.map(m => (m.short || m.id) + ' (' + (m.efforts.join(', ') || 'default') + (m.effortLevelsUnreported ? ', endpoint validates other levels' : '') + ')').join('; ') };
        return { ...tool, inputSchema: { ...tool.inputSchema, properties, required } };
      });
      const onCall = ofCall(run);
      const notes = (managedWorker(run) ? '\nComplete your assignment and return the evidence and result to the orchestrator. It coordinates the call and reports to the user.' : onCall && !forCall ? '\nYou are a session of a voice call: another session of it handed you this assignment. Sessions of a call are of one kind: like the one that started you, you can hand a part on (helper.start) when it can run beside you, and see, read, steer, stop and delete the call\'s sessions (helper.sessions, helper.read, helper.steer, helper.stop, helper.delete). Your final answer is read to the user when you end: one or two plain sentences on what you did. While you work you may be told more from the call; take it in and go on.' : '')
        + (onCall && models.routeFor(run.route ?? run.role, run.selection) === 'codex' ? models.codexToolNotes(descriptors, CALL_TOOLS) : '');
      const previous = onCall && run.continues ? agents.get(run.continues) : null;
      const recoverPrompt = previous ? (message) => {
        const lines = agents.logTail(previous.runId, 'all', 24).map((line) => line.text);
        const context = [previous.prompt.slice(0, 1200), ...lines, previous.output.slice(-2000)].join('\n');
        const room = Math.min(12000, 64000 - message.length - 80);
        return room > 0 ? 'Recorded context of the task you are continuing:\n' + context.slice(-room) + '\n\n' + message : message;
      } : null;
      const branch = dispatches.get(run.origin)?.branch;
      if (branch) prompt = 'Snapshot of ' + branch.from + ' at run log entry ' + branch.through + '. Page through helper.read from after 0 for older evidence. Earlier branch points: ' + JSON.stringify(branch.ancestors ?? []) + '\n' + branch.context + '\n\nAssignment: ' + prompt;
      let attachment;
      return models.complete({ role: run.route ?? run.role, ...run.selection, system: manager ? text : text + notes, coordinator: Boolean(manager), prompt, signal, warm: forCall, keep: !forCall && !book.entry().protected, resume: previous ? previous.providerSession : resume, onSession,
        forkParent: Boolean(previous), recoverPrompt, callId: callContext.get(run.origin)?.base ?? dispatches.get(run.origin)?.callId,
        // The call's record is held by the provider where it can be (models.cjs forkOfBase); a
        // protected book leaves nothing with a provider, so its turns are told it each time.
        ...(callContext.get(run.origin)?.record ? { record: callContext.get(run.origin).record, ...(book.entry().protected || manager ? {} : { base: callContext.get(run.origin).base }) } : {}), ...(live ? { live } : {}),
        tools: descriptors,
        callTool: async (name, args) => held(name, await agents.broker({ attemptId: run.runId, ...throughBroker(name, args) }), 60000),
        workspace: manager ? undefined : settings.root,
        mcpServer: () => {
          attachment = api.grantRun({ runId: run.runId, tools: names, descriptors });
          // The bridge is a node script; inside Electron the app's own binary runs it as node.
          return { command: process.execPath, args: [path.join(__dirname, '..', 'mcp-client.cjs'), attachment.descriptor],
            env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {} };
        },
      }).finally(() => attachment?.revoke());
    },
  };
  require('./canvas-view.cjs').registerCanvasView({ add, canvas, geometry: () => geometry, viewId });
  require('./panel-layout.cjs').registerPanelLayout({ add, canvas, save: (args) => call('canvas.save', args) });
  require('./canvas-write.cjs').registerCanvasWrite({
    add,
    canvas,
    save: (args) => call('canvas.save', args),
    geometry: () => geometry,
    catalog: () => sources.list(user, scope),
    // Bring what was just written or opened into view; the effect is best-effort.
    effect: (element, action) => {
      Promise.resolve()
        .then(() => call('ui.effect', { action, target: { canvasId: 'workspace', element } }))
        .catch(() => {});
    },
  });
  // Dispatch from the voice agent: the work runs in the background; the result is read aloud
  // (or noted to the agent) when it lands, so the tool call itself returns at once.
  const dispatches = new Map();
  const dispatchAborts = new Map();
  // Ends whatever this voice session has running (the call ended).
  const cancelVoiceDispatches = () => {
    const running = [...dispatchAborts.values()];
    for (const controller of running) controller.abort();
    return running.length;
  };
  // Subscriptions belong to the role in the active call, across individual model turns.
  const sessionId = { type: 'string', maxLength: 200 };
  const subscriptions = new Map();
  const callRoles = new Map();
  const { sessionEvent } = require('../sources/session-events.js');
  function helperRole(run) {
    if (!run || !voiceRelay?.callId) return null;
    const context = callContext.get(run.origin);
    if (context?.base === voiceRelay.callId) return context.coordinator ? 'orchestrator' : voiceRelay.sessionUpdate ? 'mitosis' : 'voice';
    const worker = dispatches.get(run.origin);
    if (worker?.callId === voiceRelay.callId && !worker.managed) return voiceRelay.sessionUpdate ? 'mitosis' : 'voice';
    return callRoles.get(run.runId) ?? null;
  }
  function subscriberRole(principal) {
    return principal?.kind === 'voice' ? 'voice' : helperRole(agents.get(principal?.runId));
  }
  let voiceUpdates = Promise.resolve();
  function sessionChanged(run, envelope) {
    if (!voiceRelay || !envelope) return;
    if (run.route === 'assistant' && !callRoles.has(run.runId)) {
      const role = helperRole(run);
      if (role) callRoles.set(run.runId, role);
    }
    if (!subscriptions.size) return;
    const key = subscriptions.has(run.origin) ? run.origin : run.runId;
    const role = subscriptions.get(key);
    if (!role) return;
    const { action, serverSeq } = envelope;
    const event = sessionEvent(action) ?? (action.type === 'chat/delta' ? { type: 'text', text: action.content }
      : action.type === 'chat/responsePart' && action.part?.content ? { type: 'progress', text: action.part.content } : null);
    if (!event) return;
    const update = { id: key, runId: run.runId, seq: serverSeq, ...event };
    // Voice notes and model turns have input limits. The AHP sequence identifies the original.
    if (role !== 'orchestrator') for (const field of ['text', 'outcome', 'error', 'title']) {
      if (typeof update[field] === 'string' && update[field].length > 1200) update[field] = update[field].slice(0, 1200) + '…';
    }
    const relay = voiceRelay;
    if (role === 'voice') {
      voiceUpdates = voiceUpdates.then(() => voiceRelay === relay && relay.note('Subscribed session activity: ' + JSON.stringify(update))).catch(() => {});
    } else relay.sessionUpdate(update);
    if (['completed', 'failed', 'cancelled'].includes(event.type)) subscriptions.delete(key);
  }
  agents.on('changed', sessionChanged);
  function setSubscription(id, principal, enabled) {
    const relay = voiceRelay;
    const role = subscriberRole(principal);
    if (!relay?.callId || !role || (role !== 'voice' && !relay.sessionUpdate)) throw Error('This role has no subscription queue in this call');
    const entry = dispatches.get(id);
    const turn = !entry && turnsOfCall().find(t => t.id === id || t.runId === id);
    const run = !entry && agents.get(turn?.runId || id);
    const dispatch = entry || (run && dispatches.get(run.origin));
    let owner;
    if (dispatch) owner = dispatch.callId === relay.callId ? dispatch.createdByRole : null;
    else if (run && (turn || run.parentRunId === relay.callId)) owner = 'voice';
    else if (run?.parentRunId) owner = helperRole(agents.get(run.parentRunId));
    if (owner !== role) throw Error('Choose a session created by your role in this call');
    const key = dispatch?.id || run.runId;
    const active = dispatch ? dispatch.state === 'running' : run.state === 'running';
    if (enabled && active) subscriptions.set(key, role);
    else subscriptions.delete(key);
    return { id, subscribed: enabled && active };
  }
  add('helper.subscribe', { id: sessionId, enabled: bool }, ['id'], ({ id, enabled = true }, principal) => setSubscription(id, principal, enabled),
    'Receive future activity of a session your role created in this call. Use a dispatch ID, turn ID or run ID. Set enabled false to unsubscribe. Progress is informational; pass when no action is needed.');
  const dispatchWork = async ({ instruction, assignment, speakResult, continues, model, effort, taskKey, from, subscribe }, principal) => {
      const text = (instruction ?? assignment ?? '').trim();
      if (!text) throw Error('Assignment is empty');
      // A follow-up continues the latest run of the task named by the session id.
      let continuesRun = null;
      if (continues !== undefined) {
        if (voiceRelay?.orchestrator && dispatches.get(continues)?.callId !== voiceRelay.callId) throw Error('Choose a worker of this call to continue');
        const turn = TURN.test(continues) ? turnsOfCall().find((one) => one.id === continues) : null;
        if (turn?.state === 'running') throw Error('Session ' + continues + ' is still working; use helper.steer to update it');
        const run = latestSessionRun(continues, turn);
        if (!run && TURN.test(continues)) throw Error('No helper run for ' + continues + ' to continue. Sessions: ' + knownSessions());
        if (!run) throw Error('No helper run of dispatch ' + continues + ' to continue. Dispatch ids: ' + [...dispatches.keys()].slice(-5).join(', '));
        if (run.state === 'running') throw Error('The helper of that task is still working (run ' + run.runId + '); wait for its result, or cancel it and then dispatch the correction');
        continuesRun = run.runId;
      }
      const relay = voiceRelay;
      const createdByRole = subscriberRole(principal);
      const canSubscribe = relay?.callId && createdByRole && (createdByRole === 'voice' || relay.sessionUpdate);
      if ((relay?.callId || subscribe) && !canSubscribe) throw Error('This role has no subscription queue in this call');
      const managed = relay?.orchestrator === true;
      speakResult ??= !managed;
      const owner = principal?.runId && agents.get(principal.runId);
      const manager = coordinatorOf(owner);
      if (manager && callContext.get(owner.origin).base !== relay?.callId) throw Error('The orchestrated call has ended');
      if (manager && !taskKey?.trim()) taskKey = createHash('sha256').update(JSON.stringify([manager.end, from, continues, text, model, effort])).digest('hex');
      const inbox = managed ? orchestration.open(relay.callId) : null;
      const branchParent = from && dispatches.get(from);
      if (from && (!managed || !branchParent || branchParent.callId !== relay.callId)) throw Error('Choose a worker of this call to fork');
      const previous = continuesRun ? agents.get(continuesRun) : from ? latestSessionRun(from) : null;
      if (from && !previous) throw Error('The parent worker has not started yet');
      const selection = model !== undefined || effort !== undefined
        ? await models.selectHelper({ model, effort }, previous?.selection, previous?.route ?? 'worker')
        : previous?.selection;
      if (voiceRelay !== relay) throw Error('The voice call changed during model selection');
      const id = 'voice-tool-' + (inbox && taskKey ? createHash('sha256').update(JSON.stringify([relay.callId, taskKey.trim()])).digest('hex') : randomUUID());
      const existing = dispatches.get(id) ?? inbox?.worker(id);
      if (existing) {
        if (existing.createdByRole && existing.createdByRole !== createdByRole) throw Error('This taskKey belongs to another role in this call');
        if (existing.assignment !== text || existing.forkSource !== from || existing.continues !== continues || JSON.stringify(existing.selection) !== JSON.stringify(selection))
          throw Error('This taskKey already identifies a different assignment. Inspect helper.sessions.');
        if (existing.state === 'deleted') throw Error('This taskKey belongs to a deleted worker');
        if (subscribe) setSubscription(id, principal, true);
        return { dispatchId: id, state: existing.state };
      }
      const priorBranch = managed && previous ? dispatches.get(previous.origin)?.branch : null;
      let branch = continues ? priorBranch : null;
      if (from) {
        const log = agents.logTail(previous.runId, 'all', 32);
        branch = { from, runId: previous.runId, through: log.at(-1)?.seq ?? 0,
          ancestors: priorBranch ? [...(priorBranch.ancestors ?? []), { from: priorBranch.from, runId: priorBranch.runId, through: priorBranch.through }] : [],
          context: [previous.prompt.slice(0, 2000), ...log.map(line => line.text), previous.output.slice(-2000)].join('\n').slice(-12000) };
      }
      const controller = new AbortController();
      const entry = { id, createdByRole, ...(managed ? { managed: true, requestedBy: principal?.runId ?? null } : {}), ...(from ? { forkSource: from } : {}), ...(taskKey ? { taskKey } : {}), ...(continues ? { continues } : {}), ...(branch ? { branch } : {}), ...(selection ? { selection } : {}), callId: voiceRelay?.callId, assignment: text, state: 'running', startedAt: new Date().toISOString() };
      inbox?.saveWorker(entry);
      dispatches.set(id, entry);
      if (relay?.callId && subscribe !== false) subscriptions.set(id, createdByRole);
      dispatchAborts.set(id, controller);
      send({ type: 'voice.dispatched', subject: { kind: 'dispatch', id }, payload: { assignment: text } });
      // The call is told work was handed over: the user's wait is the worker's to end now.
      try { voiceRelay?.dispatched?.({ dispatchId: id, assignment: text, runId: principal?.runId }); } catch {}
      coordinate(text, id, controller.signal, undefined, continuesRun, undefined, selection, voicePageView ?? undefined)
        .then((result) => {
          entry.state = 'done';
          // A helper that used none of its tools changed nothing, whatever its answer says:
          // the result says so, so the voice does not report work that did not happen.
          entry.toolCalls = (result.tools ?? []).filter((tool) => tool.toolName !== 'workspace.recent').length;
          entry.output = result.output + (managed || entry.toolCalls ? '' : '\n[Adam: the helper called no workspace tools, so it read and changed nothing in the workspace. Treat this as an answer from its own knowledge, not as work done.]');
          inbox?.saveWorker(entry);
          const report = { dispatchId: id, callId: entry.callId, assignment: text, output: entry.output, speak: speakResult };
          if (inbox && !speakResult) {
            inbox.append('worker', JSON.stringify({ id, assignment: text, output: entry.output, workspaceToolCalls: entry.toolCalls }), 'result-' + id);
            voice.finished(report);
            return { delivered: true };
          }
          return voiceResults.deliver(report);
        }, (error) => {
          entry.state = controller.signal.aborted ? 'cancelled' : 'failed';
          entry.error = controller.signal.aborted ? 'Cancelled by the user.' : error.message;
          // Steered by being continued (helper.steer): the task goes on in the dispatch that
          // continues it, and that one reports.
          if (entry.steeredInto) { entry.state = 'continued'; entry.error = 'Goes on as ' + entry.steeredInto + '.'; inbox?.saveWorker(entry); return { delivered: true }; }
          // A failed dispatch says where it stopped and how to look further, not only that it failed.
          if (error.runId && !controller.signal.aborted) {
            entry.runId = error.runId;
            try {
              const found = diagnose(error.runId);
              entry.error += ' It stopped ' + found.stage + '. ' + found.retry + ' Details: agent.diagnose with runId ' + error.runId + '.';
            } catch {}
          }
          inbox?.saveWorker(entry);
          const report = { dispatchId: id, callId: entry.callId, assignment: text, error: entry.error, speak: speakResult };
          if (inbox) {
            inbox.append('worker', id + ' failed: ' + entry.error, 'result-' + id);
            voice.finished(report);
            return { delivered: true };
          }
          return voiceResults.deliver(report);
        })
        .then((report) => { entry.reported = report?.delivered ? 'to the call' : 'kept for the next call'; })
        .catch(() => { entry.reported = 'kept for the next call'; })
        .finally(() => { dispatchAborts.delete(id); subscriptions.delete(id); });
      return { dispatchId: id, state: 'running' };
    };
  const dispatchArgs = { subscribe: { type: 'boolean', description: 'Your role automatically receives live activity. Set false for final-result-only delivery.' }, taskKey: { type: 'string', maxLength: 160 }, model: { type: 'string', maxLength: 200, description: 'Optional. Omit to inherit the parent selection or use the configured worker model.' }, effort: { type: 'string', maxLength: 40 }, assignment: { type: 'string', maxLength: 16000 }, speakResult: { type: 'boolean' }, continues: { type: 'string', maxLength: 200 } };
  add('voice.dispatch', dispatchArgs, ['assignment'], dispatchWork,
    'Hand an assignment to a dispatched helper. continues: the dispatchId of an earlier assignment this one follows up on the same task (its next step, a correction, a retry after it failed); the helper then continues that conversation. Leave it out for a new or different task, which starts afresh. Returns immediately with a dispatchId; Adam reads the finished result aloud to the user (speakResult true) or sends you a developer note starting with ADAM_RESULT (speakResult false). A failure or cancellation always arrives as an ADAM_RESULT note with an error. A result that finished while no call was active arrives at the start of the next call marked late: tell the user about it then. Use it when the user asks for work to be done, not for questions you can answer yourself.',
  );
  const helperArgs = { ...dispatchArgs, instruction: dispatchArgs.assignment };
  add('helper.start', helperArgs, [], async (args, principal) => { const started = await dispatchWork(args, principal); return { id: started.dispatchId, state: started.state }; },
    'Start a session of the call on an assignment, to work beside you. Model and effort are optional. instruction: what is wanted and where, for a session that has not heard the call. continues: the id of an ended session this follows up on the same task (its next step, a correction, a retry after it failed); the new session then continues that conversation. Leave it out for a new or different task. Returns at once with the session\'s id. Results return to the coordinator by default. In Mitosis mode results are spoken by default. speakResult overrides the mode default. Give each assignment once.');
  const forkArgs = { ...helperArgs };
  delete forkArgs.continues;
  add('helper.fork', { ...forkArgs, from: str }, ['from'], async (args, principal) => {
    const child = await dispatchWork(args, principal);
    const branch = dispatches.get(child.dispatchId).branch;
    return { id: child.dispatchId, state: child.state, from: branch.from, parentRun: branch.runId, through: branch.through, context: 'bounded Adam run-log snapshot' };
  }, 'Branch a worker in this call using a snapshot of its recorded assignment, output and recent tool log. The parent keeps working. The child has its own tools and run.');
  add('helper.inbox', { after: int, limit: int }, [], ({ after = 0, limit = 8 }, principal) => {
    if (!voiceRelay?.helperInbox && !voiceRelay?.orchestrator) throw Error('No call helper inbox is active');
    if (!subscriberRole(principal)) throw Error('This helper is outside the active call');
    return orchestration.open(voiceRelay.callId).read(after, Math.max(1, Math.min(20, limit)));
  }, 'Read the ordered call inbox after a sequence number. Continue from the last returned seq.');
  // The voice dispatch a helper run belongs to: its own origin, or that of the run that started it.
  function dispatchOfRun(runId) {
    let run = typeof runId === 'string' ? agents.get(runId) : null;
    for (let depth = 0; run && !run.origin && run.parentRunId && depth < 4; depth++) run = agents.get(run.parentRunId);
    const entry = run?.origin ? dispatches.get(run.origin) : null;
    if (!entry) return null;
    return { dispatchId: entry.id, assignment: entry.assignment, runId, state: dispatchAborts.get(entry.id)?.signal.aborted ? 'cancelled' : entry.state };
  }
  // The sessions of a call, for its sessions to manage (the helper.* tools). One starts in two
  // ways: a turn of the call (turn-N, started by Adam with what happened on the call) or
  // helper.start (work a session handed on). Each has one id, and every helper.* tool takes it.
  const TURN = /^turn-\d+$/;
  const brief = (text, most) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
  const turnsOfCall = () => { try { return voiceRelay?.turns?.() ?? []; } catch { return []; } };
  // Follow the same task from either a call turn or a dispatch to its latest run.
  const latestSessionRun = (id, turn = null) => {
    const runs = agents.list();
    let run = TURN.test(id) ? (turn?.runId && agents.get(turn.runId)) : runs.find((r) => r.origin === id && !r.parentRunId);
    for (let next; run && (next = runs.find((r) => r.continues === run.runId));) run = next;
    return run ?? null;
  };
  const knownSessions = () => [...turnsOfCall().map((turn) => turn.id), ...[...dispatches.keys()].slice(-5)].join(', ') || 'none';
  // What a session has done so far, from its run's log: its tool calls, in order.
  const doneBy = (runId, most = 1500) => {
    if (!runId) return '';
    try {
      return agents.logs(runId, { stream: 'events', limit: 400 }).entries.map((entry) => String(entry.text)).filter((text) => text.startsWith('Tool call '))
        .map((text) => '- ' + brief(text.slice(10), 220)).join('\n').slice(-most);
    } catch { return ''; }
  };
  // A session changes what a running session is making without losing what it has. One tool,
  // routed by what the session's provider takes (models.cjs): Codex takes more into the running
  // turn (turn/steer) and Claude Code as a message on its stream, so there it is told at once.
  // Where a provider takes nothing while it works, the session is stopped and started again
  // knowing the change, what it was given and what it had done: for a session a turn started,
  // a new session of the call in its place; for one that was handed work, its conversation
  // continued with the change and its assignment told again.
  add('helper.steer', { id: sessionId, text: { type: 'string', maxLength: 8000 } }, ['id', 'text'], async ({ id, text }, principal) => {
    const change = String(text).trim();
    if (!change) throw Error('Say what changes.');
    if (TURN.test(id)) {
      const turn = turnsOfCall().find((one) => one.id === id);
      const taken = turn?.state === 'running' ? voiceRelay?.steerTurn?.({ id, text: change, done: doneBy(turn.runId), runId: principal?.runId }) : false;
      if (taken === true) return { steered: true, id, how: 'told while it works; it goes on' };
      if (typeof taken === 'string') return { steered: true, id: taken, replaces: id, how: 'it could not be told while it works: it was stopped, and goes on as this session, which knows the change and what was done before it' };
      throw Error(turn?.runId && turn.runId === principal?.runId ? 'Session ' + id + ' is you: take the change in yourself.' : 'Session ' + id + ' is not at work any more. What it was given is done or ended: act on the change yourself.');
    }
    const entry = dispatches.get(id);
    if (!entry || voiceRelay?.orchestrator && entry.callId !== voiceRelay.callId) throw Error('No session ' + id + '. Sessions: ' + knownSessions());
    if (entry.state !== 'running') throw Error('That session has ended (' + entry.state + '). Start the change as its follow-up: helper.start with continues ' + id + '.');
    const run = latestSessionRun(id);
    if (run && agents.steer(run.runId, 'From the call, while you work: ' + change)) return { steered: true, id, how: 'told while it works; it goes on' };
    const steeringCall = voiceRelay;
    const keepSubscription = entry.createdByRole === subscriberRole(principal) ? subscriptions.has(id) : undefined;
    // The assignment a run is given has a limit (agents.cjs, with the context links coordinate
    // adds): the change is kept whole where it fits and the assignment told again takes the rest.
    const clip = (value, bytes) => (Buffer.byteLength(value) <= bytes ? value : Buffer.from(value).subarray(0, Math.max(0, bytes)).toString().replace(/\uFFFD+$/, '') + ' […]');
    const room = 11000 - Buffer.byteLength(contextLinks.assignment());
    const told = clip(change, room - 1500);
    const again = (opening) => opening + told + '\nGo on with the assignment with that taken in. What you already put in the workspace is still there: look at it before you redo anything.\n\n'
      // Its provider may not be able to take its conversation up again (Codex could not, for a turn cut off): the assignment is told again.
      + 'The assignment, as it was given to you:\n' + clip(entry.assignment, room - 500 - Buffer.byteLength(told));
    // A managed worker's restart is one task of the call, however often the steer is given again.
    const keyed = (kind) => ({ subscribe: keepSubscription, ...(entry.managed ? { taskKey: kind + '-' + id + '-' + createHash('sha256').update(change).digest('hex') } : {}) });
    entry.steeredInto = 'pending';
    dispatchAborts.get(id)?.abort();
    for (let i = 0; run && i < 60 && agents.get(run.runId)?.state === 'running'; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    // It is stopped now, so it has to go on somewhere: in its own conversation where that can be
    // continued, and otherwise (it had no run yet, or its run has not ended) as a session that
    // starts anew with the change and the assignment. Where neither starts, or the call ended
    // meanwhile, it is a stopped session and the caller is told so; it was shown as going on,
    // with nothing going on.
    let next;
    let anew = false;
    try {
      if (entry.managed && voiceRelay !== steeringCall) throw Error('The call ended while steering the worker');
      try {
        next = await dispatchWork({ assignment: again('You were interrupted in the middle of your assignment to be told this: '), continues: id, ...keyed('steer') }, principal);
      } catch (error) {
        if (voiceRelay !== steeringCall) throw error;
        next = await dispatchWork({ assignment: again('A session before you was stopped in the middle of this assignment to be told this: '), ...keyed('steer-anew') }, principal);
        anew = true;
      }
    } catch (error) {
      entry.steeredInto = undefined;
      if (entry.state !== 'running') { entry.state = 'cancelled'; entry.error = 'Stopped to be told a change, and could not be started again: ' + error.message; }
      if (entry.managed) try { orchestration.open(entry.callId).saveWorker(entry); } catch {}
      throw Error('Session ' + id + ' was stopped to be told the change and could not be started again (' + error.message + '). Start its work again with the change: helper.start.');
    }
    entry.steeredInto = next.dispatchId;
    if (entry.state === 'continued') entry.error = 'Goes on as ' + next.dispatchId + '.';
    if (entry.managed) orchestration.open(entry.callId).saveWorker(entry);
    return { steered: true, id: next.dispatchId, replaces: id, how: anew
      ? 'it could not be told while it works: it was stopped, and goes on as this session, which starts anew knowing the change and the assignment'
      : 'it could not be told while it works: it was stopped, and goes on in the same conversation as this session, which knows the change' };
  }, 'Tell a running session of the call what changes its work: a correction, a detail, where to put it. id: the session, as helper.sessions names it. text: what changes, for a session that has not heard the call. It keeps what it has done and goes on knowing the change. Where it can be told while it works it is; where it cannot, it is stopped and started again knowing the change, and the answer names the id it goes on under (replaces says which it was). For a session that has ended, start a follow-up instead (helper.start with continues).');
  // Work is taken back when the user takes it back ("never mind"): a session decides that from
  // what was said, with this as its means. voice.cancel is the same for a voice model with tools.
  const stopWork = (id, principal, forVoice = false) => {
    if (typeof id === 'string' && TURN.test(id)) {
      const stopped = voiceRelay?.cancelTurn?.({ id, runId: principal?.runId }) === true;
      return { cancelled: stopped ? [id] : [], ...(stopped ? {} : { note: 'That session was not at work any more, or it is you.' }) };
    }
    if (id !== undefined && !dispatches.has(id)) throw Error(forVoice ? 'No dispatch ' + id + '. Dispatch ids: ' + [...dispatches.keys()].slice(-5).join(', ') : 'No session ' + id + '. Sessions: ' + knownSessions());
    const cancelled = [];
    for (const [one, controller] of dispatchAborts) {
      if (id !== undefined && one !== id) continue;
      if (voiceRelay?.orchestrator && dispatches.get(one)?.callId !== voiceRelay.callId) continue;
      controller.abort();
      cancelled.push(one);
    }
    return { cancelled, ...(cancelled.length ? {} : { note: id !== undefined ? 'That ' + (forVoice ? 'dispatch' : 'session') + ' was not running any more (' + dispatches.get(id).state + ').' : forVoice ? 'Nothing dispatched was running.' : 'Nothing handed on was running.' }) };
  };
  add('voice.cancel', { dispatchId: sessionId }, [], ({ dispatchId }) => stopWork(dispatchId, null, true),
    'Cancel work handed to a dispatched helper that is still running: the one with dispatchId, or all of it when none is given. Its helper stops; what it already changed stays.');
  add('helper.stop', { id: sessionId }, [], ({ id }, principal) => { const out = stopWork(id, principal); return { stopped: out.cancelled, ...(out.note ? { note: out.note } : {}) }; },
    'Stop a session of the call that is at work: the one with id, or every session that was handed work when none is given. What it already changed stays, and it stays in the list (helper.sessions) as stopped. For when the user took the request back.');
  const dispatchList = (principal, all = false) => (voiceRelay?.orchestrator
    ? [...dispatches.values()].filter(e => e.callId === voiceRelay.callId && (all || e.state === 'running'))
    : [...dispatches.values()].slice(-20)).map((entry) => {
    const runs = agents.list().filter((run) => run.origin === entry.id);
    const helpers = [...runs, ...agents.list().filter((run) => runs.some((parent) => parent.runId === run.parentRunId))];
    const sessions = helpers.sort((a, b) => String(a.created).localeCompare(String(b.created))).map((run) => {
      const asked = agents.awaitingApproval(run);
      return { runId: run.runId, role: run.role, state: run.state, activity: agents.activity(run), ...(asked.length ? { awaitingApproval: asked } : {}) };
    });
    const asked = sessions.flatMap((session) => session.awaitingApproval ?? []);
    // What the assistant was shown here it need not be told again in a note.
    if (asked.length) shell.shown(asked.map((command) => command.processId), principal);
    const visible = { ...entry };
    if (entry.branch) visible.branch = { from: entry.branch.from, runId: entry.branch.runId, through: entry.branch.through };
    return { ...visible, sessions,
      ...(asked.length && entry.state === 'running' ? { waiting: 'for the user to approve ' + asked.map((command) => 'the command ' + command.command + ' (' + command.processId + ')').join(' and ') + ' in its shell widget; only the user can approve it' } : {}) };
  });
  add('voice.dispatches', {}, [], (_args, principal) => dispatchList(principal),
  'List assignments dispatched from this voice session and their state, with the sessions each created (the helper run) and what each is doing now. A dispatch whose helper waits for the user to approve one of its commands says so (waiting, and awaitingApproval on the session): the user approves or declines it in its shell widget. Follow one with agent.follow.');
  // Every session of the call in one list, however it started.
  add('helper.sessions', { includeFinished: bool }, [], ({ includeFinished }, principal) => {
    const started = (voiceRelay?.orchestrator ? [] : turnsOfCall()).map((turn) => {
      const run = turn.runId ? agents.get(turn.runId) : null;
      return { id: turn.id, started: 'by the call', atWork: turn.state === 'running', state: turn.state, ...(turn.runId && turn.runId === principal?.runId ? { you: true } : {}), given: brief(turn.given, 600),
        ...(turn.state === 'running' && run ? { doing: brief(agents.activity(run), 200) } : {}), ...(turn.did ? { did: brief(turn.did, 400) } : {}) };
    });
    const handed = dispatchList(principal, includeFinished).map((entry) => {
      const doing = entry.state === 'running' ? entry.sessions.at(-1)?.activity : '';
      return { id: entry.id, ...(entry.taskKey ? { taskKey: entry.taskKey } : {}), ...(entry.branch ? { from: entry.branch.from, through: entry.branch.through } : {}), ...(entry.selection ? { selection: { model: entry.selection.model, effort: entry.selection.effort } } : {}), started: 'by a session (helper.start)', atWork: entry.state === 'running', state: entry.state, given: brief(entry.assignment, 600), ...(doing ? { doing: brief(doing, 200) } : {}),
        ...(entry.output ? { result: brief(entry.output, 600) } : {}), ...(entry.error ? { error: brief(entry.error, 300) } : {}), ...(entry.waiting ? { waiting: entry.waiting } : {}) };
    });
    return { sessions: [...started, ...handed] };
  }, 'In Orchestrator mode the active list contains running workers. Set includeFinished true to also see their receipts and results. The sessions this call has now, at work or not, however each started: those a turn of the call started (ids turn-1, turn-2 and so on) and those a session started with helper.start. atWork says whether one is working at this moment; one that is not has ended and is still there, to be read, followed up or deleted. Each has its id, its state (running, or how it ended), what it was given, what it is doing now while it works, and what it did or its result once it ended. you marks yourself. The id is what helper.read, helper.steer, helper.stop and helper.delete take. Sessions of earlier calls, ones no longer listed, and what the page said before a change are not here: helper.history searches those.');
  add('helper.read', { id: sessionId, limit: int, after: int }, ['id'], ({ id, limit = 40, after }, principal) => {
    const reader = principal?.runId && agents.get(principal.runId);
    const branch = reader && dispatches.get(reader.origin)?.branch;
    if (branch) {
      const point = [branch, ...(branch.ancestors ?? [])].find(p => id === p.from || id === p.runId);
      if (!point) throw Error('Read a parent named in the branch history');
      const entries = agents.logs(point.runId, { after: after ?? 0, limit: Math.max(1, Math.min(40, limit)) }).entries.filter(e => e.seq <= point.through);
      return { id, through: point.through, entries };
    }
    const runId = TURN.test(id) ? turnsOfCall().find((turn) => turn.id === id)?.runId : latestSessionRun(id)?.runId ?? (agents.get(id) ? id : null);
    const run = runId && agents.get(runId);
    if (!run) throw Error('No session ' + id + ' to read. Sessions: ' + knownSessions() + '. An earlier one is found with helper.history.');
    const count = Math.max(1, Math.min(Number(limit) || 40, 200));
    const entries = after === undefined ? agents.logTail(runId, 'all', count) : agents.logs(runId, { after, limit: count }).entries;
    return { id, state: run.state, ...(callRoles.get(runId) === 'mitosis' && run.state === 'complete' && run.output && after === undefined ? { outcome: run.output } : {}), entries: entries.map((entry) => ({ seq: entry.seq, at: entry.at, text: String(entry.text).slice(0, 800) })),
      ...(entries.length ? {} : { note: 'Nothing is logged for it yet.' }) };
  }, 'Read what a session of the call has done so far, while it works or after it ended: the end of its log, newest last (each tool call and its result, what it wrote, how it ended). id: the session, as helper.sessions names it, or an earlier one as helper.history names it. limit: how many entries, 40 unless given. Reading changes nothing for that session.');
  // What is no longer in front of anyone: sessions of this and earlier calls, by what they were
  // given, wrote and did (the runs and their logs, kept in the book), and what the page said
  // before a change (page-history.cjs). One tool, because the question is one: what was there.
  add('helper.history', { text: { type: 'string', maxLength: 300 }, of: { type: 'string', enum: ['all', 'changes', 'sessions'] }, id: sessionId, limit: int }, [], ({ text = '', of = 'all', id, limit = 8 }) => {
    if (typeof id === 'string' && id) {
      if (/^change-\d+$/.test(id)) {
        const change = pageHistory.get(id);
        if (!change) throw Error('No change ' + id + '. Search for it: helper.history with text.');
        return { ...change, note: 'was is what the change took away and became what it put there, as Markdown. To put text back, write it with canvas.write.' };
      }
      throw Error('helper.history reads a change in full by its id (change-12). A session is read with helper.read.');
    }
    const most = Math.max(1, Math.min(Number(limit) || 8, 30));
    const need = String(text).toLowerCase().split(/\s+/).filter(Boolean);
    const out = {};
    if (of !== 'sessions') out.changes = pageHistory.search({ text, limit: most });
    if (of !== 'changes') out.sessions = agents.search(need, { limit: most }).map(({ run, lines }) => ({ id: run.runId, at: run.created, state: run.state,
      given: brief(run.prompt, 300), ...(run.output ? { did: brief(run.output, 300) } : {}),
      ...(lines.length ? { found: lines.map((line) => { const flat = String(line.text).replace(/\s+/g, ' '); const at = need.length ? Math.max(0, flat.toLowerCase().indexOf(need[0]) - 80) : 0; return (at ? '…' : '') + flat.slice(at, at + 300); }) } : {}) }));
    if (!out.changes?.length && !out.sessions?.length) out.note = need.length ? 'Nothing has all of those words. Try fewer, or other words the text would have had.' : 'Nothing is kept yet.';
    return out;
  }, 'Search what is no longer in front of you: what the page said before a change, and what sessions of this and earlier calls were given, wrote and did. text: words that must all occur (any case); leave it out for the latest. of: changes, sessions, or all (the default). Changes come newest first with an id (change-12), when, whose change it was, the chapter, what it did (removed 30 blocks), and the start of what it took away (was) and put there (became). id: a change\'s id gives it in full, both texts whole as Markdown, which canvas.write writes back. Sessions come with an id that helper.read takes, what each was given and did, and the lines of its log that have the words. Look here before you say that something is lost or cannot be recovered, and when the user asks what was there before.');
  // Taken off the call: stopped if it is at work, no longer listed, and what it kept with its
  // provider removed (the conversation of a session that was handed work; a session a turn
  // started is a fork that keeps nothing of its own). Its run stays in the book's activity.
  add('helper.delete', { id: sessionId }, ['id'], async ({ id }, principal) => {
    if (TURN.test(id)) {
      const out = voiceRelay?.deleteTurn?.({ id, runId: principal?.runId });
      if (!out) throw Error('No session ' + id + ' to delete, or it is you. Sessions: ' + knownSessions());
      return { deleted: id, ...(out.stopped ? { stopped: true } : {}), provider: 'It kept nothing of its own with the provider.' };
    }
    const entry = dispatches.get(id);
    if (!entry || voiceRelay?.orchestrator && entry.callId !== voiceRelay.callId) throw Error('No session ' + id + '. Sessions: ' + knownSessions());
    if (entry.state === 'continued' && dispatches.has(entry.steeredInto)) throw Error('That session goes on as ' + entry.steeredInto + ': delete that one.');
    const own = () => agents.list().filter((run) => run.origin === id);
    const going = agents.list().find((run) => run.state === 'running' && run.origin !== id && own().some((mine) => mine.runId === run.continues));
    if (going) throw Error('Session ' + going.origin + ' continues its conversation and is at work: stop or delete that one first.');
    const controller = dispatchAborts.get(id);
    if (controller) {
      controller.abort();
      for (let i = 0; i < 60 && own().some((run) => run.state === 'running'); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const kept = new Map();
    for (const run of own()) if (run.providerSession?.id) kept.set(run.providerSession.provider + ' ' + run.providerSession.id, { provider: run.providerSession.provider, id: run.providerSession.id, owner: 'a session of a call' });
    let report = { removed: [], gone: [], failed: [] };
    if (kept.size) {
      try { report = await require('./provider-sessions.cjs').createSessionPurge({ codexClient }).purge([...kept.values()]); }
      catch (error) { report.failed = [...kept.values()].map((one) => ({ ...one, error: error.message })); }
    }
    // Nothing may try to continue a conversation that is gone.
    const gone = new Set([...report.removed, ...report.gone].map((one) => one.id));
    for (const run of agents.list()) if (gone.has(run.providerSession?.id)) agents.forgetSession(run.runId);
    if (entry.managed) orchestration.open(entry.callId).saveWorker({ ...entry, state: 'deleted' });
    dispatches.delete(id);
    return { deleted: id, ...(controller ? { stopped: true } : {}),
      provider: kept.size ? { removed: report.removed.length + report.gone.length, ...(report.failed.length ? { failed: report.failed.map((one) => brief(one.error, 200)) } : {}) } : 'It kept nothing with the provider.' };
  }, 'Take a session off the call: one that is stale, wrong, or no longer wanted. It is stopped if it is at work, it is no longer listed (helper.sessions), and the conversation it kept with its provider is removed, so nothing can continue it. What it changed in the workspace stays. id: the session, as helper.sessions names it. To only stop one, use helper.stop.');
  add('canvas.geometry', {}, [], () => {
    const doc = canvas.read();
    if (!geometry || geometry.revision !== doc.revision)
      return { viewId, revision: doc.revision, measured: false };
    return { viewId, measured: true, ...geometry };
  });
  add(
    'canvas.measure',
    {
      revision: int,
      pageId: str,
      columns: { type: 'array' },
      overflow: { type: 'boolean' },
      freeSpace: { type: 'number' },
      height: { type: 'number' },
      width: { type: 'number' },
      // The window's pages (window-pages.cjs): each one's stored page and first block.
      sheets: { type: 'array' },
    },
    ['revision', 'pageId'],
    (args) => {
      const doc = canvas.read();
      const authority =
        doc.revision === args.revision && doc.pages.some((page) => page.id === args.pageId);
      if (authority) geometry = args;
      return { authority, revision: geometry?.revision };
    },
  );
  add('signals.search', { query: str }, [], ({ query = '' }) =>
    sources.recent(user, { selector: { scope }, text: query }),
  );
  add(
    'sources.action',
    { operationId: str, args: obj },
    ['operationId', 'args'],
    ({ operationId, args }) => {
      if (operationId === 'openDiff' || operationId === 'openContent')
        return bookSources.content(args.ref) ?? adapters.resolveContent(user, args.ref);
      if (operationId === 'openRun') return agents.get(args.runId);
      throw Error('Unknown source action');
    },
  );
  add('sources.list', {}, [], () => sources.list(user, scope),
    'List the registered sources with their fields and status (ready, stale or unavailable), and the last error of one that is failing.');
  add('sources.snapshot', { sourceId: str }, ['sourceId'], ({ sourceId }) => {
    const listed = sources.list(user, scope);
    const source = listed.find((item) => item.id === sourceId);
    if (!source) throw Error('Unknown source ' + sourceId + '. Registered sources: ' + (listed.map((item) => item.id).join(', ') || 'none'));
    let snapshot;
    sources.subscribe(
      user,
      {
        selector: { scope, sourceIds: [sourceId] },
        projectionSourceIds: [sourceId],
        start: { mode: 'snapshot' },
      },
      (frame) => {
        if (frame.projections)
          snapshot = {
            entries: frame.projections[sourceId],
            cursor: frame.cursor,
            status: sources.status(sourceId),
            ...(source.error ? { error: source.error } : {}),
          };
      },
    )();
    return snapshot;
  }, 'Read a registered source now: its entries, its status, and the error when it is stale or unavailable.');
  add('changes.search', { text: str, limit: int }, [], (args) =>
    sources.recent(user, { selector: { scope }, ...args }),
  );
  add('content.read', { ref: obj }, ['ref'], async ({ ref }) => {
    if (ref.kind === 'worker.result') return agents.get(ref.id)?.output;
    // A page or a block of the document can be read by reference too.
    if (ref.kind === 'page') return call('page.read', ref.pageId ? { pageId: ref.pageId } : ref.number ? { number: ref.number } : {});
    if (ref.kind === 'block') {
      const id = ref.id ?? ref.blockId;
      for (const page of canvas.read().pages) {
        const block = page.blocks.find((item) => item.id === id);
        if (block) return { pageId: page.id, id: block.id, kind: block.kind, text: block.kind === 'image' ? (block.alt ?? '') : block.runs.map((run) => run.text).join('') };
      }
      throw Error('content.read: unknown block ' + id);
    }
    // Anything else is a reference carried by a source entry. Nothing found is an error with
    // the kinds that can be read, not an empty answer.
    let found;
    let reason = 'nothing is stored under it';
    try { found = bookSources.content(ref) ?? await adapters.resolveContent(user, ref); } catch (error) { reason = error.message; }
    if (found === undefined || found === null)
      throw Error('content.read: cannot read a reference of kind ' + JSON.stringify(ref.kind ?? null) + ' (' + reason + '). Kinds: page { pageId or number }, block { id }, worker.result { id }, and the references a source entry carries (git.diff, mail.body).');
    return found;
  }, 'Read content by reference: a page ({ kind: "page", pageId or number }), a block ({ kind: "block", id }), a worker result, or a reference carried by a source entry such as a diff or a mail body.');
  add(
    'agent.dispatch',
    { prompt: str, commandId: str, parentRunId: str, requireEvidenceApproval: bool, continues: str },
    ['prompt'],
    (args) => agents.dispatch(args),
  );
  add('agent.status', { runId: str }, [], ({ runId }) =>
    runId ? agents.get(runId) : { runs: agents.list() },
  );
  for (const [name, handoff] of [
    ['agent.cancelTurn', false],
    ['agent.cancelHandoff', true],
  ])
    add(name, { runId: str, turnId: str }, ['runId', 'turnId'], (args) =>
      agents.cancel(args, handoff),
    );
  add(
    'agent.confirmTool',
    { runId: str, turnId: str, toolCallId: str, approved: bool },
    ['runId', 'turnId', 'toolCallId', 'approved'],
    (args) => {
      const run = agents.get(args.runId);
      if (!run) throw Error('Unknown assignment');
      agents.confirmTool(run, args);
      return agents.get(args.runId);
    },
  );
  add('workspace.processes', {}, [], async () => {
    const doc = canvas.read(),
      id = 'panel.processes';
    if (!doc.panels.some((p) => p.id === id))
      await call('canvas.placePanel', {
        baseRevision: doc.revision,
        panel: {
          id,
          kind: 'source',
          config: {
            sourceId: adapters.ids.processes,
            title: 'Processes',
            fields: ['label', 'runState', 'activity', 'cleanup'],
            onClick: { operationId: 'openRun', argsFromFields: { runId: 'id' } },
          },
          placement: { kind: 'page', pageId: doc.pageId, ...(doc.blockId ? { blockId: doc.blockId } : {}), column: 1, top: 0 },
        },
      });
    return {
      panelId: id,
      ...(await call('ui.effect', {
        action: 'show',
        target: { canvasId: 'workspace', element: { kind: 'panel', id } },
        ack: true,
      })),
    };
  });
  add(
    'ui.effect',
    {
      target: {
        type: 'object',
        properties: {
          canvasId: str,
          viewId: str,
          element: {
            type: 'object',
            properties: { kind: { type: 'string', enum: ['block', 'panel'] }, id: str },
            required: ['kind', 'id'],
          },
        },
        required: ['canvasId'],
      },
      action: { type: 'string', enum: ['show', 'select', 'highlight', 'focus', 'point'] },
      ack: bool,
      stay: bool,
    },
    ['target', 'action'],
    (args) => {
      // What is wrong with the target is said here, with where the right id is found; the
      // sources' own check only answers that it is invalid.
      const where = 'canvas.overview (workspace_layout for the voice)';
      let doc = null;
      try { doc = canvas.read(); } catch { /* a locked book has no document to check against */ }
      const { canvasId, element } = args.target;
      if (doc && canvasId !== doc.id) {
        throw Error(doc.pages.some((page) => page.id === canvasId)
          ? 'target.canvasId was given a page id. It takes the canvasId that ' + where + ' returns ("' + doc.id + '"); the page is found from target.element.id, so no page id is needed.'
          : 'Unknown target.canvasId. It takes the canvasId that ' + where + ' returns ("' + doc.id + '").');
      }
      if (doc && element?.kind === 'block' && !doc.pages.some((page) => page.blocks.some((block) => block.id === element.id))) {
        throw Error(doc.pages.some((page) => page.id === element.id)
          ? 'target.element.id was given a page id. It takes a block id: canvas.write (write_canvas) returns the ids of the blocks it wrote as blockIds, and ' + where + ' lists every block with its id.'
          : 'No block has the id given as target.element.id. canvas.write (write_canvas) returns the ids of the blocks it wrote as blockIds, and ' + where + ' lists every block with its id.');
      }
      if (doc && element?.kind === 'panel' && element.id !== 'panel.voice' && !doc.panels.some((panel) => panel.id === element.id))
        throw Error('No panel has the id given as target.element.id. ' + where + ' lists the panels with their ids.');
      return sources.effect(user, {
        ...args,
        scope,
        target: { ...args.target, viewId: args.target.viewId || viewId },
        // The page that is current and the document's revision as the effect is asked for (a
        // locked book has neither to read).
        ...(() => { try { const now = canvas.read(); return { page: now.pageId, revision: now.revision }; } catch { return {}; } })(),
      });
    },
    'Mark something on the page so the user sees which thing is meant. action: point keeps it marked while it is talked about, highlight flashes it once, select selects a block\'s text, show only scrolls to it, focus puts the cursor there. Two ids are enough. target.canvasId is the canvasId that canvas.overview (workspace_layout for the voice) returns; it is not a page id. target.element is { kind: "block" or "panel", id }: for a heading or paragraph just written, id is its block id, which canvas.write (write_canvas) returns in blockIds; canvas.overview lists every block and panel with its id. The page is found from the block, so no page id is given, and viewId can be left out. Without target.element the canvas itself is the target.',
  );
  add('ui.ack', { effectId: str }, ['effectId'], ({ effectId }) =>
    sources.acknowledge(user, viewId, effectId),
  );
  // The call's state as the window knows it (renderer/voice-state.mjs), published each time it
  // changes: the call, what is coming from the user (speech as the service detects it, then its
  // recognition; never what was said), the assistant's voice, and a helper's work. Whoever
  // follows signals (a widget, a trigger, an outside client) can tell listening from hearing.
  const voiceStates = { call: ['none', 'connecting', 'live', 'muted'], input: ['silent', 'speech', 'recognising', 'recognised', 'routed'],
    output: ['silent', 'speaking'], work: ['idle', 'thinking', 'tool', 'waiting'], decision: ['work', 'replace', 'cancel', 'hold', 'presentation', 'conversation'] };
  // What a helper hands to the voice is a signal of its own session's making, flagged to wake:
  // the call listens for it (wake-listener.cjs) and is woken with it at once. The tool answers
  // once the call has taken it.
  const tellings = new Map();   // signal id -> how its tool call is answered
  wakeListener.listen({ id: 'call', name: 'What a helper tells the call', types: ['call.told'], delayMs: 0,
    wake(events) {
      for (const { payload } of events) {
        const speak = payload.speak === true;
        const done = !voiceRelay ? Promise.resolve(false)
          : Promise.resolve(voiceRelay.tell ? voiceRelay.tell({ text: payload.text, speak, runId: payload.runId }) : speak ? voiceRelay.say(payload.text) : voiceRelay.note(payload.text)).then(() => true, () => false);
        done.then((told) => { tellings.get(payload.id)?.(told); tellings.delete(payload.id); });
      }
    } });
  add('call.tell', { text: str, speak: { type: 'boolean' } }, ['text'], async (a, principal) => {
    if (!voiceRelay) throw Error('There is no voice call now.');
    const speak = a.speak === true;
    const id = require('node:crypto').randomUUID();
    const told = await new Promise((resolve) => {
      tellings.set(id, resolve);
      setTimeout(() => { if (tellings.delete(id)) resolve(false); }, 10000).unref?.();
      try { fact('call.told', { kind: 'call', id: 'voice' }, { id, text: String(a.text).slice(0, 4000), speak, wake: true, ...(principal?.runId ? { runId: principal.runId } : {}) }); }
      catch { tellings.delete(id); resolve(false); }
    });
    return { told, spoken: told && speak };
  }, 'Hand the voice call something. It wakes the voice with it. speak true: something the voice should say to the user now: your answer to what they asked, a correction, a question only the user can answer, or that the work will take a while. speak false (the default): context the voice should know and keeps to itself. On a call, this is the only way anything of yours is said aloud. Fails when there is no call.');
  // A session of a call confirms it read what it was given and that there is nothing for it to
  // do or say: a call of its own, so that "nothing" is not a word in its answer to be recognised.
  add('helper.pass', { reason: { type: 'string', maxLength: 300 } }, [], (a, principal) => {
    if (!voiceRelay) throw Error('There is no voice call now.');
    if (!voiceRelay.pass) throw Error('This call has no helper that follows it.');
    return { passed: voiceRelay.pass({ reason: String(a.reason ?? '').slice(0, 300), runId: principal?.runId }) === true };
  }, 'On a call, confirm that you read what you were given this turn and that nothing in it is for you to do or say (the voice handled it, or it was small talk). reason: a few words on why, for the record. Then end your turn. Call it instead of saying so in your answer: an answer is read as work done. A request the voice handed to you is done or handed on, not passed; a handed-over fragment that is no request is passed.');
  add('voice.status', Object.fromEntries(Object.entries(voiceStates).map(([key, values]) => [key, { type: 'string', enum: values }])),
    ['call', 'input', 'output', 'work'], (state) => { fact('voice.state', { kind: 'panel', id: 'panel.voice' }, state); return { published: true }; });
  terminal.on('output', (event) =>
    send({ type: 'terminal.output', payload: { sessionId: event.sessionId } }),
  );
  terminal.on('exit', (event) => {
    if (gone) return;   // the book has closed: its sources are no longer there to write to
    adapters.upsertProcess({
      id: event.sessionId,
      runState: event.code === 0 ? 'exited' : 'failed',
    });
    send({ type: 'terminal.exit', payload: event });
  });
  // Subprocesses launched by agents, each in a shell widget placed where there is room.
  const shellPanel = async (config, panelId = 'panel.shell.' + randomUUID()) => {
    for (let attempt = 0; ; attempt++) {
      const doc = canvas.read();
      if (doc.panels.some((panel) => panel.id === panelId)) return panelId;
      const where = suggestedPlacement(geometry?.revision === doc.revision ? geometry : null) ?? { column: 2, top: 0 };
      doc.panels.push({ id: panelId, kind: 'shell', config, placement: { kind: 'page', pageId: doc.pageId, ...(doc.blockId ? { blockId: doc.blockId } : {}), ...where, ...require('./window-pages.cjs').boxAfterText(doc, geometry?.sheets) } });
      try { await call('canvas.save', { baseRevision: doc.revision, canvas: doc }); return panelId; }
      catch (error) { if (attempt >= 3 || !/conflict|revision/i.test(error.message)) throw error; }
    }
  };
  const shell = registerShell({
    add, terminal, permissions, root: settings.root, notify: send,
    placePanel: shellPanel,
    removePanel: (panelId) => call('panel.close', { panelId }).catch(() => {}),
    trackProcess: (entry) => { if (!gone) adapters.upsertProcess(entry); },
    // Owners of shell processes (the process law, processes.cjs): a live run, a voice call.
    runLive: (runId) => { const run = agents.get(runId); return Boolean(run) && !['complete', 'error', 'cancelled'].includes(run.state); },
    voiceActive: () => voice.active(),
    // A command's scripts keep what they fetch in the book (book-sources.cjs): they get the two
    // tools for that and nothing else, through adam-call.cjs, while the command runs.
    reach: (process) => {
      if (!api?.socket) return null;
      const door = api.grantTools({ id: 'shell:' + process.id, tools: ['source.put', 'source.info'] });
      return { revoke: door.revoke, env: { ADAM_API: door.descriptor, ADAM_CALL: path.join(__dirname, '..', 'adam-call.cjs'), ADAM_NODE: globalThis.process.execPath } };
    },
    // Each new state of a command the voice started reaches the call as a note.
    onStatus: (change) => {
      commandNotes.observe(change); connections.processChanged(change);
      // A session's command is part of what the session is doing: journaled with the session.* signals.
      const run = change.owner && agents.get(change.owner);
      if (run) try {
        fact('session.command', { kind: 'run', id: run.runId }, { runId: run.runId, ...(run.role ? { role: run.role } : {}),
          ...(run.parentRunId ? { parentRunId: run.parentRunId } : {}), ...(run.origin ? { origin: run.origin } : {}),
          ...require('../sources/session-events.js').commandSignal(change) });
      } catch { /* a command's state is told to its agent either way */ }
    },
    secrets: {
      redact: (text) => wallet.redact(text),
      env: (names = []) => Object.fromEntries(names.flatMap((name) => {
        const credential = wallet.use(name, 'shell');
        const variable = 'ADAM_SECRET_' + credential.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
        return [[variable, credential.secret], ...(credential.username ? [[variable + '_USERNAME', credential.username]] : [])];
      })),
    },
  });
  const commandNotes = require('./command-notes.cjs').createCommandNotes({ voice, status: (processId) => shell.status(processId),
    toolName: (operation) => Object.entries(voiceProfile.tools ?? {}).find(([, op]) => op === operation)?.[0] ?? operation,
    // A helper's command concerns the call when the helper belongs to a voice dispatch.
    dispatchOf: (process) => dispatchOfRun(process.owner) });
  // What arrives on the page and what a session waits for reach the call too (session-notes.cjs).
  sessionNotes = require('./session-notes.cjs').createSessionNotes({ voice, readCanvas: () => canvas.read(),
    toolName: (operation) => Object.entries(voiceProfile.tools ?? {}).find(([, op]) => op === operation)?.[0] ?? operation,
    dispatchOf: (runId) => dispatchOfRun(runId) });
  // A rehearsal, for trying the page, the eye and the voice notes by hand without a helper run or
  // another host (test/LIVE-CHECKS.md): a made-up session told through the real journal, a step
  // every `stepMs`. Only when Adam is started with ADAM_REHEARSE set.
  if (process.env.ADAM_REHEARSE) {
    let rehearsals = 0;
    add('dev.rehearse', { stepMs: int, wake: { type: 'boolean' } }, [], ({ stepMs = 2500, wake = false }) => {
      const runId = 'rehearsal:' + (++rehearsals);
      const base = { runId, host: 'rehearsal', origin: 'rehearsal' };
      const steps = [
        ['session.started', { title: 'A rehearsed session' }],
        ['session.tool', { event: 'started', toolCallId: 'k', tool: 'Run a command' }],
        ['session.tool', { event: 'waiting', toolCallId: 'k', title: 'Run make check' }],
        ['session.tool', { event: 'approved', toolCallId: 'k' }],
        ['session.tool', { event: 'finished', toolCallId: 'k', outcome: 'Ran make check' }],
        ['session.ended', { outcome: 'completed' }],
      ];
      const pause = Math.max(200, Math.min(stepMs, 20000));
      steps.forEach(([type, payload], at) => { const timer = setTimeout(() => { try { fact(type, { kind: 'run', id: runId }, { ...base, sequence: at + 1, ...payload, ...(wake && (type === 'session.ended' || payload.event === 'waiting') ? { wake: true } : {}) }); } catch {} }, at * pause); timer.unref?.(); });
      return { runId, steps: steps.map(([type, payload]) => type + (payload.event ? ' ' + payload.event : '')), everyMs: pause };
    }, 'Rehearse a session: publish a made-up session\'s signals (started, a tool call that waits for approval and is approved, the end), one every stepMs. With wake true the waiting and the end are flagged to wake the assistant, as a followed host set to wake would. For trying the window and the voice by hand.');
  }
  add('terminal.open', { sessionId: str }, [], async ({ sessionId }) => {
    // A session that is running is reused; one that ended (or is unknown after a restart) starts
    // again under the same id, so the panel that shows it keeps working.
    const known = sessionId ? terminal.sessions.get(sessionId) : null;
    if (known?.running) return { sessionId };
    if (known) terminal.sessions.delete(sessionId);
    const meta = await terminal.start({ cwd: settings.root, sessionId });
    adapters.upsertProcess({
      id: meta.sessionId,
      label: 'User shell',
      runState: 'running',
      cleanup: 'pending',
    });
    return meta;
  });
  add('terminal.read', { sessionId: str, after: int }, ['sessionId'], ({ sessionId, after }) => {
    const run = agents.get(sessionId);
    if (run) {
      const buffer = Buffer.from(run.output || run.error || '');
      const offset = Math.max(0, Math.min(after || 0, buffer.length));
      return {
        text: buffer.subarray(offset).toString(),
        next: buffer.length,
        truncated: false,
        exited: run.state !== 'running',
      };
    }
    const r = terminal.read(sessionId, after || 0);
    return {
      text: Buffer.from(r.data, 'base64').toString(),
      next: r.end,
      truncated: r.gap,
      exited: !r.running,
    };
  });
  add('terminal.write', { sessionId: str, text: str }, ['sessionId', 'text'], (a) =>
    terminal.input(a.sessionId, a.text),
  );
  add(
    'terminal.resize',
    { sessionId: str, cols: int, rows: int },
    ['sessionId', 'cols', 'rows'],
    (a) => terminal.resize(a.sessionId, a.rows, a.cols),
  );
  add('terminal.stop', { sessionId: str }, ['sessionId'], (a) => terminal.stop(a.sessionId));
  add('browser.open', { url: str, sessionId: str, bounds: obj, panelId: str }, ['url'], (a, p, context) =>
    browser.open(p.id, a, context?.signal),
  );
  add('browser.list', {}, [], (_a, p) => browser.list(p.id));
  add('browser.navigate', { sessionId: str, url: str }, ['sessionId', 'url'], (a, p, context) =>
    browser.navigate(p.id, a, context?.signal),
  );
  add(
    'browser.inspectElement',
    { sessionId: str, selector: str },
    ['sessionId', 'selector'],
    (a, p) => browser.inspectElement(p.id, a),
  );
  add('browser.bounds', { sessionId: str, bounds: obj }, ['sessionId', 'bounds'], (a, p) =>
    browser.bounds(p.id, a),
  );
  // Developer tools of a browser session, open to the workspace's agents; all output is redacted.
  add('browser.sessions', {}, [], () => browser.sessions(),
    'List the open browser sessions with their address and title, whether traffic is being recorded, how many requests and console messages were captured, and where the session\'s HTTP Archive is saved.');
  add('browser.page', { sessionId: str }, ['sessionId'], (a) => browser.page(a.sessionId), 'Read a browser session\'s page: address, title, headings and visible text.');
  add('browser.console', { sessionId: str, after: int, limit: int, level: str }, ['sessionId'], ({ sessionId, ...options }) => browser.console(sessionId, options),
    'Read the console output of a browser session: logs, warnings, errors and uncaught exceptions. after takes the index of the last message you saw.');
  add('browser.network', { sessionId: str, filter: str, type: str, limit: int }, ['sessionId'], ({ sessionId, ...options }) => browser.network(sessionId, options),
    'List the network requests recorded in a browser session (method, address, status, type, size, time). filter matches part of the address; type is a resource type such as Fetch, XHR or Document.');
  add('browser.request', { sessionId: str, requestId: str }, ['sessionId', 'requestId'], (a) => browser.request(a.sessionId, a.requestId),
    'One recorded request in full: headers and JSON or text bodies of request and response. Credentials, cookies and tokens are redacted.');
  add('browser.har', { sessionId: str }, ['sessionId'], (a) => browser.har(a.sessionId),
    'Write the session\'s traffic to its HTTP Archive (.har) now and return the file path. The archive is kept up to date automatically, with credentials and session cookies redacted.');
  add('browser.signIn', { sessionId: str, credential: str, submit: bool }, ['sessionId', 'credential'], (a) => browser.signIn(a.sessionId, a),
    'Sign in on the page a browser session is showing, with a saved login or token from the Secrets Wallet named by credential. Adam fills the form itself; you never see the value. It works only where the user allowed that credential for the page\'s origin. submit true also submits the form. For a sign-in in two steps, call it again on the next page.');
  add('browser.credentials', { sessionId: str }, ['sessionId'], (a) => browser.credentialsFor(a.sessionId), 'The wallet credentials allowed for the page a session is showing. For the user only.');
  for (const name of ['devtools', 'inspect', 'close'])
    add('browser.' + name, { sessionId: str }, ['sessionId'], (a, p) =>
      browser[name](p.id, a.sessionId),
    );
  principal.grants = new Set(cmds.handlers.keys());
  const tools = Object.fromEntries(
    publicTools.filter((name) => cmds.handlers.has(name)).map((name) => [name, cmds.handlers.get(name).descriptor]),
  );
  exposure = sharingLib.createExposure({
    sharing, commands: cmds, ownerTools,
    pages: () => cmds.handlers.get('page.list').fn({}),
    sourcesList: () => sources.list(user, scope),
    sessions: agents,
  });
  api = new LocalAPI({
    dir: path.join(runtimeDir, 'ipc'),
    agents,
    tools,
    share: { sharing, exposure, ownerTools },
    describe: (name) => cmds.handlers.get(name)?.descriptor,
    // An attachment bound to a worker run acts as that run, through its broker; an outside
    // client acts under its own principal, whose grants are its scope.
    invoke: (id, name, args, grant) => grant?.runId
      ? agents.broker({ attemptId: grant.runId, ...throughBroker(name, args) }).then((value) => held(name, value, 60000))
      : grant?.kind === 'client' ? cmds.call(name, args, grant)
        : cmds.call(name, args, { id, grants: new Set(ownerTools()) }),
  });
  await api.start();
  // Connectors (command connections) are the book's own processes: those the user approved start
  // now, and are started again when they end (connections.cjs).
  connections.begin({ start: (spec) => shell.start(spec), stop: (processId, reason) => shell.end([processId], reason), output: (processId) => shell.status(processId, 400)?.output });
  // What the shared resources show changes with the sources, the canvas and the sessions.
  const unshare = sources.subscribe(user, { selector: { scope }, start: { mode: 'live' } }, (frame) => {
    if (frame.kind !== 'event') return;
    const event = frame.event;
    if (event.subject?.sourceId) {
      exposure.updated('adam://sources/' + event.subject.sourceId);
      for (const listener of sourceListeners) listener(event.subject.sourceId);
    }
    if (event.type === 'canvas.updated') exposure.updated('adam://canvas/pages/');
  });
  agents.on('changed', (run) => {
    if (!run?.runId) return;
    // A helper run that ended, however it ended, takes its shell processes with it (processes.cjs).
    if (['complete', 'error', 'cancelled'].includes(run.state)) shell.release({ runId: run.runId }, 'The helper run that started it ended (' + run.state + ').').catch(() => {});
    exposure.updated('adam://sessions');
    exposure.updated('adam://sessions/' + run.runId);
  });
  const httpEndpoint = async () => {
    const wanted = sharing.http();
    if (!wanted.enabled) return api.stopHttp();
    try { await api.startHttp({ port: wanted.port }); }
    catch (error) { httpError = 'The loopback endpoint could not start on port ' + wanted.port + ': ' + error.message; return; }
    httpError = undefined;
  };
  let httpError;
  // How an outside client connects: the stdio bridge over the socket, or the loopback endpoint.
  const connection = () => ({
    stdio: { command: process.execPath, args: [path.join(__dirname, '..', 'mcp-client.cjs'), '--socket=' + api.socket],
      env: { ...(process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {}), ADAM_TOKEN: '<token>' } },
    http: api.httpAddress() ? { url: api.httpAddress().url, header: 'Authorization: Bearer <token>' } : null,
    ...(httpError ? { httpError } : {}),
  });
  sharingLib.registerSharing({ add, sharing, connection,
    shareable: () => ({ data: sharingLib.DATA, tools: ownerTools().filter((name) => !sharingLib.IMPLIED.has(name)).sort(),
      sources: sources.list(user, scope).map((source) => source.id) }) });
  const setHttp = cmds.handlers.get('sharing.setHttp');
  const applyHttp = setHttp.fn;
  setHttp.fn = async (args) => { const value = applyHttp(args); await httpEndpoint(); return { ...value, ...(api.httpAddress() ?? {}), ...(httpError ? { error: httpError } : {}) }; };
  principal.grants = new Set(cmds.handlers.keys());
  await httpEndpoint();
  // Every MCP server that was live when Adam last ran is connected again, in the background.
  mcp.restore().catch(() => {});
  // The window's own calls (from: { window: true }) are marked, so its saves are known as the
  // user's editing; any other call here is the host's.
  const fromWindow = { id: principal.id, window: true, get grants() { return principal.grants; } };
  return {
    call: (name, args, from) => cmds.call(name, args, from?.window ? fromWindow : principal),
    agents,
    api,
    coordinate,
    orchestration,
    callContext,
    captureVoiceView() { voicePageView = captureView(); },
    currentVoiceView: () => voicePageView ?? captureView(),
    // A call attaching is also when results that finished with nobody listening are handed over.
    // A call ending takes the shell processes it started with it, unless the user kept them.
    // Text put to the call as if the user had said it; false when there is no call to take it.
    appendVoice(role, text) {
      if (!voiceRelay?.append) return Promise.resolve(false);
      if (role === 'user') voicePageView = captureView();
      return voiceRelay.append(role, text).then(() => true, error => String(error?.message ?? error));
    },
    askVoice(text) {
      if (!voiceRelay?.ask) return Promise.resolve(false);
      voicePageView = captureView();
      return voiceRelay.ask(text).then(() => true, () => false);
    },
    attachVoice(relay) {
      const ending = voiceRelay && !relay;
      if (!relay || !voiceRelay) voicePageView = null;
      if (voiceRelay !== relay) { subscriptions.clear(); callRoles.clear(); voiceUpdates = Promise.resolve(); }
      voiceRelay = relay;
      if (relay?.orchestrator) {
        const inbox = orchestration.open(relay.callId);
        for (const entry of inbox.workers()) {
          if (dispatches.has(entry.id)) continue;
          if (entry.state === 'running') {
            const run = latestSessionRun(entry.id);
            entry.state = run?.state === 'complete' ? 'done' : 'interrupted';
            entry.output = run?.output || '';
            inbox.saveWorker(entry);
          }
          if (entry.state !== 'deleted') dispatches.set(entry.id, entry);
          if (entry.state !== 'deleted') inbox.append('worker', entry.id + ' ' + entry.state + ' ' + (entry.error || entry.output || ''), 'result-' + entry.id);
        }
      }
      if (relay) voiceResults.flush().catch(() => {});
      if (relay) commandNotes.flush().catch(() => {});
      // Codex thinking for the call starts its app-server now, and it goes when the call does.
      if (relay) models.prewarm();
      if (ending) Promise.resolve(models.cool()).catch(() => {});
      if (ending) shell.release({ call: true }, 'The voice call that started it ended.').catch(() => {});
    },
    // The voice's tools (its name for each -> the operation) and what its sandbox allows.
    describeVoice(profile) { voiceProfile = profile; },
    canvas: () => canvas.read(),
    // For the widget frame protocol: the installed libraries, checked as they are served.
    libraries: widgetLibraries,
    // ... and the theme they take, as the page does.
    theme: currentTheme,
    // For the voice backend: record what happens in a call, and brief the next one.
    voiceMemory: {
      record: (turn) => voiceMemory.record(turn),
      recordCall: (entry) => voiceMemory.recordCall(entry),
      event: (entry) => voiceMemory.event(entry),
      seed: (items, chars) => voiceMemory.seed(items, chars),
      briefing: (options = {}) => voiceMemory.briefing({ ...options, snapshot: workspaceSnapshot() }),
      // The helper thread the last call used, kept with the book so a call that continues it
      // can resume it; a password-protected book keeps none (voice/startup.cjs says why).
      helperThread: () => voiceMemory.helperThread(),
      saveHelperThread: (record) => voiceMemory.saveHelperThread(record),
      protected: () => Boolean(book.entry().protected),
    },
    // Prompt-cache measurements, for the routes that record them.
    cacheMetrics,
    // The route of the model that thinks for a voice call (models.cjs), for whoever opens the call.
    assistantRoute: () => models.route('assistant'),
    // Who thinks for a call on this machine: the route, or what stands in for it (models.cjs, thinking).
    thinkingRoute: (options) => models.thinking(options),
    // The endpoint of Settings, Models with its key, for a voice session Adam opens itself.
    endpointAccess: () => models.endpoint(),
    // What the user linked to the conversation's context, for the helper's instructions.
    contextBriefing: () => contextLinks.briefing(),
    // A call made by the voice assistant, so commands can tell who is asking.
    // A result too long to hand over whole is never cut mid-way: the assistant gets the first
    // part with an id to read on from, and is told how to ask for less.
    // What the assistant reads to talk about (one widget, one process's output) is pointed out on
    // the page as it reads it, whether or not it thinks to point itself (voicePoints, above).
    callAsVoice: async (name, args) => {
      const value = await cmds.call(name, args, { id: 'voice', kind: 'voice', grants: principal.grants });
      const panelId = voicePoints[name]?.(args, value);
      if (typeof panelId === 'string' && panelId)
        call('ui.effect', { action: 'point', stay: true, target: { canvasId: 'workspace', element: { kind: 'panel', id: panelId } } }).catch(() => {});
      return held(name, value, 10000);
    },
    observeVoiceCommand: (event) => shell.observe(event).catch(() => {}),
    access,
    cancelVoiceDispatches,
    // A view subscription under the local owner: frames go to send in commit order.
    subscribe: (request, sendFrame) => sources.subscribe(user, request, sendFrame),
    sources,
    adapters,
    waitResult,
    voiceTools(mapping) {
      return Object.entries(mapping).filter(([, operation]) => cmds.handlers.has(operation)).map(([name, operation]) => ({
        ...cmds.handlers.get(operation).descriptor,
        type: 'function',
        deferLoading: false,
        name,
      }));
    },
    // The book that is open, for the app: its database, documents and kept files.
    book: { db, documents: docs, files: kept },
    // This book's browser sessions (the app made them for this workspace; they close with it).
    browser,
    // The library renamed the book: its row and the view follow.
    retitle: (title) => canvas.retitle(title),
    // The user's own chapter.delete, reached only through the books host (books-host.cjs).
    deleteChapter: (args) => bookCommands.deleteChapter(args),
    // Close everything this workspace started, so nothing of this book carries into the next one:
    // calls under way are cancelled and later ones refused; the voice's dispatches, external MCP
    // servers (their processes), the local API (socket and loopback endpoint), triggers, programs,
    // the scheduler, source watches and feeds, terminals and shell processes, browser sessions,
    // and helper runs (cancelled, and recorded as such with reason) all stop. The book's database
    // itself is the app's to close, after this. reason: why (another book opens, the book locks);
    // without one, Adam is quitting.
    async close({ reason = null } = {}) {
      cmds.close(reason ?? 'Adam is closing');
      cancelVoiceDispatches();
      subscriptions.clear();
      agents.off('changed', sessionChanged);
      voiceRelay = null;
      voicePageView = null;
      runViews.clear();
      try { browser?.dispose(); } catch {}
      const mcpClosed = mcp.close();
      unshare();
      api.close();
      wakeListener.close();
      triggers.close();
      apis.close();
      scheduler.close();
      connections.close();
      // The talk key outside the window is this book's choice: it is given back to the system with
      // the book, and the next book to open asks for its own.
      try { globalTalk?.close(); } catch {}
      watching.close();
      releaseView();
      unsubscribe();
      // Every process of the book ends here, and close waits until it is gone (processes.cjs).
      const ending = [terminal.close(), mcpClosed, models.close()];
      await agents.close({ reason });
      await Promise.allSettled(ending);
      agents.off('changed', project);
      closeProjector();
      followedHosts.close();
      sessionNotes?.close();
      gone = true;
      adapters.close();
      widgetRows.close();
      canvas.close();
      sources.close();
    },
  };
}
module.exports = { createWorkspace, workerTools, publicTools };
