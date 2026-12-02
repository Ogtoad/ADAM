// Connections: the outside feeds a workspace is wired to. Each one is a backend source that
// panels and widgets subscribe to by its sourceId. They are made and removed by agents through
// commands, take effect at once, and are stored per workspace; there is no form for them.
const fs = require('node:fs');
const { documentOf } = require('./librorum-file.cjs');
const path = require('node:path');
const { providers } = require('./providers.cjs');
const { createMailbox } = require('./mailbox.cjs');
// Kept files held in memory, where there is no book to keep mail in (a test of something else).
const memoryStore = () => {
  const held = new Map();
  return { write: (name, value) => { held.set(name, Buffer.from(value)); },
    read: (name) => { if (!held.has(name)) throw Object.assign(Error('No kept file ' + name), { code: 'ENOENT' }); return held.get(name); } };
};

const KINDS = ['feed', 'maildir', 'ci'];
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
  return { id: 'ci', kind: 'ci' };
}

// mail: the book's kept files for mail (mailbox.cjs): what a connected Maildir delivers is kept
// there, and the inbox is read from there.
function createConnections({ file, doc, adapters, notify = () => {}, root = null, mail = null }) {
  const store = documentOf({ doc, file });
  // Every connection the workspace knows, connected or not: id -> { ...config, live, sourceId?, error? }.
  // live is what the user wants: true reconnects at startup, false stays off until asked.
  const known = new Map();
  const attach = (connection) => {
    let sourceId;
    if (connection.kind === 'feed') sourceId = adapters.connectFeed(connection.id, connection.url);
    else if (connection.kind === 'maildir') {
      const { readMail, readMailBody } = createMailbox({ folder: connection.folder ?? null, store: mail ?? memoryStore(), consume: connection.consume === true });
      sourceId = adapters.connectMail(readMail, readMailBody);
    } else sourceId = adapters.setWorkflow(providers({ workflow: true }).readWorkflow);
    return sourceId;
  };
  const detach = (connection) => {
    if (!connection.sourceId) return;
    if (connection.kind === 'ci') adapters.setWorkflow(null);
    else adapters.disconnect(connection.id);
  };
  // folder (where a Maildir is right now) is worked out each time, never kept.
  const config = ({ sourceId, error, live, folder, ...rest }) => rest;
  const view = (connection) => ({ ...config(connection), ...(connection.kind === 'maildir' ? { path: path.resolve(root ?? '', connection.path) } : {}), live: connection.live,
    status: connection.sourceId ? (connection.error ? 'degraded' : 'connected') : connection.live ? 'failed' : 'disconnected',
    ...(connection.sourceId ? { sourceId: connection.sourceId } : {}), ...(connection.error ? { error: connection.error } : {}) });
  const list = () => [...known.values()].map(view);
  const persist = () => {
    store.write([...known.values()].map((connection) => ({ ...config(connection), live: connection.live })));
    notify({ type: 'connections.changed', payload: { connections: list() } });
  };
  // Bring one up. A failure leaves it known, still wanted live, with the reason to show.
  const bring = (connection) => {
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
    const id = entry.kind === 'feed' ? entry.id ?? 'news' : entry.kind === 'maildir' ? 'inbox' : 'ci';
    if (known.has(id)) continue;
    const connection = { ...entry, id, live: entry.live !== false };
    known.set(id, connection);
    // Live last time: reconnect now. Switched off by the user: stays off.
    if (connection.live) bring(connection);
  }

  return {
    list,
    connect(input) {
      const checked = normalize(input, root);
      const previous = known.get(checked.id);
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
  };
}

function registerConnections({ add, connections }) {
  const str = { type: 'string' };
  add('connections.list', {}, [], () => connections.list(),
    'List the outside feeds this workspace knows: each with its status (connected, disconnected by the user, or failed with the reason), and for a connected one the sourceId that panels and widgets subscribe to.');
  add(
    'connections.connect',
    { kind: { type: 'string', enum: KINDS }, id: str, url: { type: 'string', maxLength: 2000 }, path: { type: 'string', maxLength: 4000 }, consume: { type: 'boolean' } },
    ['kind'],
    (args) => connections.connect(args),
    'Connect an outside feed as a live source, effective at once and again every time Adam starts. kind feed: an RSS or Atom url, with an optional short lowercase id (default news; another id adds another feed). kind maildir: the path of a local Maildir (absolute, or from the project folder); its mail is taken into the book and the inbox is read from the book, so it stays when the folder is gone. consume: true also removes each message from the folder once the book has it (for a folder that a connector writes for Adam alone, never for a mailbox another program uses). kind ci: GitHub Actions runs of this repository, added to the git source. Connecting an id again replaces it. Returns the sourceId to use in open_panel or a widget bind.',
  );
  add('connections.disconnect', { id: str }, ['id'], (args) => connections.disconnect(args.id),
    'Switch a connection off by its id. It is kept, stays off across restarts, and can be switched on again with connections.reconnect. Panels bound to it stop updating.');
  add('connections.reconnect', { id: str }, ['id'], (args) => connections.reconnect(args.id),
    'Switch a disconnected or failed connection back on. If it cannot connect, the error says why.');
  add('connections.remove', { id: str }, ['id'], (args) => connections.remove(args.id), 'Forget a connection altogether.');
}

module.exports = { KINDS, normalize, createConnections, registerConnections };
