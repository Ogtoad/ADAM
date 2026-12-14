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
const callRoles = require('../agents/helpers/call-roles.cjs');
const { createPermissions, registerShell } = require('../shell/shell.cjs');
const { createWallet, registerWallet } = require('../wallet/wallet.cjs');
const { createApis, registerApis } = require('../api-programs/api.cjs');
const { registerRecordings } = require('../browser/browser-recordings.cjs');
const { documents, files: keptFiles, within } = require('../books/librorum-file.cjs');
// A panel put on the page showing: a block of that page where there is room (canvas-places.cjs).
const places = require('../canvas/layout/canvas-places.cjs');
const scope = { workspaceId: 'workspace' };
const host = { id: 'node-host', kind: 'host' },
  user = { id: 'local-owner', kind: 'user' };
const publicTools = [
  'extension.list',
  'extension.mount',
  'extension.unmount',
  'diagram.write',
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
  'template.list',
  'template.save',
  'template.delete',
  'template.default',
  'page.show',
  'canvas.place',
  'canvas.align',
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
  'browser.dom',
  'browser.storage',
  'browser.evaluate',
  'browser.devtools',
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
  'document.export.formats',
  'cache.metrics',
];
// Tools a dispatched helper may call through its run-bound broker. Ownership and caps are
// enforced per command.
const workerTools = [
  'extension.list',
  'diagram.write',
  // The book is read with one tool (read): pages, blocks, the outline, a search, the selection
  // and the layout are its options, any number of them in one call.
  'read',
  'call.report',
  'source.put',
  'source.info',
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
  'access.report',
  'guide.list',
  'guide.read',
  'shell.run',
  'shell.read',
  'shell.wait',
  'shell.write',
  'shell.stop',
  'shell.list',
  'canvas.move',
  // Where a block stands on its page (canvas-places.cjs).
  'canvas.place',
  'canvas.align',
  // A page of a design template (templates.mjs), to fill block by block.
  'template.list',
  'page.new',
  'chapter.move',
  'operation.status',
  'result.read',
  'result.search',
  'library.list',
  'library.request',
  'mcp.tools',
  'mcp.call',
  'cache.metrics',
  // The embedded browser's developer tools, so a helper can see what a page it was asked about
  // shows and does: its text, console, network, elements and storage, and scripts run in it as in
  // the DevTools console (credentials, cookies and tokens are redacted before any agent reads
  // them). Nothing here opens, navigates, signs in or records: those stay with the user and the
  // voice assistant. (browser.devtools opens the DevTools window for the user to look at.)
  'browser.sessions',
  'browser.page',
  'browser.console',
  'browser.network',
  'browser.request',
  'browser.har',
  'browser.dom',
  'browser.storage',
  'browser.evaluate',
  'browser.devtools',
  'browser.recordings',
  'browser.recording',
  // The browser worker's (call-roles.cjs SCOPES.browser): signing in and recording a workflow, what a
  // site's API is from what was recorded, the contract and program written from it, the
  // connections, and the names (never the values) of the wallet's credentials.
  'browser.signIn',
  'browser.record',
  'browser.stopRecording',
  'api.observed',
  'api.workflows',
  'api.saveContract',
  'api.list',
  'program.save',
  'program.run',
  'connections.list',
  'connections.connect',
  'connections.disconnect',
  'connections.reconnect',
  'wallet.names',
];
// What a helper thinking for a voice call mostly calls (models.cjs, codexToolNotes).
// The sessions of a call are of one kind. The one a turn of the call starts and the one another
// session hands work to have the same tools: the workspace's, and these. sessions.* is what a
// session does with the call's sessions: see the ones there are now, read one, search what
// earlier ones did and what the page said before a change, start, steer, stop and delete one,
// and pass. call.report speaks on the call. (voice.* is what a voice model that has tools of its
// own calls; a session of a call does not.) Which of them a session uses is its own judgement
// of the work in front of it.
// (Nothing to read the queue or subscribe with: a turn is given the whole queue, and whoever
// starts a session is told of what it does.)
const CALL_SESSION_TOOLS = ['sessions.list', 'sessions.read', 'sessions.dispatch', 'sessions.steer', 'sessions.stop', 'sessions.delete', 'call.pass', 'call.report'];
// What a session of a call is told outright on Codex, so that it need not look its tools up.
const CALL_TOOLS = [...CALL_SESSION_TOOLS, 'read', 'canvas.write', 'canvas.place', 'canvas.revise', 'canvas.erase', 'ui.effect'];
// A session a call's turn started (the route "Thinking in a call"), or one that was handed work on a call.
const ofCall = (run) => run?.route === 'assistant' || String(run?.origin ?? '').startsWith('voice-tool-');
// The workspace of one book. book: the open book file ({ db, entry() } from the app: the database
// that holds everything the book owns, and the library's entry for it, { id, title, protected }).
// runtimeDir: the book's runtime folder (sockets, materialised files; book-session.cjs).
// books: the app's books (books-host.cjs); agents reach only its agentCall (book.list, book.rename).
// exporter: { choose, printToPDF } from the app: the save dialog for exports and Electron's PDF printer.
async function createWorkspace({ book, runtimeDir, settings, browser, send, terminal, codexClient = null, openUrl = null, vault, pickPaths = null, exporter = {}, books = null, spelling = null, globalTalk = null, input = null }) {
  const { db } = book;
  const { MountRegistry } = require('../extensions/registry.cjs');
  const extensions = new MountRegistry();
  const docs = documents(db);
  const docOf = (name) => docs.of(name);
  // Prompt-cache measurements of every model route, kept with the book (counts and timings only).
  const cacheMetrics = require('../agents/providers/cache-metrics.cjs').createCacheMetrics({ docs });
  // A protected book held in memory writes no kept files out (book-session.cjs filesDir).
  const kept = keptFiles(db, { runtimeDir: book.filesDir === undefined ? runtimeDir : book.filesDir });
  // The Secrets Wallet comes first: the model endpoint’s API key is kept in it too.
  const wallet = createWallet({ doc: docOf('wallet'), vault, notify: send });
  // The wallet's OAuth sign-ins: signed in in the user's browser, renewed by Adam (wallet/oauth.cjs).
  const oauth = require('../wallet/oauth.cjs').createOAuth({ wallet, openExternal: (url) => openUrl?.(url) });
  const orchestration = require('../agents/helpers/orchestrator.cjs').createOrchestrationStore(db, text => wallet.redact(text));
  const MODEL_KEY = 'OpenAI-compatible endpoint';
  const modelKey = {
    name: MODEL_KEY,
    use: 'api:models',
    variable: 'OPENAI_API_KEY',
    read: () => { try { return wallet.use(MODEL_KEY, 'api:models').secret; } catch { return ''; } },
    write: (value) => {
      const existing = wallet.list().find((item) => item.name === MODEL_KEY);
      if (!value) { if (existing) wallet.remove(existing.id); return; }
      wallet.save({ id: existing?.id, name: MODEL_KEY, kind: 'variable', variable: 'OPENAI_API_KEY', secret: value, allow: existing?.allow.length ? existing.allow : ['api:models'] });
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
    extensions,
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
      // On the page showing, where there is room (the next page when it has none).
      await call('canvas.placePanel', { baseRevision: doc.revision, panel: { id, kind: 'browser', config: { url, sessionId }, placement: { kind: 'page' } } });
      return id;
    };
  }
  const apis = createApis({ doc: docOf('apis'), wallet, oauth, sources, scope, scheduler, notify: send });
  registerSchedules({ add, docs, scope, scheduler });
  // A result too long to hand a model whole is kept in a file it can search and read in ranges.
  const results = require('../agents/helpers/results.cjs').createResults({ files: within(kept, 'results/'), ownership: docOf('result-owners') });
  require('../agents/helpers/results.cjs').registerResults({ add, results });
  // The guide: read on request, never placed in a prompt.
  require('../access/mounted-tools.cjs').registerMountedTools({ registry: extensions, cmds });
  // (The guide also has the topics that other mounts bring: extensions/guide/topics.cjs.)
  extensions.mount('guide', require('../extensions/guide/index.cjs').extension, { extra: require('../extensions/guide/topics.cjs').watchTopics(extensions) });
  // The mounts this book may have or leave out (book-mounts.cjs): diagrams drawn from DOT.
  let canvasWrite = null;   // canvas-write.cjs, registered further down
  const dot = require('../extensions/dot/index.cjs').extension;
  const bookMounts = require('../extensions/book-mounts.cjs').createBookMounts({ registry: extensions, doc: docOf('extensions'), optional: [
    { id: 'diagram', title: 'Diagrams (DOT)', summary: 'Automata, flowcharts and other graphs written in DOT and drawn by Graphviz, as blocks on a page.', extension: dot,
      inputs: () => ({ draw: require('../extensions/drawing.cjs').createDrawing({ by: dot.id, canvas: () => canvasWrite }) }) },
  ] });
  require('../extensions/book-mounts.cjs').registerBookMounts({ add, mounts: bookMounts });
  const lookups = ['result.read', 'result.search'];
  // threshold: how much the caller's model should be handed at once.
  const held = (name, value, threshold, owner) => lookups.includes(name) ? value : results.hold(value, { threshold, tool: name, owner });
  const diagnose = require('../agents/helpers/diagnosis.cjs').registerRunDiagnosis({ add, agents, models, sources, user, scope, send });
  registerOperationStatus({ add, cmds });
  registerWallet({ add, wallet, oauth });
  registerApis({ add, apis, recorderOf: (sessionId) => browser.recorder(sessionId), recordingOf: (name) => browser.recordingEntries(name) });
  if (browser) registerRecordings({ add, browser });
  const { createWorkspaceConfig, registerWorkspaceConfig } = require('./workspace-config.cjs');
  // Themes: built-in ones and the book's own (kept files under themes/); the config names one.
  const themesStore = require('../ui/themes.cjs').createThemes({ files: within(kept, 'themes/') });
  const workspaceConfig = createWorkspaceConfig({ doc: docOf('workspace-config'), input, notify: send, themes: themesStore, spelling, globalTalk });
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
  const coordinatorTools = [...CALL_SESSION_TOOLS, 'sessions.fork', 'result.read', 'result.search'];
  const managedWorker = run => helpers.dispatch(run?.origin)?.managed === true;
  const toolsOf = run => {
    if (coordinatorOf(run)) return coordinatorTools;
    // A session started in a scope (sessions.dispatch scope) has the tools of that kind of task only.
    // A session that follows the call does not have the tools of the kinds of work that have a
    // worker of their own (widgets, browser): it hands that work to one. A worker started with
    // no scope, and every other helper run, has them all.
    const scope = helpers.dispatch(run?.origin)?.scope;
    const tools = scope ? callRoles.scopedTools(helperTools(), scope, ['call.report', 'operation.status'])
      : run?.route === 'assistant' ? helperTools().filter(name => !callRoles.WORKERS_ONLY.has(name)) : helperTools();
    if (managedWorker(run)) {
      const grants = tools.filter(name => name !== 'call.report');
      if (helpers.dispatch(run.origin).branch) grants.push('sessions.read');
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
  // text a change removed can be found and written back (sessions.history).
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
  const bookCommands = require('../books/books-commands.cjs').registerBookCommands({ add, canvas, books, endProcesses });
  require('../canvas/export/export.cjs').registerExport({ registry: extensions, add, canvas, choose: exporter.choose, printToPDF: exporter.printToPDF });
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
    // A turn a trigger or a waking signal starts runs on the wake route (Settings, Accounts).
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
  const wakeListener = wakeLib.createWakeListener({ sources, user, scope, deliver: (signal, options) => triggers.signal(signal, options) });
  const sessionAttention = require('../extensions/session-attention/index.cjs');
  extensions.mount('book-events', {
    id: 'book-events',
    activate(ctx) { ctx.provide('wake', { ...wakeLib.wakeEvents, value: wakeListener.listen }); },
  });
  extensions.mount('session-attention', sessionAttention.extension, { from: { mountId: 'book-events', name: 'wake' } });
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
    const title = (page) => places.titleOf(doc, page.id).slice(0, 80);
    // The pages of the chapter showing, in order (a new page the window shows is the last).
    const pages = [...doc.pages, ...(doc.pageId && !doc.pages.some((page) => page.id === doc.pageId) ? [{ id: doc.pageId }] : [])];
    if (!pages.length) pages.push({ id: '' });
    const current = Math.max(0, pages.findIndex((page) => page.id === doc.pageId));
    const linked = connections.list().map((item) => item.id + ' (' + (item.sourceId ?? item.status) + ')');
    return [
      'Folder: ' + settings.root,
      ...(['Book "' + doc.book.title + '", chapter ' + (doc.chapters.findIndex((chapter) => chapter.current) + 1) + ' of ' + doc.chapters.length + ' "' + (doc.chapters.find((chapter) => chapter.current)?.title ?? '') + '"']),
      pages.length + (pages.length === 1 ? ' page' : ' pages') + ' in this chapter; showing page ' + (current + 1) + (title(pages[current]) ? ' "' + title(pages[current]) + '"' : ''),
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
    if (mode === 'off') return nothing('Local commands are turned off for this agent in Settings, System.');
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
            : 'Adam runs this route\'s steps itself, so the model has the workspace tools only; let ' + provider + ' run its own steps (Settings, Coordination) for file work.');
        return {
          // Adam adds no sandbox of its own: the run lives in Adam's own process and its
          // provider's own rules decide what that provider's tools may do.
          description: 'A session of a call, or a helper it starts: one run in Adam\'s own process, completed by the provider its model is on (' + provider + ' by default) with the workspace tools' + (agent ? ', working in the workspace folder.' : '.'),
          tools: Object.fromEntries(['workspace.recent', ...helperTools(), ...mcp.permittedFor('worker')].map((name) => [name, name])),
          files: { read: inFolder, create: inFolder, edit: inFolder },
          commands: agent && permissions.mode('worker') === 'allow' ? { permitted: true, scope: settings.root, via: 'its provider\'s own shell (' + provider + '), inside that provider\'s sandbox and permission rules' }
            : agent ? nothing('Commands are not allowed outright (Settings, System), so its provider\'s own shell is off: each command goes through a shell widget.')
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
  // batch: any number of a run's tool calls as one structured call, so that a whole piece of
  // work (read these, remove those, start these workers, tell the user) is one step of the
  // model whatever its provider does with several calls. Each call inside goes through the
  // run's broker by itself: its own grant, limit and line in the run's log, and its own entry
  // in what the window shows. They run in the order given; one that fails does not stop the
  // rest unless stopOnError is set. done: the run's final answer, given with the calls, which
  // ends the run when they have run: no further step of the model to say it is finished.
  const BATCH = 'batch', BATCH_CALLS = 24;
  add(BATCH, { calls: { type: 'array', maxItems: BATCH_CALLS }, stopOnError: { type: 'boolean' }, done: { type: 'string', maxLength: 4000 } }, ['calls'],
    () => { throw Error('batch belongs to a session at work: it runs that session\'s own tools'); },
    'Several tool calls as one: calls is a list of { tool, arguments }, each any tool you have, run in the order given; the answer is results, one { tool, result } or { tool, error } per call. Put in one batch everything whose arguments you already know: reads, changes, sessions to start and what to tell the user. A call cannot use the result of an earlier one in the same batch. stopOnError true stops at the first call that fails and leaves the rest undone (for calls that only make sense after the one before). done: your final answer, when nothing in the results could change it: your turn then ends with the batch, with no further step.');
  // read: the one tool a session reads the book with. What it reads is said by its options, any
  // number of them in one call, so a session has one definition to know instead of seven, and
  // reads everything a piece of work needs at once.
  add('read', { pages: { type: 'array', maxItems: 20 }, pageIds: { type: 'array', maxItems: 20 }, blocks: { type: 'array', maxItems: 60 }, outline: { type: 'boolean' },
    pageList: { type: 'boolean' }, chapter: { type: 'integer' }, search: { type: 'string', maxLength: 200 }, kinds: { type: 'array' }, selection: { type: 'boolean' }, layout: { type: 'boolean' }, seen: { type: 'boolean' },
    find: { type: 'object' }, hits: { type: 'array', maxItems: 20 }, history: { type: 'object' }, sources: { type: 'boolean' }, source: { type: 'array', maxItems: 10 } }, [],
  async (a, principal) => {
    const wants = (list) => Array.isArray(list) && list.length;
    const searching = a.search !== undefined || wants(a.kinds);
    // seen: the page as it was in the user's window when they asked (page-reference.cjs), which is
    // kept for the caller's own request: what was in view of each block, not the page as it is now.
    if (a.seen) {
      const asCaller = { ...principal, grants: new Set([...(principal?.grants ?? []), 'read.page', 'read.block']) };
      const seen = [];
      for (const number of wants(a.pages) ? a.pages : [undefined]) seen.push(await cmds.call('read.page', number === undefined ? {} : { number }, asCaller));
      const whole = [];
      for (const blockId of a.blocks ?? []) whole.push(await cmds.call('read.block', { blockId }, asCaller));
      return { seen, ...(whole.length ? { blocks: whole } : {}) };
    }
    const beyond = a.find || wants(a.hits) || a.history || a.sources || wants(a.source);
    if (!wants(a.pages) && !wants(a.pageIds) && !wants(a.blocks) && !a.outline && !a.pageList && !searching && !a.selection && !a.layout && !beyond) return { page: await call('page.read', {}) };
    const out = {};
    // What the book keeps besides its pages: found and read as the caller, with what a reader may read.
    const reader = { ...principal, grants: new Set([...(principal?.grants ?? []), ...READS_AS]) };
    if (a.find) out.found = await cmds.call('book.search', a.find, reader);
    if (wants(a.hits)) { out.read = []; for (const ref of a.hits) out.read.push(await cmds.call('book.readHit', { ref }, reader)); }
    if (a.history) out.history = await cmds.call('sessions.history', a.history, reader);
    if (a.sources) out.sources = await cmds.call('sources.list', {}, reader);
    if (wants(a.source)) { out.source = []; for (const sourceId of a.source) out.source.push(await cmds.call('sources.snapshot', { sourceId }, reader)); }
    if (wants(a.pages) || wants(a.blocks))
      Object.assign(out, await call('page.read', { numbers: a.pages ?? [], blocks: a.blocks ?? [] }));
    if (wants(a.pageIds)) { out.pages = out.pages ?? []; for (const pageId of a.pageIds) out.pages.push(await call('page.read', { pageId })); }
    if (a.outline) Object.assign(out, await call('page.context', { all: true, ...(a.chapter === undefined ? {} : { chapter: a.chapter }) }));
    if (searching) out.hits = await call('canvas.search', { text: a.search ?? '', ...(wants(a.kinds) ? { kinds: a.kinds } : {}), ...(a.chapter === undefined ? {} : { chapter: a.chapter }) });
    // The pages of the chapter showing: number, id, which one is showing, title.
    if (a.pageList) out.pageList = await call('page.list', {});
    if (a.selection) out.selection = await call('canvas.selection', {});
    if (a.layout) out.layout = await call('canvas.overview', { preview: 0 });
    return out;
  }, 'Read the book: everything you need in one call, by any of these together. With nothing: the page the user is looking at, in full. A page is a canvas of blocks, each a box on it: x, y (its top-left corner), width and height as shares of the page with (0, 0) at its centre, from -0.5 to 0.5. A page read in full gives every block in reading order (top to bottom, then left to right) with its id, box and what it holds (every paragraph, heading, list item, table, image and formula with its id, kind and whole text, as Markdown where it has formatting), its free room (where a new block fits) and the type (letters per line at a width, line height), so that what you write is sized to fit. pageList true: the pages of the chapter showing (number, id, which is showing, title, how many blocks). pages: pages of the chapter showing by number, each in full. pageIds: pages of any chapter by id, each in full. blocks: single blocks of any chapter by id, whole, with their page. outline true: every page of the book in order (chapter, page number and id, title, how many blocks, lastEditedAt; open marks the page in view); with chapter, of that chapter only. search: words to find in every chapter (all of them, any order), with kinds to keep only blocks of those kinds (kinds alone lists them, as kinds ["heading1", "heading2"] lists the headings) and chapter to look in one; answers hits with block ids and their page. selection true: what the user has selected. layout true: every page of the chapter showing with where its blocks stand and its free room, without the text. seen true: the page as it was when the user asked (with pages, those pages), for when "this here" means what was on screen; blocks with seen gives those blocks whole as they were then. find { text, scopes, limit }: search what the book keeps, by words: scopes are pages (the default), resources, sessions, conversation, changes and results; each hit in found has a ref. hits: refs from found, each read in full. history { text, of, id, limit }: what is no longer there: what the page said before a change, and what sessions of this and earlier calls were given, wrote and did (of: all, changes or sessions; id: one change or session in full, a change as Markdown you can write back). sources true: the data sources the book keeps (mail, orders, readings and the like). source: source ids, each read now with its entries and status. Page numbers are places in the chapter and change when pages are moved; page and block ids are lasting.');
  const finishers = new Map();
  // The tool attachments of sessions that go on over several runs (below), and how long one is
  // kept after its session's last turn: a little longer than the provider keeps the process.
  const sessionAttachments = new Map();
  const gateTurns = new Map();
  const GATE_TURNS = 40;
  const SESSION_ATTACHMENT_MS = 12 * 60 * 1000;
  // What read reads with, whatever else its caller may do.
  const READS_AS = ['book.search', 'book.readHit', 'canvas.search', 'page.read', 'read.page', 'read.block', 'result.read', 'result.search', 'changes.search', 'content.read', 'sessions.history', 'sessions.read', 'sources.list', 'sources.snapshot'];
  const feedback = require('../agents/helpers/tool-feedback.cjs');
  const runTool = async (runId, name, args) => {
    // (Every call answers how it went first: tool-feedback.cjs.)
    if (name !== BATCH) return feedback.answered(held(name, feedback.answered(await agents.broker({ attemptId: runId, ...throughBroker(name, args) })), 60000, runId));
    const calls = args?.calls;
    if (!Array.isArray(calls) || !calls.length || calls.length > BATCH_CALLS || !calls.every((call) => call && typeof call === 'object' && typeof call.tool === 'string'))
      throw Error('batch: calls is a list of 1 to ' + BATCH_CALLS + ' { tool, arguments }');
    // The provider's own names for the tools (letters, digits, _ and -) are taken as well.
    const granted = [...toolsOf(agents.get(runId)), ...serverToolsOf(agents.get(runId))];
    // So is the name a provider's client shows them under (mcp__adam__canvas_write, tools.…):
    // a model writes in a batch the name it would call. One that is no tool of the run is
    // refused with the names that are, so its next step can use them.
    const plain = (tool) => String(tool).trim().replace(/^tools\./, '').replace(/^mcp__[A-Za-z0-9-]+__/, '');
    const named = (asked) => { const tool = plain(asked); return granted.find((name) => name === tool || name.replace(/[^A-Za-z0-9_-]/g, '_') === tool) ?? (tool === BATCH ? BATCH : null); };
    const results = [];
    let failed = false;
    for (const call of calls) {
      const tool = named(call.tool) ?? call.tool;
      if (!named(call.tool)) { agents.log(runId, 'event', 'Tool call refused ' + String(call.tool).slice(0, 200) + ': a batch named it, and the run has no tool of that name'); failed = true; results.push(feedback.failure(call.tool, 'No tool of yours has this name. In a batch, name a tool as in: ' + granted.slice(0, 60).join(', '))); continue; }
      if (failed && args.stopOnError) { results.push(feedback.failure(tool, 'Not run: an earlier call of the batch failed.')); continue; }
      try {
        if (tool === BATCH) throw Error('a batch does not hold a batch');
        results.push({ tool, result: await runTool(runId, tool, call.arguments ?? {}) });
      } catch (error) { failed = true; results.push(feedback.failure(tool, error)); }
    }
    const done = typeof args.done === 'string' ? args.done.trim() : '';
    // A batch that failed in part does not end the run on an answer written before it ran.
    const outcome = failed ? (results.some((item) => item.outcome !== 'failed') ? 'done_with_changes' : 'failed') : results.some((item) => item.result?.outcome === 'done_with_changes') ? 'done_with_changes' : 'done';
    if (done && !failed && finishers.has(runId)) { finishers.get(runId)(done); return { outcome, results, ended: true }; }
    return { outcome, ...(failed ? { changes: ['Not every call was done: see each result\'s outcome.'] } : {}), results, ...(done && failed ? { notEnded: 'A call failed, so your turn goes on: deal with it, then answer.' } : {}) };
  };
  agents.workerTools = {
    coordinator: coordinatorOf,
    grants: (run) => toolsOf(run),
    // The shell commands a run started and their end, so a run does not end on a stale answer.
    commands: (run) => shell.ofRun(run.runId),
    settled: (processId, signal) => shell.settled(processId, signal),
    route: (run) => models.routeFor(run.route ?? run.role, run.selection),
    // The model and reasoning effort asked for, for the run's log; '' is the provider's own default.
    asked: (run) => { const route = models.route(run.route ?? run.role); const own = !run.selection?.provider || run.selection.provider === route.provider;
      return { model: run.selection?.model ?? (own ? route.model : '') ?? '', effort: run.selection?.effort ?? (own && !run.selection?.model ? route.effort : '') ?? '' }; },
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
      const names = [...toolsOf(run).filter(name => !hidden.includes(name)), ...serverToolsOf(run), BATCH];
      const manager = coordinatorOf(run);
      // A session of a voice call is told its role and its loop first (helpers/call-roles.cjs).
      const text = manager ? callRoles.ORCHESTRATOR : (run.route === 'assistant' ? callRoles.MITOSIS + '\n\n' : '') + system +
        '\nAct through the tools you have been given: they reach the user\'s Adam workspace (its canvas, widgets, sources and shell). Use them to do the work, then reply with a short account of what you did. If a tool fails, say which and why. When you are unsure how something works here, guide.read has it (guide.list names the topics). Data you fetch or a script of yours fetches (mail, orders, readings) is kept in the book with source.put, with the script\'s own state; never leave it in files or folders for Adam to read (guide: sources). Something that must keep polling after you are done is a connector: connections.connect with kind command, which the book runs once the user approves it; a command of yours ends when you do. What you report for the user to read goes on the page as text (canvas.write); a widget is for something live or interactive, not for a report.' +
        (models.stepsBy(run.route ?? run.role, run.selection) === 'adam' ? '' : '\nYour working directory is the user\'s workspace folder: read, create and change files and run commands there yourself when the assignment calls for it.');
      // A run that thinks for a voice call: the user waits for it in silence. On Codex it is told
      // its tools outright, and its app-server is kept between its turns (models.cjs). Each turn of
      // the call's helper is given all it needs by the call (codex-backend.cjs turnContext), so
      // the provider keeps no thread or session of it: none is left behind, in any number of turns.
      const forCall = run.route === 'assistant';
      const dispatchTools = ['sessions.dispatch', 'sessions.fork', 'voice.dispatch'];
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
        properties.effort = { ...properties.effort, description: 'Optional reasoning effort. Omit for the default, which is low: name a higher one only for work that needs the thought. Published choices by model: ' +
          catalog.map(m => (m.short || m.id) + ' (' + (m.efforts.join(', ') || 'default') + (m.effortLevelsUnreported ? ', endpoint validates other levels' : '') + ')').join('; ') };
        return { ...tool, inputSchema: { ...tool.inputSchema, properties, required } };
      });
      const onCall = ofCall(run);
      // A session started in a scope is told what that scope needs: how to write on the page, and
      // the page in view with the outline of the book, so that it acts without a step to read.
      const scope = callRoles.SCOPES[helpers.dispatch(run.origin)?.scope];
      const handed = managedWorker(run) || (onCall && !forCall);
      if (handed && scope?.book && !run.continues) {
        try { prompt = 'The book as it is now (open: the page the user is looking at, its blocks in reading order, each with its box and the blocks it holds with their ids and whole text; freeRoom: where there is room on it; units, viewport and type: the canvas\'s shape and the letters a line holds at a width, with readingWidth, the width running text gets, to size what you write; pages: the pages of the chapter, by title; selection: what the user has selected, when anything' + (scope.templates ? '; templates: the design templates laid out for this page\'s shape, each with its blocks numbered in order (hint, box, how it is set, figure true for a place for a figure), to lay the page out by: canvas.write { template, block }' : '') + '):\n' + JSON.stringify({ ...(await call('page.context', { room: 12000 })), selection: (await call('canvas.selection', {}).catch(() => null)) ?? undefined,
          // (Whoever lays out the page has the templates at hand, with no step to list them.)
          ...(scope.templates ? { templates: (await call('template.list', {}).catch(() => [])).map(({ name, note, blocks }) => ({ name, note, blocks: blocks.map((block, index) => ({ block: index + 1, ...block })) })) } : {}) }) + '\n\nYour assignment:\n' + prompt; } catch {}
      }
      const notes = (managedWorker(run) ? '\n' + callRoles.WORKER : onCall && !forCall ? '\n' + callRoles.SPLIT : '')
        + (handed && (scope ? scope.style : true) ? '\n\n' + callRoles.PAGE_STYLE : '')
        + (handed && scope?.brief ? '\n\n' + scope.brief : '')
        + (onCall && models.routeFor(run.route ?? run.role, run.selection) === 'codex' ? models.codexToolNotes(descriptors, CALL_TOOLS) : '');
      const previous = onCall && run.continues ? agents.get(run.continues) : null;
      const recoverPrompt = previous ? (message) => {
        const lines = agents.logTail(previous.runId, 'all', 24).map((line) => line.text);
        const context = [previous.prompt.slice(0, 1200), ...lines, previous.output.slice(-2000)].join('\n');
        const room = Math.min(12000, 64000 - message.length - 80);
        return room > 0 ? 'Recorded context of the task you are continuing:\n' + context.slice(-room) + '\n\n' + message : message;
      } : null;
      const branch = helpers.dispatch(run.origin)?.branch;
      if (branch) prompt = 'Snapshot of ' + branch.from + ' at run log entry ' + branch.through + '. Page through sessions.read from after 0 for older evidence. Earlier branch points: ' + JSON.stringify(branch.ancestors ?? []) + '\n' + branch.context + '\n\nAssignment: ' + prompt;
      let attachment;
      // The session this run is a turn of, when it is one that goes on: the coordinator of its
      // call, or the task a follow-up continues (the same over all its follow-ups).
      let kept = null;
      run.attachKey = manager ? (callContext.get(run.origin)?.base ? 'coordinator:' + callContext.get(run.origin).base : null) : previous?.attachKey ?? (forCall ? null : 'task:' + run.runId);
      const attachKey = run.attachKey;
      // A batch that carries the final answer (done) ends the run when it has run: the provider's
      // call is stopped, and the run ends with that answer.
      const early = new AbortController();
      const ended = new Promise((resolve) => finishers.set(run.runId, resolve));
      const outer = signal;
      signal = outer ? AbortSignal.any([outer, early.signal]) : early.signal;
      const provider = models.complete({ role: run.route ?? run.role, ...run.selection, system: manager ? text : text + notes, coordinator: Boolean(manager), prompt, signal, warm: forCall, keep: !forCall && !book.entry().protected, resume: previous ? previous.providerSession : resume, onSession,
        forkParent: Boolean(previous), recoverPrompt, callId: callContext.get(run.origin)?.base ?? helpers.dispatch(run.origin)?.callId,
        // The call's record is held by the provider where it can be (models.cjs forkOfBase); a
        // protected book leaves nothing with a provider, so its turns are told it each time.
        ...(callContext.get(run.origin)?.record ? { record: callContext.get(run.origin).record, ...(book.entry().protected || manager ? {} : { base: callContext.get(run.origin).base }) } : {}), ...(live ? { live } : {}),
        tools: descriptors,
        callTool: (name, args) => runTool(run.runId, name, args),
        workspace: manager ? undefined : settings.root,
        // Commands are the user's to allow (Settings, System): unless they are allowed outright, the
        // provider's own shell is off and every command goes through a shell widget, asked or refused.
        commands: permissions.mode('worker') === 'allow',
        // The coordinator of a call is one session over the call's turns: its process is kept (models.cjs).
        ...(manager && callContext.get(run.origin)?.base ? { warmKey: 'coordinator:' + callContext.get(run.origin).base } : {}),
        mcpServer: () => {
          // A session that goes on over several runs has one attachment for all of them, so the
          // provider process kept open between its turns still reaches its tools: it is this
          // run's now, nobody's when the run has ended, and removed when the session has had no
          // turn for a while. (Another turn of it under way, or other tools: an attachment of its own.)
          const held = attachKey ? sessionAttachments.get(attachKey) : null;
          if (held && !held.active && held.names === names.join(',')) {
            clearTimeout(held.timer);
            held.active = true;
            held.attachment.bind({ runId: run.runId, tools: names, descriptors });
            attachment = held.attachment;
            kept = held;
          } else {
            if (held && !held.active) { clearTimeout(held.timer); sessionAttachments.delete(attachKey); held.attachment.revoke(); }
            attachment = api.grantRun({ runId: run.runId, tools: names, descriptors });
            if (attachKey && !sessionAttachments.get(attachKey)?.active) { kept = { attachment, names: names.join(','), active: true, timer: null }; sessionAttachments.set(attachKey, kept); }
          }
          // The bridge is a node script; inside Electron the app's own binary runs it as node.
          return { command: process.execPath, args: [path.join(__dirname, '../integrations/mcp-client.cjs'), attachment.descriptor],
            env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {} };
        },
      });
      provider.catch(() => {});
      return Promise.race([provider, ended.then((answer) => { early.abort(Object.assign(Error('The run ended with the answer its batch carried'), { drain: true })); return { text: answer, endedBy: BATCH }; })])
        .finally(() => {
          finishers.delete(run.runId);
          if (!kept) { attachment?.revoke(); return; }
          kept.active = false;
          kept.attachment.rest();
          kept.timer = setTimeout(() => { if (sessionAttachments.get(attachKey) === kept && !kept.active) { sessionAttachments.delete(attachKey); kept.attachment.revoke(); } }, SESSION_ATTACHMENT_MS);
          kept.timer.unref?.();
        });
    },
  };
  require('../canvas/layout/canvas-view.cjs').registerCanvasView({ add, canvas, geometry: () => geometry, viewId });
  require('../canvas/layout/panel-layout.cjs').registerPanelLayout({ add, canvas, save: (args) => call('canvas.save', args) });
  canvasWrite = require('../canvas/editing/canvas-write.cjs').registerCanvasWrite({
    add,
    canvas,
    save: (args) => call('canvas.save', args),
    geometry: () => geometry,
    // The book's type, for sizing what is written (workspace-config.cjs).
    config: () => workspaceConfig.read(),
    catalog: () => sources.list(user, scope),
    // The design templates the user saved (the app's own are in templates.mjs).
    templates: docOf('design-templates'),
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
      const panel = { id: panelId, kind: 'shell', config, placement: { kind: 'page' } };
      doc.panels.push(panel);
      places.placeWidget('shell.run', doc, panel);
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
      // Each named entry under its own variable's name (wallet.cjs variables).
      env: (names = []) => wallet.variables(names, 'shell'),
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
      ? runTool(grant.runId, name, args)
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
    // The request filter of a call (codex-backend.cjs filtered): true when what the user said
    // asks for something, false when not, null when there is no answer, 'off' when nobody can
    // be asked. One small, fast model of the provider the call's helper runs on (models.cjs,
    // small). On Claude it has a process of its own, kept for the call so an answer takes under
    // a second, and started again every GATE_TURNS so what it has been told does not grow with
    // the call; on Codex each answer is a thread of the app-server every completion shares; the
    // endpoint is asked afresh each time, with room for a model that reasons before its word.
    requestGate: async ({ text = '', before = [], key, by = 'user', warm = false }) => {
      const count = gateTurns.set(key, (gateTurns.get(key) ?? 0) + 1).get(key);
      if (gateTurns.size > 8) gateTurns.delete(gateTurns.keys().next().value);
      try {
        const on = await models.small('assistant');
        if (!on) return 'off';
        const out = await models.complete({ role: 'assistant', ...on, system: callRoles.GATE, coordinator: true, maxTokens: on.provider === 'openai' ? 256 : 16, measure: null,
          prompt: warm ? 'The call begins. Answer NO.' : (before.length ? 'Said just before:\n' + before.join('\n') + '\n\n' : '') + (by === 'voice' ? 'The voice says: ' : 'The user says: ') + String(text).slice(0, 2000),
          warmKey: 'gate:' + key + ':' + Math.floor(count / GATE_TURNS) });
        const word = String(out?.text ?? '').trim().toUpperCase();
        return word.startsWith('YES') ? true : word.startsWith('NO') ? false : null;
      } catch { return null; }
    },
    // The endpoint of Settings, Accounts with its key, for a voice session Adam opens itself.
    endpointAccess: () => models.endpoint(),
    // The xAI API key of the Secrets Wallet, for a voice session on xAI (voice/port/port-server.cjs).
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
      try {
        extensions.close();
      } finally {
        adapters.close();
        canvas.close();
        sources.close();
      }
    },
  };
}
module.exports = { createWorkspace, workerTools, publicTools };
