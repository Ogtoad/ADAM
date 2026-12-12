// What Adam shares with outside MCP clients (another Adam, Claude, ChatGPT through a
// tunnel, an inspector), and with whom. The user sets it in Settings, Sharing:
//
//   the workspace's sharing scope: the most any client may get (which data, which tools);
//   named clients: each with its own token and its own scope inside the workspace's, revocable.
//
// Data comes in four kinds, each bringing the read tools and resources that show it:
//   canvas    the pages: page.list, page.read, page.context, canvas.read, canvas.overview,
//             canvas.search, content.read of pages and blocks; resources adam://canvas/pages/<page id> (any
//             page; the pages of the chapter showing are listed) and
//             adam://canvas/chapters/<number>/pages/<number> (a page by its place in the book)
//   sources   the chosen registered sources: sources.list, sources.snapshot;
//             resources adam://sources/<sourceId>
//   signals   what changes in those sources, as it happens: signals.poll (a cursor and a wait,
//             for clients whose models only call tools) and resources/subscribe on the source's
//             resource, answered with notifications/resources/updated (for clients that follow
//             resources); changes.search
//   sessions  running and finished agent sessions: agent.status, agent.sessions, agent.follow,
//             agent.logs, agent.diagnose, content.read of results; resources adam://sessions
//             and adam://sessions/<runId>, subscribable; and, over the socket, AHP read-only
//   tools     any further tool the owner's attachment has (publicTools and the connected
//             external MCP servers' tools), one by one.
// Each of the four kinds also brings the book's search, book.search and book.readHit, which
// answers under the caller's grants (books/book-search.cjs).
//
// A new workspace shares nothing with anyone but its owner, whose own attachment is unchanged.
// Tokens are 32 random bytes, shown once when made; only their SHA-256 is stored, in the
// book's sharing document, and a presented token is compared in constant time. Every call is checked against the
// client's scope as it stands at that moment, so a change or a revocation applies at once.
const { documentOf } = require('../books/librorum-file.cjs');
const { EventEmitter } = require('node:events');
const { createHash, randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');

const DATA = ['canvas', 'sources', 'signals', 'sessions'];
const DATA_TOOLS = {
  canvas: ['book.search', 'book.readHit', 'canvas.read', 'canvas.overview', 'page.list', 'page.read', 'page.context', 'canvas.search', 'content.read'],
  sources: ['book.search', 'book.readHit', 'sources.list', 'sources.snapshot'],
  signals: ['book.search', 'book.readHit', 'signals.poll', 'changes.search'],
  sessions: ['book.search', 'book.readHit', 'agent.status', 'agent.sessions', 'agent.follow', 'agent.logs', 'agent.diagnose', 'content.read'],
};
const IMPLIED = new Set(Object.values(DATA_TOOLS).flat());
const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const LIMITS = { clients: 50, tools: 400, sources: 200 };
const EMPTY = { canvas: false, sources: [], signals: false, sessions: false, tools: [] };
const hash = (token) => createHash('sha256').update(String(token)).digest();

function normalize(scope = {}, key = 'scope') {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) throw Error('Invalid ' + key);
  const unknown = Object.keys(scope).find((name) => ![...DATA, 'tools'].includes(name));
  if (unknown) throw Error('Unknown ' + key + ' field ' + unknown + '. Fields: ' + [...DATA, 'tools'].join(', '));
  const list = (value, name, limit) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > limit || !value.every((item) => typeof item === 'string' && item.length <= 200)) throw Error('Invalid ' + key + '.' + name);
    return [...new Set(value)];
  };
  for (const flag of ['canvas', 'signals', 'sessions'])
    if (scope[flag] !== undefined && typeof scope[flag] !== 'boolean') throw Error(key + '.' + flag + ' must be true or false');
  return { canvas: scope.canvas === true, sources: list(scope.sources, 'sources', LIMITS.sources), signals: scope.signals === true,
    sessions: scope.sessions === true, tools: list(scope.tools, 'tools', LIMITS.tools).filter((tool) => !IMPLIED.has(tool)) };
}

