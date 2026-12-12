// Connections: the outside feeds a workspace is wired to. Each one is a backend source that
// panels and widgets subscribe to by its sourceId. They are made and removed by agents through
// commands, take effect at once, and are stored per workspace; there is no form for them.
//
// kind command is a connector: a command the book itself runs to fetch something (mail over IMAP,
// an API to poll), which keeps what it fetches in the book with source.put (book-sources.cjs).
// The book owns its process, so it does not depend on a helper run or a voice call lasting: Adam
// starts it when the book opens, starts it again when it ends, or runs it every so often (every).
// An agent may propose one; because it then runs unattended, with wallet credentials, it does
// nothing until the user approves it in Settings (connections.approve), and a change to its
// command or credentials needs approving again.
const fs = require('node:fs');
const { documentOf } = require('../../books/librorum-file.cjs');
const path = require('node:path');
const { createMailbox } = require('./mailbox.cjs');
// Kept files held in memory, where there is no book to keep mail in (a test of something else).
const memoryStore = () => {
  const held = new Map();
  return { write: (name, value) => { held.set(name, Buffer.from(value)); },
    read: (name) => { if (!held.has(name)) throw Object.assign(Error('No kept file ' + name), { code: 'ENOENT' }); return held.get(name); } };
};

const KINDS = ['feed', 'git', 'maildir', 'ci', 'command'];
// A connector that keeps ending is started again after a pause that doubles up to the longest;
// one that ran for a while before it ended starts again after the shortest.
const RESTART = { firstMs: 5000, longestMs: 300000, settledMs: 60000 };
const EVERY = { least: 60, most: 86400 };
const processIdOf = (id) => 'shell.connection.' + id;
const RESERVED = new Set(['files', 'git', 'processes', 'widgets', 'inbox', 'ci']);
const NAME = /^[a-z][a-z0-9-]{0,30}$/;

// root: the project folder. A Maildir inside it is kept as a path from that folder, so the
// connection holds when the folder is moved or renamed; one elsewhere is kept as given.
function normalize(input, root = null) {
  if (!KINDS.includes(input?.kind)) throw Error('kind must be one of: ' + KINDS.join(', '));
  if (input.kind === 'feed') {
    const id = input.id ?? 'news';
    if (!NAME.test(id) || RESERVED.has(id)) throw Error('Use a short lowercase name for the feed, such as news or releases');
    let url;
    try { url = new URL(input.url); } catch { throw Error('Give the feed an HTTP or HTTPS address'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw Error('Give the feed an HTTP or HTTPS address without credentials');
    return { id, kind: 'feed', url: url.href };
  }
  if (input.kind === 'git') {
    if (typeof input.id !== 'string' || !NAME.test(input.id) || RESERVED.has(input.id))
      throw Error('Use a distinct short lowercase id for this repository');
    if (!root || typeof input.path !== 'string' || !input.path)
      throw Error('Choose a repository folder inside the project');
    const project = fs.realpathSync(root);
    const folder = fs.realpathSync(path.resolve(root, input.path));
    const relative = path.relative(project, folder);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) ||
        !fs.existsSync(path.join(folder, '.git')))
      throw Error('Choose a Git worktree root inside the project; the project itself uses workspace.git');
    return { kind: 'git', id: input.id, path: relative };
  }
  if (input.kind === 'maildir') {
    if (typeof input.path !== 'string' || !input.path || (!path.isAbsolute(input.path) && !root))
      throw Error('Give the Maildir\'s path: absolute, or from the project folder');
    const dir = path.resolve(root ?? '', input.path);
    if (!['cur', 'new'].every((d) => fs.statSync(path.join(dir, d), { throwIfNoEntry: false })?.isDirectory()))
      throw Error('No Maildir at ' + dir + ' (a Maildir is a folder with cur and new folders in it). If it was moved, connect it again with its new path');
    const within = root ? path.relative(root, dir) : '';
    const inside = within && !within.startsWith('..') && !path.isAbsolute(within);
    if (input.consume !== undefined && typeof input.consume !== 'boolean') throw Error('consume must be true or false');
    return { id: 'inbox', kind: 'maildir', path: inside ? within : dir, ...(input.consume ? { consume: true } : {}), folder: dir };
  }
  if (input.kind === 'command') {
    const id = input.id;
    if (typeof id !== 'string' || !NAME.test(id) || RESERVED.has(id)) throw Error('Give the connector a short lowercase id, such as loopia-mail');
    const command = typeof input.command === 'string' ? input.command.trim() : '';
    if (!command || command.length > 4000) throw Error('Give the command the connector runs (up to 4000 characters)');
    const credentials = input.credentials ?? [];
    if (!Array.isArray(credentials) || credentials.length > 8 || !credentials.every((name) => typeof name === 'string' && name))
      throw Error('credentials is a list of up to 8 wallet credential names');
    if (input.every !== undefined && (!Number.isSafeInteger(input.every) || input.every < EVERY.least || input.every > EVERY.most))
      throw Error('every is a number of seconds from ' + EVERY.least + ' to ' + EVERY.most + '; leave it out for a command that keeps running');
    if (input.source !== undefined && (typeof input.source !== 'string' || !NAME.test(input.source))) throw Error('source is the short lowercase name the connector gives source.put');
    return { id, kind: 'command', command, ...(credentials.length ? { credentials: [...credentials] } : {}),
      ...(input.every ? { every: input.every } : {}), ...(input.source ? { source: input.source } : {}), ...(input.approved === true ? { approved: true } : {}) };
  }
  return { id: 'ci', kind: 'ci' };
}

