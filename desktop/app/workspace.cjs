const { suggestedPlacement } = require('../canvas/layout/panel-layout.cjs');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { AsyncLocalStorage } = require('node:async_hooks');
const { pageReference, registerPageReads } = require('../canvas/layout/page-reference.cjs');
const path = require('node:path');
const { LiveSources } = require('../sources/store.js');
const { installWorkspaceSources } = require('../sources/connectors/adapters.js');
const { Scheduler, registerSchedules } = require('../schedules.js');
const { Canvas } = require('../canvas/blocks/canvas.cjs');
const { ManagedAgents } = require('../agents/helpers/agents.cjs');
const { Commands, originator, registerOperationStatus } = require('../access/commands.cjs');
const { authorOf } = require('../canvas/editing/canvas-diff.cjs');
// The voice assistant's reads that are about one thing on the page, and the panel that thing is:
// reading it is taken as being about to speak of it, so it is pointed out (callAsVoice), where it
// is: the page is not turned for a read.
const voicePoints = {
  'widget.read': (args) => args?.panelId,
  'shell.read': (_args, result) => result?.panelId,
};
const { LocalAPI } = require('../integrations/local-api.cjs');
const cancel = require('../runtime/cancel.cjs');
const { coordinate: coordinateAssignment } = require('../agents/helpers/coordinate.cjs');
const { createPermissions, registerShell } = require('../shell/shell.cjs');
const { createWallet, registerWallet } = require('../wallet/wallet.cjs');
const { createApis, registerApis } = require('../api-programs/api.cjs');
const { registerRecordings } = require('../browser/browser-recordings.cjs');
const { documents, files: keptFiles, within } = require('../books/librorum-file.cjs');
// A new panel on the text: anchored to the reader's block, or after the last text on the empty page (window-pages.cjs anchorOf).
const anchoredAt = (doc) => { const id = require('../canvas/layout/window-pages.cjs').anchorOf(doc); return id ? { blockId: id } : {}; };
const scope = { workspaceId: 'workspace' };
const host = { id: 'node-host', kind: 'host' },
  user = { id: 'local-owner', kind: 'user' };