// The part of a client's scope the workspace's scope allows.
function within(scope, ceiling) {
  const sources = ceiling.sources.includes('*') ? scope.sources : scope.sources.includes('*') ? ceiling.sources : scope.sources.filter((id) => ceiling.sources.includes(id));
  return { canvas: scope.canvas && ceiling.canvas, sources, signals: scope.signals && ceiling.signals && sources.length > 0,
    sessions: scope.sessions && ceiling.sessions, tools: scope.tools.filter((tool) => ceiling.tools.includes(tool)) };
}

function createSharing({ file, doc }) {
  const store = documentOf({ doc, file });
  const events = new EventEmitter();
  let state = { version: 1, scope: { ...EMPTY }, clients: [], http: { enabled: false, port: 0 } };
  try {
    const stored = store.read();
    state = { ...state, ...stored, scope: normalize(stored.scope ?? {}), clients: Array.isArray(stored.clients) ? stored.clients : [] };
  } catch {}
  const persist = () => {
    store.write(state);
    events.emit('changed');
  };
  const find = (id) => {
    const client = state.clients.find((item) => item.id === id);
    if (!client) throw Error('Unknown client ' + id + '. Clients: ' + (state.clients.map((item) => item.id).join(', ') || 'none'));
    return client;
  };
  const mint = () => {
    const token = 'adam_' + randomBytes(32).toString('base64url');
    return { token, tokenHash: hash(token).toString('hex') };
  };
  // A client's scope as it applies now: its own, inside the workspace's, with the read tools its
  // data brings.
  function effective(id) {
    const client = state.clients.find((item) => item.id === id);
    if (!client) return undefined;
    const scope = within(normalize(client.scope), state.scope);
    const tools = new Set(scope.tools);
    for (const kind of DATA) if (kind === 'sources' ? scope.sources.length : scope[kind]) for (const tool of DATA_TOOLS[kind]) tools.add(tool);
    return { ...scope, tools, allSources: scope.sources.includes('*') };
  }
  const describe = (client) => {
    const scope = effective(client.id);
    return { id: client.id, name: client.name, scope: normalize(client.scope), effective: { ...scope, tools: [...scope.tools].sort() },
      createdAt: client.createdAt, ...(client.lastUsedAt ? { lastUsedAt: client.lastUsedAt } : {}) };
  };
  return {
    events,
    read: () => ({ scope: state.scope, clients: state.clients.map(describe), http: { ...state.http } }),
    setScope(scope) {
      state.scope = normalize(scope);
      persist();
      return state.scope;
    },
    addClient({ name, scope = {} }) {
      if (typeof name !== 'string' || !NAME.test(name.trim())) throw Error('Give the client a name of letters, digits, spaces, dots, dashes or underscores (at most 60)');
      if (state.clients.length >= LIMITS.clients) throw Error('At most ' + LIMITS.clients + ' clients');
      if (state.clients.some((item) => item.name.toLowerCase() === name.trim().toLowerCase())) throw Error('A client named ' + name.trim() + ' already exists');
      const { token, tokenHash } = mint();
      const client = { id: 'c-' + randomUUID().slice(0, 8), name: name.trim(), tokenHash, scope: normalize(scope), createdAt: new Date().toISOString() };
      state.clients.push(client);
      persist();
      return { client: describe(client), token };
    },
    updateClient({ id, name, scope }) {
      const client = find(id);
      if (name !== undefined) {
        if (typeof name !== 'string' || !NAME.test(name.trim())) throw Error('Invalid name');
        client.name = name.trim();
      }
      if (scope !== undefined) client.scope = normalize(scope);
      persist();
      events.emit('scope', id);
      return describe(client);
    },
    // A new token for a client; the old one stops working at once.
    rotate(id) {
      const client = find(id);
      const { token, tokenHash } = mint();
      client.tokenHash = tokenHash;
      persist();
      events.emit('revoked', id);
      return { client: describe(client), token };
    },
    revoke(id) {
      const client = find(id);
      state.clients = state.clients.filter((item) => item !== client);
      persist();
      events.emit('revoked', id);
      return { revoked: client.name };
    },
    setHttp({ enabled, port }) {
      if (enabled !== undefined && typeof enabled !== 'boolean') throw Error('enabled must be true or false');
      if (port !== undefined && (!Number.isSafeInteger(port) || port < 0 || port > 65535 || (port > 0 && port < 1024))) throw Error('port must be 0 (any free port) or 1024–65535');
      state.http = { enabled: enabled ?? state.http.enabled, port: port ?? state.http.port };
      persist();
      return { ...state.http };
    },
    http: () => ({ ...state.http }),
    // The client a token belongs to, or nothing. Constant-time on the hash. A token made
    // before the app was named Adam starts with hws_ and holds until it is revoked.
    authenticate(token) {
      if (typeof token !== 'string' || !/^(adam|hws)_/.test(token) || token.length > 200) return undefined;
      const presented = hash(token);
      return this.authenticateBy((stored) => stored.length === presented.length && timingSafeEqual(stored, presented));
    },
    // The client whose token hash matches(hash) says is the one: a proof of the token made without
    // sending it (local-api.cjs, the attachment handshake). Every client is tried, so the time
    // taken does not say which one matched.
    authenticateBy(matches) {
      let found;
      for (const client of state.clients) if (matches(Buffer.from(client.tokenHash, 'hex'))) found = client;
      if (!found) return undefined;
      // Recorded at most once a minute: the HTTP endpoint authenticates every request.
      if (found.lastUsedAt && Date.now() - Date.parse(found.lastUsedAt) < 60_000) return { id: found.id, name: found.name };
      found.lastUsedAt = new Date().toISOString();
      try { store.write(state); } catch {}
      return { id: found.id, name: found.name };
    },
    effective,
    name: (id) => state.clients.find((item) => item.id === id)?.name,
    // The stored hash of a client's token: the key of the server's proof in the handshake.
    tokenHashOf: (id) => { const client = state.clients.find((item) => item.id === id); return client ? Buffer.from(client.tokenHash, 'hex') : undefined; },
  };
}