// mail: the book's kept files for mail (mailbox.cjs): what a connected Maildir delivers is kept
// there, and the inbox is read from there.
// workspaceId: what a connector's source is named under (workspace.<source>). now, later: the clock
// and timer, given by a test.
function createConnections({ file, doc, adapters, notify = () => {}, root = null, mail = null, workspaceId = 'workspace',
  now = Date.now, later = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); } }) {
  const store = documentOf({ doc, file });
  // Every connection the workspace knows, connected or not: id -> { ...config, live, sourceId?, error? }.
  // live is what the user wants: true reconnects at startup, false stays off until asked.
  const known = new Map();
  const attach = (connection) => {
    let sourceId;
    if (connection.kind === 'feed') sourceId = adapters.connectFeed(connection.id, connection.url);
    else if (connection.kind === 'git') sourceId = adapters.mountGit(connection.id, path.resolve(root, connection.path));
    else if (connection.kind === 'maildir') {
      const { readMail, readMailBody } = createMailbox({ folder: connection.folder ?? null, store: mail ?? memoryStore(), consume: connection.consume === true });
      sourceId = adapters.connectMail(readMail, readMailBody);
    } else sourceId = adapters.setWorkflow(true);
    return sourceId;
  };
  const detach = (connection) => {
    if (connection.kind === 'command') { halt(connection); return; }
    if (!connection.sourceId) return;
    if (connection.kind === 'ci') adapters.setWorkflow(null);
    else adapters.disconnect(connection.id);
  };
  // folder (where a Maildir is right now) is worked out each time, never kept.
  const config = ({ sourceId, error, live, folder, ...rest }) => rest;
  // ----- connectors (kind command)
  // runner: { start({ id, command, title, credentials }), stop(id, reason), output(id) }, given
  // once the shell is up (begin). runs: id -> { phase: 'starting' | 'running' | 'waiting', since,
  // failures, cancel, next, last: { at, state, exitCode } }.
  let runner = null;
  const runs = new Map();
  const stopping = new Map();   // id -> the stop of its last process, which a new start waits for
  const announce = () => notify({ type: 'connections.changed', payload: { connections: list() } });
  const wanted = (connection) => known.get(connection.id) === connection && connection.live && connection.approved === true;
  const wait = (connection, ms) => {
    const run = runs.get(connection.id);
    run.phase = 'waiting';
    run.next = new Date(now() + ms).toISOString();
    run.cancel = later(() => { if (wanted(connection)) launch(connection); }, ms);
  };
  function launch(connection) {
    if (!runner || !wanted(connection)) return;
    const run = runs.get(connection.id) ?? { failures: 0 };
    runs.set(connection.id, run);
    run.cancel?.();
    delete run.cancel; delete run.next;
    if (run.phase === 'starting' || run.phase === 'running') return;
    run.phase = 'starting';
    Promise.resolve(stopping.get(connection.id)).then(() => runner.start({ id: processIdOf(connection.id), command: connection.command, title: 'Connection ' + connection.id, credentials: connection.credentials ?? [] }))
      .then(() => {
        if (run.phase !== 'starting') return;   // it has already ended, or been switched off
        run.phase = 'running';
        run.since = now();
        delete connection.error;
        announce();
      }, (error) => {
        if (runs.get(connection.id) !== run) return;
        connection.error = ('Could not start: ' + error.message).slice(0, 300);
        run.failures++;
        if (wanted(connection)) wait(connection, pause(connection, run));
        announce();
      });
  }
  const pause = (connection, run) => Math.max(connection.every ? connection.every * 1000 : 0, Math.min(RESTART.longestMs, RESTART.firstMs * 2 ** Math.max(0, run.failures - 1)));
  function halt(connection) {
    const run = runs.get(connection.id);
    if (!run) return;
    run.cancel?.();
    runs.delete(connection.id);
    if (run.phase === 'waiting' || run.phase === 'ended') return;
    const done = Promise.resolve().then(() => runner?.stop(processIdOf(connection.id), 'Its connection was switched off or changed.')).catch(() => {})
      .then(() => { if (stopping.get(connection.id) === done) stopping.delete(connection.id); });
    stopping.set(connection.id, done);
  }
  // A state of a shell process changed (shell.cjs onStatus): a connector that ended is run again.
  function processChanged(change) {
    const connection = [...known.values()].find((item) => item.kind === 'command' && processIdOf(item.id) === change?.processId);
    const run = connection && runs.get(connection.id);
    // The end of a process that was stopped for a change is not the end of the one replacing it.
    if (!run || stopping.has(connection.id) || ['awaiting-approval', 'running'].includes(change.state)) return;
    const ok = change.state === 'exited';
    const lasted = now() - (run.since ?? now());
    run.last = { at: new Date(now()).toISOString(), state: change.state, ...(change.exitCode != null ? { exitCode: change.exitCode } : {}) };
    run.phase = 'ended';
    // A connector that is run every so often ends each time; one meant to keep running should not.
    if (ok && connection.every) { run.failures = 0; delete connection.error; }
    else {
      run.failures = lasted >= RESTART.settledMs ? 1 : run.failures + 1;
      let tail = '';
      try { tail = String(runner?.output(processIdOf(connection.id)) ?? '').trim().split('\n').slice(-3).join(' / ').slice(-200); } catch {}
      connection.error = ((ok ? 'It ended, and is meant to keep running' : change.state === 'stopped' ? 'It was stopped' : 'It ended with exit code ' + (change.exitCode ?? '?')) + (tail ? ': ' + tail : '')).slice(0, 300);
    }
    if (wanted(connection)) wait(connection, ok && connection.every ? connection.every * 1000 : pause(connection, run));
    announce();
  }
  const commandView = (connection) => {
    const run = runs.get(connection.id);
    const status = !connection.live ? 'disconnected' : connection.approved !== true ? 'unapproved' : connection.error ? 'failed' : 'connected';
    return { ...config(connection), live: connection.live, status,
      ...(connection.source && connection.approved === true ? { sourceId: workspaceId + '.' + connection.source } : {}),
      ...(run ? { processId: processIdOf(connection.id), running: run.phase === 'running' || run.phase === 'starting' } : { running: false }),
      ...(run?.next ? { nextRun: run.next } : {}), ...(run?.last ? { lastRun: run.last } : {}), ...(connection.error ? { error: connection.error } : {}) };
  };

  const view = (connection) => connection.kind === 'command' ? commandView(connection) : ({ ...config(connection), ...(connection.kind === 'maildir' ? { path: path.resolve(root ?? '', connection.path) } : {}), live: connection.live,
    status: connection.sourceId ? (connection.error ? 'degraded' : 'connected') : connection.live ? 'failed' : 'disconnected',
    ...(connection.sourceId ? { sourceId: connection.sourceId } : {}), ...(connection.error ? { error: connection.error } : {}) });
  const list = () => [...known.values()].map(view);
  const persist = () => {
    store.write([...known.values()].map((connection) => ({ ...config(connection), live: connection.live })));
    notify({ type: 'connections.changed', payload: { connections: list() } });
  };
  // Bring one up. A failure leaves it known, still wanted live, with the reason to show.
  const bring = (connection) => {
    if (connection.kind === 'command') { delete connection.error; launch(connection); return true; }
    try {
      const checked = normalize(connection, root);
      connection.sourceId = attach(checked);
      delete connection.error;
      return true;
    } catch (error) {
      delete connection.sourceId;
      connection.error = String(error.message).slice(0, 300);
      // The folder is gone but the mail is in the book: the inbox still shows it, and the
      // connection says what is missing.
      if (connection.kind === 'maildir' && mail && createMailbox({ store: mail }).count()) {
        try { connection.sourceId = attach({ ...connection, folder: null }); return true; } catch {}
      }
      return false;
    }
  };

  // What the workspace had last time; a book without connections has none.
  let initial = [];
  try { initial = store.read(); } catch {}
  for (const entry of Array.isArray(initial) ? initial : []) {
    if (!KINDS.includes(entry?.kind)) continue;
    const id = entry.kind === 'feed' ? entry.id ?? 'news' : entry.kind === 'maildir' ? 'inbox' : entry.kind === 'ci' ? 'ci' : entry.id;
    if (typeof id !== 'string' || known.has(id)) continue;
    const connection = { ...entry, id, live: entry.live !== false };
    known.set(id, connection);
    // Live last time: reconnect now. Switched off by the user: stays off.
    if (connection.live) bring(connection);
  }

  return {
    list,
    connect(input) {
      const { approved, ...asked } = input ?? {};   // approval is the user's, never part of the request
      const checked = normalize(asked, root);
      const previous = known.get(checked.id);
      if (previous && previous.kind !== checked.kind)
        throw Error('connections.connect: ' + checked.id + ' is already a ' + previous.kind + ' connection; use another id');
      if (checked.kind === 'command') {
        // The same command with the same credentials stays approved; anything else is asked again.
        const same = previous?.approved === true && previous.command === checked.command &&
          JSON.stringify(previous.credentials ?? []) === JSON.stringify(checked.credentials ?? []);
        if (previous) detach(previous);
        const connection = { ...checked, live: true, ...(same ? { approved: true } : {}) };
        known.set(checked.id, connection);
        launch(connection);
        persist();
        return { ...view(connection), ...(same ? {} : { note: 'It does not run yet: the user approves a connector in Settings, Web apps and connections. Tell them it is waiting there.' }) };
      }
      if (previous) detach(previous);
      const connection = { ...checked, live: true };
      try { connection.sourceId = attach(checked); }
      catch (error) {
        if (previous?.sourceId) previous.sourceId = attach(normalize(previous, root));
        throw error;
      }
      known.set(checked.id, connection);
      persist();
      return view(connection);
    },
    // Switch a connection off and keep it, so it stays off next time and can be switched back on.
    disconnect(id) {
      const connection = known.get(id);
      if (!connection) throw Error('No connection named ' + id);
      detach(connection);
      delete connection.sourceId;
      delete connection.error;
      connection.live = false;
      persist();
      return view(connection);
    },
    reconnect(id) {
      const connection = known.get(id);
      if (!connection) throw Error('No connection named ' + id);
      if (connection.kind === 'command') {
        connection.live = true;
        if (connection.approved !== true) { persist(); throw Error('connections.reconnect: ' + id + ' waits for the user to approve it in Settings, Web apps and connections'); }
        // Now, not when the pause ends.
        const run = runs.get(id);
        if (run) run.failures = 0;
        delete connection.error;
        launch(connection);
        persist();
        return view(connection);
      }
      if (connection.sourceId && !connection.error) return view(connection);
      // Showing the book's mail without its folder: look for the folder again.
      if (connection.sourceId) { detach(connection); delete connection.sourceId; }
      connection.live = true;
      const up = bring(connection);
      persist();
      if (!up || connection.error) throw Error('connections.reconnect: ' + id + ' could not reconnect: ' + connection.error);
      return view(connection);
    },
    remove(id) {
      const connection = known.get(id);
      if (!connection) throw Error('No connection named ' + id);
      detach(connection);
      known.delete(id);
      persist();
      return { removed: id };
    },
    // The user's yes to a connector: it runs from now on, and again each time the book opens.
    approve(id, approved = true) {
      const connection = known.get(id);
      if (connection?.kind !== 'command') throw Error('connections.approve: no command connection named ' + id);
      if (approved) { connection.approved = true; delete connection.error; launch(connection); }
      else { detach(connection); delete connection.approved; delete connection.error; }
      persist();
      return view(connection);
    },
    // The shell is up: connectors that are approved and live start.
    begin(given) {
      runner = given;
      for (const connection of known.values()) if (connection.kind === 'command') launch(connection);
    },
    processChanged,
    close() {
      for (const run of runs.values()) run.cancel?.();
      runs.clear();
      runner = null;
    },
  };
}