const publicTools = [
  'source.put',
  'source.info',
  'canvas.read',
  'canvas.geometry',
  'canvas.edit',
  'canvas.placePanel',
  'canvas.pin',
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
  'widget.mount',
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
  'canvas.layout',
  'canvas.place',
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
  'book.search',
  'book.readHit',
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
  'widget.mount',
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
  'book.search',
  'book.readHit',
  'read.page',
  'read.block',
  // The whole text of a page, which changing what is on it needs: the overview and a search give
  // the start of each block only.
  'page.read',
  'canvas.move',
  // Where a free node stands on its page (canvas-places.cjs).
  'canvas.place',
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
const CALL_TOOLS = [...CALL_SESSION_TOOLS, 'canvas.overview', 'canvas.selection', 'page.read', 'canvas.write', 'canvas.place', 'canvas.revise', 'canvas.erase', 'canvas.search', 'ui.effect'];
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
  const cacheMetrics = require('../agents/providers/cache-metrics.cjs').createCacheMetrics({ docs });
  // A protected book held in memory writes no kept files out (book-session.cjs filesDir).
  const kept = keptFiles(db, { runtimeDir: book.filesDir === undefined ? runtimeDir : book.filesDir });
  // The Secrets Wallet comes first: the model endpoint's API key is kept in it too.
  const wallet = createWallet({ doc: docOf('wallet'), vault, notify: send });
  const orchestration = require('../agents/helpers/orchestrator.cjs').createOrchestrationStore(db, text => wallet.redact(text));
  const MODEL_KEY = 'OpenAI-compatible endpoint';
  const modelKey = {
    read: () => { try { return wallet.use(MODEL_KEY, 'api:models').secret; } catch { return ''; } },
    write: (value) => {
      const existing = wallet.list().find((item) => item.name === MODEL_KEY);
      if (!value) { if (existing) wallet.remove(existing.id); return; }
      wallet.save({ id: existing?.id, name: MODEL_KEY, kind: 'api-key', secret: value, allow: existing?.allow.length ? existing.allow : ['api:models'] });
    },
  };
  const models = require('../agents/providers/models.cjs').createModels({ stateDir: runtimeDir, doc: docOf('models'), codexClient, openUrl, notify: (event) => send(event), keyStore: modelKey, cacheMetrics,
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
        ? doc.blocks.some((b) => b.id === id)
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
  const { createManagedProjector } = require('../sources/connectors/managed-projector.js');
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
  registerPageReads({ add, reader });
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
    browser.notify = send;
    browser.placeKept = async ({ sessionId, url }) => {
      const doc = canvas.read();
      const id = 'panel.browser.' + sessionId;
      await call('canvas.placePanel', {
        baseRevision: doc.revision,
        panel: {
          id, kind: 'browser', config: { url, sessionId },
          placement: { kind: 'page', ...anchoredAt(doc), column: 1, top: 0 },
        },
      });
      return id;
    };
  }
  const apis = createApis({ doc: docOf('apis'), wallet, sources, scope, scheduler, notify: send });
  registerSchedules({ add, docs, scope, scheduler });
  // A result too long to hand a model whole is kept in a file it can search and read in ranges.
  const results = require('../agents/helpers/results.cjs').createResults({ files: within(kept, 'results/'), ownership: docOf('result-owners') });
  require('../agents/helpers/results.cjs').registerResults({ add, results });
  // The guide: read on request, never placed in a prompt.
  require('../guide/guide.cjs').registerGuide({ add });
  const lookups = ['result.read', 'result.search'];
  // threshold: how much the caller's model should be handed at once.
  const held = (name, value, threshold, owner) => lookups.includes(name) ? value : results.hold(value, { threshold, tool: name, owner });
  const diagnose = require('../agents/helpers/diagnosis.cjs').registerRunDiagnosis({ add, agents, models, sources, user, scope, send });
  registerOperationStatus({ add, cmds });
  registerWallet({ add, wallet });
  registerApis({ add, apis, recorderOf: (sessionId) => browser.recorder(sessionId), recordingOf: (name) => browser.recordingEntries(name) });
  if (browser) registerRecordings({ add, browser });
  const { createWorkspaceConfig, registerWorkspaceConfig } = require('./workspace-config.cjs');
  // Themes: built-in ones and the book's own (kept files under themes/); the config names one.
  const themesStore = require('../ui/themes.cjs').createThemes({ files: within(kept, 'themes/') });
  const workspaceConfig = createWorkspaceConfig({ doc: docOf('workspace-config'), notify: send, themes: themesStore, spelling, globalTalk });
  registerWorkspaceConfig({ add, config: workspaceConfig, themes: themesStore });
  require('../ui/themes.cjs').registerThemes({ add, themes: themesStore, current: () => workspaceConfig.read().theme, setCurrent: theme => workspaceConfig.set({ theme }), notify: send });
  // The theme in effect, for widget frames: its name, stylesheet, palette and the density.
  const currentTheme = () => {
    const { theme, palette, density } = workspaceConfig.read();
    try { return { name: theme, css: themesStore.read(theme), palette, density }; }
    catch { const fallback = require('../ui/themes.cjs').DEFAULT; return { name: fallback, css: themesStore.read(fallback), palette: '', density }; }
  };
  // Outside feeds are backend connections, made by agents; they start from what was stored.
  const { createConnections, registerConnections } = require('../sources/connectors/connections.cjs');
  const connections = createConnections({ doc: docOf('connections'), adapters, notify: send, root: settings.root, mail: within(kept, 'mail/'), workspaceId: scope.workspaceId });
  registerConnections({ add, connections });
  // Sources kept in the book: what agents and their scripts deliver with source.put.
  const { createBookSources, registerBookSources } = require('../sources/connectors/book-sources.cjs');
  const bookSources = createBookSources({ sources, workspaceId: scope.workspaceId, scope, doc: docOf('book-sources'), files: within(kept, 'sources/'),
    taken: (sourceId) => sources.sources.has(sourceId) });
  registerBookSources({ add, bookSources, authorOf: (principal) => (principal?.kind === 'worker' ? 'worker' : principal?.kind === 'voice' ? 'voice' : principal?.kind === 'client' ? 'client' : 'user') });
  // External MCP servers the user connected (mcp-servers.cjs), what the workspace shares with
  // outside clients (sharing.cjs), and the live view of agent sessions (session-view.cjs).
  const { createMcpServers, registerMcpServers } = require('../integrations/mcp-servers.cjs');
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
  const managedWorker = run => helpers.dispatch(run?.origin)?.managed === true;
  const toolsOf = run => {
    if (coordinatorOf(run)) return coordinatorTools;
    const tools = helperTools();
    if (managedWorker(run)) {
      const grants = tools.filter(name => name !== 'call.tell');
      if (helpers.dispatch(run.origin).branch) grants.push('helper.read');
      return grants;
    }
    if (ofCall(run)) return [...new Set([...tools, ...CALL_SESSION_TOOLS.filter(name => cmds.handlers.has(name))])];
    if (run?.route === 'wake' && triggers.ownsInbox(run.origin)) tools.push('trigger.inbox');
    return tools;
  };
  const serverToolsOf = run => coordinatorOf(run) ? [] : mcp.permittedFor('worker');
  const sharingLib = require('../integrations/sharing.cjs');
  const sharing = sharingLib.createSharing({ doc: docOf('sharing') });
  // A session shown waiting on a command's approval counts as the reader's look at that command.
  // Sessions on other AHP hosts (Harness2's, another agent host): followed, and journaled as the
  // same session.* signals as Adam's own, with the host's name on them (ahp-follow.cjs).
  // (Rows of another host's sessions left by a book that did not close are not anyone's now.)
  for (const entry of sources.entries(adapters.ids.processes)) if (entry.id.startsWith('remote.')) adapters.removeProcess(entry.id);
  const followedHosts = require('../integrations/ahp-follow.cjs').createFollowedHosts({ doc: docOf('ahp-hosts'), notify: send,
    publish: (type, runId, payload) => fact(type, { kind: 'run', id: runId }, payload),
    process: (entry) => { if (entry.removed) adapters.removeProcess(entry.id); else adapters.setProcess(entry); } });
  require('../integrations/ahp-follow.cjs').registerFollowedHosts({ add, followedHosts });
  const sessionView = require('../agents/helpers/session-view.cjs').createSessionView({ agents, shown: (processIds, principal) => shell.shown(processIds, principal) });
  require('../agents/helpers/session-view.cjs').registerSessionView({ add, view: sessionView });
  const sourceListeners = new Set();
  sharingLib.registerSignals({ add, sources, user, scope, onChange: (fn) => { sourceListeners.add(fn); return () => sourceListeners.delete(fn); } });
  // What each save took away and put in its place is kept in the book (page-history.cjs), so that
  // text a change removed can be found and written back (helper.history).
  const pageHistory = require('../canvas/editing/page-history.cjs').createPageHistory({ db: sources.db, markdown: require('../canvas/export/export.cjs').markdownBlock });
  // A save says what it changed and whose change it is (canvas-diff.cjs). A save the window sends
  // itself is the user's own editing; one a tool makes is by whoever called that tool first, so
  // text the voice writes through canvas.write is the voice's; anything else is the host's.
  const afterSave = [];
  require('../canvas/editing/canvas-save.cjs').registerCanvasSave({
    add, canvas, sources, user, scope, host, geometry: () => geometry, pageHistory, afterSave,
  });
  const changeCanvas = (revision, edit) => {
    const doc = canvas.read();
    if (doc.revision !== revision) throw Error('Revision conflict. Read the current canvas.');
    edit(doc);
    return call('canvas.save', { baseRevision: revision, canvas: doc });
  };
  require('../canvas/editing/logical-edit.cjs').registerBlockEdit({ add, change: changeCanvas });
  require('../canvas/layout/panel-layout.cjs').registerPlacementCommands({ add, change: changeCanvas,
    processEntries: () => sources.entries(adapters.ids.processes) });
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
  const voiceResults = require('../agents/voice/voice-results.cjs').createVoiceResults({ voice, notify: send });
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
  const widgetLibraries = require('../widgets/widget-libraries.cjs').createLibraries({ files: within(kept, 'widget-libraries/'), doc: docOf('widget-libraries') });
  require('../widgets/widget-libraries.cjs').registerLibraries({ add, libraries: widgetLibraries, notify: send, voice });
  const widgets = require('../widgets/widgets.cjs').registerWidgetCommands({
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
  const bookCommands = require('../books/books-commands.cjs').registerBookCommands({ add, canvas, books, endProcesses, geometry: () => geometry });
  require('../canvas/export/export.cjs').registerExport({ add, canvas, choose: exporter.choose, printToPDF: exporter.printToPDF, geometry: () => geometry });
  const watching = require('../agents/voice/source-watch.cjs').registerSourceWatch({ add, sources, user, scope, voice });
  // Triggers wake the assistant from approved connectors: connections and enabled programs.
  const { createTriggers, registerTriggers } = require('../agents/triggers/triggers.cjs');
  const triggers = createTriggers({
    doc: docOf('triggers'), sources, user, scope, notify: send,
    voice: { active: voice.active, note: async text => {
      if (!voiceRelay) return false;
      return (await voiceRelay.note(text)) !== false;
    } },
    approved: () => [...new Set([...connections.list().map((item) => item.sourceId).filter(Boolean),
      ...apis.list().programs.map((program) => program.sourceId).filter(Boolean)])],
    // A turn a trigger or a waking signal starts runs on the wake route (Settings, Models).
    findTurn: id => agents.byCommand('work-' + id),
    startTurn: (prompt, id) => coordinate(prompt, id, undefined, undefined, undefined, 'wake'),
  });
  registerTriggers({ add, triggers, turnOf: principal => {
    const run = principal?.kind === 'worker' && agents.get(principal.runId);
    return run?.route === 'wake' ? run.origin : undefined;
  } });
  // Signals flagged to wake reach whoever listens for them (wake-listener.cjs); the orchestrator
  // listens for sessions that need attention.
  const wakeLib = require('../agents/triggers/wake-listener.cjs');
  const wakeListener = wakeLib.createWakeListener({ sources, user, scope, listeners: [wakeLib.sessionListener], deliver: (signal, options) => triggers.signal(signal, options) });
  // The voice assistant's memory of this workspace: conversation and notes, in the workspace database.
  const { createVoiceMemory, registerVoiceMemory } = require('../agents/memory/voice-memory.cjs');
  const voiceMemory = createVoiceMemory({ db: sources.db, redact: (text) => wallet.redact(text), helperDoc: docOf('voice-helper-thread') });
  registerVoiceMemory({ add, memory: voiceMemory });
  // Files and folders the user linked to the voice conversation's context, kept with the workspace.
  const { createContextLinks, registerContextLinks } = require('../agents/memory/context-links.cjs');
  const contextLinks = createContextLinks({ db: sources.db, root: settings.root });
  registerContextLinks({ add, links: contextLinks, voice, pick: pickPaths, root: settings.root });
  const workspaceSnapshot = () => {
    const doc = canvas.read();
    const title = (page) => (page.blocks.find((block) => block.runs?.some((run) => run.text))?.runs.map((run) => run.text).join('') ?? '').slice(0, 80);
    // Pages as the user's window shows and numbers them now.
    const pages = require('../canvas/layout/window-pages.cjs').windowPages(doc, geometry?.pages);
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
  const { createAccess, registerAccess } = require('../access/access.cjs');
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
  require('../access/access.cjs').registerPermissionSettings({ add, permissions });
  require('../agents/providers/models.cjs').registerModels({ add, models, agents });
  require('../agents/providers/cache-metrics.cjs').registerCacheMetrics({ add, metrics: cacheMetrics });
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
      const branch = helpers.dispatch(run.origin)?.branch;
      if (branch) prompt = 'Snapshot of ' + branch.from + ' at run log entry ' + branch.through + '. Page through helper.read from after 0 for older evidence. Earlier branch points: ' + JSON.stringify(branch.ancestors ?? []) + '\n' + branch.context + '\n\nAssignment: ' + prompt;
      let attachment;
      return models.complete({ role: run.route ?? run.role, ...run.selection, system: manager ? text : text + notes, coordinator: Boolean(manager), prompt, signal, warm: forCall, keep: !forCall && !book.entry().protected, resume: previous ? previous.providerSession : resume, onSession,
        forkParent: Boolean(previous), recoverPrompt, callId: callContext.get(run.origin)?.base ?? helpers.dispatch(run.origin)?.callId,
        // The call's record is held by the provider where it can be (models.cjs forkOfBase); a
        // protected book leaves nothing with a provider, so its turns are told it each time.
        ...(callContext.get(run.origin)?.record ? { record: callContext.get(run.origin).record, ...(book.entry().protected || manager ? {} : { base: callContext.get(run.origin).base }) } : {}), ...(live ? { live } : {}),
        tools: descriptors,
        callTool: async (name, args) => held(name, await agents.broker({ attemptId: run.runId, ...throughBroker(name, args) }), 60000, run.runId),
        workspace: manager ? undefined : settings.root,
        mcpServer: () => {
          attachment = api.grantRun({ runId: run.runId, tools: names, descriptors });
          // The bridge is a node script; inside Electron the app's own binary runs it as node.
          return { command: process.execPath, args: [path.join(__dirname, '../integrations/mcp-client.cjs'), attachment.descriptor],
            env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {} };
        },
      }).finally(() => attachment?.revoke());
    },
  };
  require('../canvas/layout/canvas-view.cjs').registerCanvasView({ add, canvas, geometry: () => geometry, viewId });
  require('../canvas/layout/panel-layout.cjs').registerPanelLayout({ add, canvas, save: (args) => call('canvas.save', args) });
  require('../canvas/editing/canvas-write.cjs').registerCanvasWrite({
    add,
    canvas,
    save: (args) => call('canvas.save', args),
    geometry: () => geometry,
    // The window measures a chapter a moment after it opens; until then its pages are unknown.
    measured: async () => {
      const chapterId = canvas.read().chapterId;
      // (No window has measured at all: there is nothing to wait for.)
      for (let tries = 0; tries < 30 && geometry && geometry.chapterId !== chapterId; tries++) await new Promise((resolve) => setTimeout(resolve, 50));
    },
    catalog: () => sources.list(user, scope),
    // Bring what was just written or opened into view; the effect is best-effort.
    effect: (element, action) => {
      Promise.resolve()
        .then(() => call('ui.effect', { action, target: { canvasId: 'workspace', element } }))
        .catch(() => {});
    },
  });
  const helpers = require('../agents/helpers/call-assignments.cjs').registerCallAssignments({
    add, agents, models, orchestration, coordinate, callContext, coordinatorOf, contextLinks, voice, voiceResults,
    diagnose, send, pageHistory, codexClient, showCommands: (ids, caller) => shell.shown(ids, caller),
    getPageView: () => voicePageView,
  });
  require('../canvas/layout/canvas-view.cjs').registerMeasurements({ add, canvas, viewId,
    getGeometry: () => geometry, setGeometry: value => { geometry = value; } });
  require('../books/book-search.cjs').registerBookSearch({ add, memory: voiceMemory, sessions: sessionView, results,
    readBookItem: ref => require('../sources/queries.cjs').readBookItem(canvas, ref),
    bookId: () => book.entry().id, redact: text => wallet.redact(text),
    allowed: (caller, tool) => caller.grants.has(tool) && (caller.kind !== 'voice' || Object.values(voiceProfile.tools).includes(tool)),
    invoke: (caller, name, args) => caller.kind === 'client' ?
      exposure.callTool(caller.clientId, name, args, (tool, given, client) => cmds.call(tool, given, client)) : cmds.call(name, args, caller),
  });
  require('../sources/queries.cjs').registerSourceQueries({ add, sources, user, scope, bookSources, adapters, agents, canvas, call });
  require('../agents/helpers/assignments.cjs').registerAssignments({ add, agents });
  require('./window/effects.cjs').registerWindowEffects({ add, sources, user, canvas, scope, viewId });
  const stopCallSignals = require('../agents/voice/call-signals.cjs').registerCallSignals({ add, relay: () => voiceRelay, wakeListener, fact });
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
      doc.panels.push({ id: panelId, kind: 'shell', config, placement: { kind: 'page', ...anchoredAt(doc), ...where, ...require('../canvas/layout/window-pages.cjs').boxAfterText(doc, geometry?.pages) } });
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
      return { revoke: door.revoke, env: { ADAM_API: door.descriptor, ADAM_CALL: path.join(__dirname, '../integrations/adam-call.cjs'), ADAM_NODE: globalThis.process.execPath } };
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
  const commandNotes = require('../shell/command-notes.cjs').createCommandNotes({ voice, status: (processId) => shell.status(processId),
    toolName: (operation) => Object.entries(voiceProfile.tools ?? {}).find(([, op]) => op === operation)?.[0] ?? operation,
    // A helper's command concerns the call when the helper belongs to a voice dispatch.
    dispatchOf: (process) => helpers.dispatchOfRun(process.owner) });
  // What arrives on the page and what a session waits for reach the call too (session-notes.cjs).
  sessionNotes = require('../agents/helpers/session-notes.cjs').createSessionNotes({ voice, readCanvas: () => canvas.read(),
    toolName: (operation) => Object.entries(voiceProfile.tools ?? {}).find(([, op]) => op === operation)?.[0] ?? operation,
    dispatchOf: (runId) => helpers.dispatchOfRun(runId) });
  const stopRehearsal = process.env.ADAM_REHEARSE
    ? require('../agents/helpers/rehearsal.cjs').registerRehearsal({ add, fact })
    : null;
  require('../shell/terminal-commands.cjs').registerTerminal({ add, terminal, settings, adapters, agents });
  require('../browser/session-commands.cjs').registerBrowserSessions({ add, browser });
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
      ? agents.broker({ attemptId: grant.runId, ...throughBroker(name, args) }).then((value) => held(name, value, 60000, grant.runId))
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
    stdio: { command: process.execPath, args: [path.join(__dirname, '../integrations/mcp-client.cjs'), '--socket=' + api.socket],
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
      helpers.attach(relay);
      voiceRelay = relay;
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
    // The xAI API key of the Secrets Wallet, for a voice session on xAI (voice/xai-backend.cjs).
    xaiKey: () => { const { XAI } = require('../agents/voice/xai-settings.cjs'); try { return wallet.use(XAI.keyName, XAI.keyUse).secret; } catch { return ''; } },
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
      return held(name, value, 10000, 'voice');
    },
    observeVoiceCommand: (event) => shell.observe(event).catch(() => {}),
    access,
    cancelVoiceDispatches: helpers.cancelVoiceDispatches,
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
      stopRehearsal?.();
      stopCallSignals();
      helpers.close();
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
      canvas.close();
      sources.close();
    },
  };
}
module.exports = { createWorkspace, workerTools, publicTools };