// The MCP face of one client's scope: tools, resources and the checks made on every call.
function createExposure({ sharing, commands, pages, sourcesList, sessions, ownerTools }) {
  const events = new EventEmitter();
  events.setMaxListeners(0);
  const denied = (client, what) => Object.assign(Error('Scope denied: client ' + (sharing.name(client) ?? client) + ' may not ' + what + '. The owner can change its scope in Settings, Sharing.'), { rpcCode: -32003 });
  const scopeOf = (client) => {
    const scope = sharing.effective(client);
    if (!scope) throw Object.assign(Error('This client was revoked'), { rpcCode: -32001 });
    return scope;
  };
  const sourceAllowed = (scope, id) => scope.allSources || scope.sources.includes(id);
  const eventAllowed = (scope, event) => {
    const subject = event?.subject ?? {};
    if (subject.sourceId) return sourceAllowed(scope, subject.sourceId);
    if (subject.kind === 'canvas') return scope.canvas;
    if (subject.kind === 'run') return scope.sessions;
    return false;
  };
  const shareable = (name) => commands.handlers.has(name) && (IMPLIED.has(name) || ownerTools().includes(name));

  // orNone: a revoked client has no tools (for what its widgets may still call) instead of an error.
  function tools(client, { orNone = false } = {}) {
    if (orNone && !sharing.effective(client)) return [];
    const scope = scopeOf(client);
    return [...scope.tools].filter(shareable).map((name) => commands.handlers.get(name).descriptor);
  }

  // Arguments narrowed to the scope before the call, and results filtered after it.
  async function callTool(client, name, args, invoke) {
    const scope = scopeOf(client);
    if (!scope.tools.has(name) || !shareable(name)) throw denied(client, 'use the tool ' + name);
    let given = args;
    if (name === 'sources.snapshot' && !sourceAllowed(scope, args.sourceId)) throw denied(client, 'read the source ' + args.sourceId);
    if (name === 'content.read') {
      const kind = args.ref?.kind;
      const ok = ['page', 'block', 'panel'].includes(kind) ? scope.canvas : kind === 'worker.result' ? scope.sessions : scope.allSources;
      if (!ok) throw denied(client, 'read content of kind ' + kind);
    }
    if (name === 'signals.poll') {
      const requested = args.sourceIds ?? (scope.allSources ? undefined : scope.sources);
      if (requested && requested.some((id) => !sourceAllowed(scope, id))) throw denied(client, 'follow the source ' + requested.find((id) => !sourceAllowed(scope, id)));
      given = { ...args, ...(requested ? { sourceIds: requested } : {}) };
    }
    const principal = { id: 'client:' + client, kind: 'client', clientId: client, grants: scope.tools };
    let result = await invoke(name, given, principal);
    if (name === 'sources.list' && Array.isArray(result)) result = result.filter((source) => sourceAllowed(scope, source.id));
    if (name === 'changes.search' && Array.isArray(result)) result = result.filter((event) => eventAllowed(scope, event));
    return result;
  }

  // The pages of the chapter showing, by id (page.list).
  async function resources(client) {
    const scope = scopeOf(client);
    const list = [];
    if (scope.canvas) for (const page of await pages()) if (!page.new) list.push({ uri: 'adam://canvas/pages/' + encodeURIComponent(page.id), name: 'Page ' + page.number + (page.title ? ': ' + page.title : ''), mimeType: 'application/json' });
    for (const source of sourcesList()) if (sourceAllowed(scope, source.id))
      list.push({ uri: 'adam://sources/' + source.id, name: 'Source ' + source.id, mimeType: 'application/json', ...(scope.signals ? { description: 'Subscribe for updates when it changes.' } : {}) });
    if (scope.sessions) {
      list.push({ uri: 'adam://sessions', name: 'Agent sessions', mimeType: 'application/json', description: 'The session tree with each session\'s state and activity.' });
      for (const run of sessions.list().slice(0, 50)) list.push({ uri: 'adam://sessions/' + run.runId, name: 'Session: ' + run.prompt.trim().slice(0, 60), mimeType: 'application/json' });
    }
    return list;
  }

  async function read(client, uri, invoke) {
    const scope = scopeOf(client);
    const json = (value) => ({ contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(value ?? null) }] });
    const owner = { id: 'client:' + client, kind: 'client', clientId: client, grants: new Set(IMPLIED) };
    let match;
    if ((match = /^adam:\/\/canvas\/pages\/([^/]+)$/.exec(uri))) {
      if (!scope.canvas) throw denied(client, 'read the canvas');
      return json(await invoke('page.read', { pageId: decodeURIComponent(match[1]) }, owner));
    }
    if ((match = /^adam:\/\/canvas\/chapters\/(\d+)\/pages\/(\d+)$/.exec(uri))) {
      if (!scope.canvas) throw denied(client, 'read the canvas');
      const { outline } = await invoke('page.context', { all: true, chapter: Number(match[1]) }, owner);
      const found = outline.find((page) => page.page === Number(match[2]));
      if (!found) throw Object.assign(Error('Unknown resource ' + uri + ': chapter ' + match[1] + ' has no page ' + match[2]), { rpcCode: -32002 });
      return json(await invoke('page.read', { pageId: found.pageId }, owner));
    }
    if ((match = /^adam:\/\/sources\/([^/]+)$/.exec(uri))) {
      const id = decodeURIComponent(match[1]);
      if (!sourceAllowed(scope, id)) throw denied(client, 'read the source ' + id);
      return json(await invoke('sources.snapshot', { sourceId: id }, owner));
    }
    if (uri === 'adam://sessions') {
      if (!scope.sessions) throw denied(client, 'see agent sessions');
      return json(await invoke('agent.sessions', {}, owner));
    }
    if ((match = /^adam:\/\/sessions\/([^/]+)$/.exec(uri))) {
      if (!scope.sessions) throw denied(client, 'see agent sessions');
      return json(await invoke('agent.sessions', { runId: decodeURIComponent(match[1]) }, owner));
    }
    throw Object.assign(Error('Unknown resource ' + uri), { rpcCode: -32002 });
  }

  function canSubscribe(client, uri) {
    const scope = scopeOf(client);
    const source = /^adam:\/\/sources\/([^/]+)$/.exec(uri);
    if (source) return scope.signals && sourceAllowed(scope, decodeURIComponent(source[1]));
    if (uri === 'adam://sessions' || uri.startsWith('adam://sessions/')) return scope.sessions;
    if (uri.startsWith('adam://canvas/pages/') || uri.startsWith('adam://canvas/chapters/')) return scope.canvas;
    return false;
  }

  return {
    events,
    tools,
    callTool,
    resources,
    read,
    canSubscribe,
    sessionsAllowed: (client) => scopeOf(client).sessions,
    // Something a resource shows has changed: its uri, or a prefix ending in / for all under it.
    updated: (uri) => events.emit('updated', uri),
  };
}