function registerConnections({ add, connections }) {
  const str = { type: 'string' };
  add('connections.list', {}, [], () => connections.list(),
    'List the outside feeds this workspace knows: each with its status (connected, disconnected by the user, or failed with the reason), and for a connected one the sourceId that panels and widgets subscribe to.');
  add(
    'connections.connect',
    { kind: { type: 'string', enum: KINDS }, id: str, url: { type: 'string', maxLength: 2000 }, path: { type: 'string', maxLength: 4000 }, consume: { type: 'boolean' },
      command: { type: 'string', maxLength: 4000 }, credentials: { type: 'array' }, every: { type: 'integer' }, source: str },
    ['kind'],
    (args) => connections.connect(args),
    'Connect an outside feed as a live source, effective at once and again every time Adam starts. kind feed: an RSS or Atom url, with an optional short lowercase id (default news; another id adds another feed). kind maildir: the path of a local Maildir (absolute, or from the project folder); its mail is taken into the book and the inbox is read from the book, so it stays when the folder is gone. consume: true also removes each message from the folder once the book has it (for a folder that a connector writes for Adam alone, never for a mailbox another program uses). kind git: another Git worktree inside the project, with its own id and path. kind ci: GitHub Actions runs of this repository, added to the git source. kind command: a connector, for anything that has to be polled or kept open (mail over IMAP, an API): a command with an id, which the book itself runs in the workspace folder, so it does not end with your run or the voice call. It starts when the user has approved it in Settings, Web apps and connections (say so to them), starts again whenever Adam does, and is started again if it ends; with every (seconds, 60 or more) it is instead run to its end that often. credentials: wallet credential names, supplied as for shell.run. The command keeps what it fetches in the book with source.put (guide: sources), never in files; source names that source, so the connection reports its sourceId. Its status says whether it is running, when it last ran and why it failed. Connecting an id again replaces it. Returns the sourceId to use in open_panel or a widget bind.',
  );
  add('connections.disconnect', { id: str }, ['id'], (args) => connections.disconnect(args.id),
    'Switch a connection off by its id. It is kept, stays off across restarts, and can be switched on again with connections.reconnect. Panels bound to it stop updating.');
  add('connections.reconnect', { id: str }, ['id'], (args) => connections.reconnect(args.id),
    'Switch a disconnected or failed connection back on. If it cannot connect, the error says why.');
  add('connections.remove', { id: str }, ['id'], (args) => connections.remove(args.id), 'Forget a connection altogether.');
  add('connections.approve', { id: str, approved: { type: 'boolean' } }, ['id'], (args) => connections.approve(args.id, args.approved !== false),
    'Approve a connector (a command connection) so the book runs it, or take the approval back. For the user only.');
}

module.exports = { KINDS, normalize, createConnections, registerConnections };