// A polling face for signals: what changed in the sources since a cursor, waiting a little for
// something new when nothing is. For clients whose models only call tools.
function registerSignals({ add, sources, user, scope, onChange }) {
  add('signals.poll', { sourceIds: { type: 'array' }, after: { type: 'string' }, limit: { type: 'integer' }, waitSeconds: { type: 'integer' } }, [],
    async ({ sourceIds, after, limit = 50, waitSeconds = 0 }, _principal, context) => {
      if (sourceIds !== undefined && (!sourceIds.length || !sourceIds.every((id) => typeof id === 'string'))) throw Error('signals.poll: sourceIds must name at least one source');
      if (after !== undefined && !Number.isFinite(Date.parse(after))) throw Error('signals.poll: after must be the cursor a previous call returned');
      const read = () => sources.recent(user, { selector: { scope, ...(sourceIds ? { sourceIds } : {}) }, ...(after ? { since: after } : {}), limit: Math.max(1, Math.min(limit, 200)) })
        .filter((event) => !after || Date.parse(event.utcTime) > Date.parse(after))
        .filter((event) => event.subject?.sourceId);
      let events = read();
      const wait = Math.max(0, Math.min(waitSeconds, 25));
      if (!events.length && wait) {
        await new Promise((resolve) => {
          const done = () => { clearTimeout(timer); stop(); context?.signal?.removeEventListener('abort', done); resolve(); };
          const timer = setTimeout(done, wait * 1000);
          const stop = onChange((sourceId) => { if (!sourceIds || sourceIds.includes(sourceId)) setTimeout(done, 50); });
          context?.signal?.addEventListener('abort', done, { once: true });
        });
        events = read();
      }
      events.reverse();
      return { events: events.map((event) => ({ time: event.utcTime, type: event.type, sourceId: event.subject.sourceId, ...(event.subject.entryId ? { entryId: event.subject.entryId } : {}),
        ...(event.payload?.op ? { op: event.payload.op } : {}), ...(event.payload?.entry ? { entry: event.payload.entry } : {}) })),
      cursor: events.at(-1)?.utcTime ?? after ?? new Date().toISOString() };
    },
    'What changed in the registered sources since the cursor of a previous call, oldest first, with a new cursor. With waitSeconds (at most 25) it waits that long for a change when there is none yet. sourceIds narrows it to some sources.',
    { timeoutMs: 40_000 });
}

function registerSharing({ add, sharing, shareable, connection }) {
  const str = { type: 'string' };
  add('sharing.read', {}, [], () => ({ ...sharing.read(), shareable: shareable(), connection: connection() }), 'Read the sharing scope and the outside clients. For the user only.');
  add('sharing.setScope', { scope: { type: 'object' } }, ['scope'], (a) => sharing.setScope(a.scope), 'Set what the workspace shares at most. For the user only.');
  add('sharing.addClient', { name: str, scope: { type: 'object' } }, ['name'], (a) => ({ ...sharing.addClient(a), connection: connection() }), 'Add an outside client; its token is shown once. For the user only.');
  add('sharing.updateClient', { id: str, name: str, scope: { type: 'object' } }, ['id'], (a) => sharing.updateClient(a), 'Change a client\'s scope. For the user only.');
  add('sharing.rotate', { id: str }, ['id'], (a) => ({ ...sharing.rotate(a.id), connection: connection() }), 'Give a client a new token. For the user only.');
  add('sharing.revoke', { id: str }, ['id'], (a) => sharing.revoke(a.id), 'Revoke a client. For the user only.');
  add('sharing.setHttp', { enabled: { type: 'boolean' }, port: { type: 'integer' } }, [], (a) => sharing.setHttp(a), 'Turn the loopback HTTP endpoint on or off. For the user only.');
}

module.exports = { createSharing, createExposure, registerSharing, registerSignals, normalize, within, DATA, IMPLIED };
