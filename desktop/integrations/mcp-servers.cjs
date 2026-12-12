// External MCP servers Adam uses: the user connects them in Settings, Extensions. Each connected
// server's tools are registered in the host command registry as mcp.<server>.<tool>, with the
// server's own descriptions and input schemas, so the voice helper, dispatched helpers, widgets
// and the owner's clients call them through the same paths, permissions and timeouts as the
// built-in tools. Which kind of agent may use a server's tools is the server's own setting:
//
//   the user (Settings, the owner's own MCP attachment, widgets the owner's clients made): always;
//   the voice helper and dispatched helpers: a switch per server, on when the server is added
//     (the user connected it to be used) and shown, tool by tool, in Settings, System;
//   outside MCP clients: only the tools the Sharing scope lists for that client (sharing.cjs).
//
// The client speaks MCP 2025-06-18 over stdio (newline-delimited JSON-RPC to a child process)
// and over streamable HTTP (POST with a JSON or event-stream answer, the Mcp-Session-Id header,
// and an optional GET stream for the server's notifications). Tools only: resources, prompts,
// sampling, elicitation and roots are not used, and requests for them are answered "not found".
//
// Secrets: a server's environment values, extra headers and bearer token are kept together in
// one Secrets Wallet credential, "MCP <name>", allowed for program:mcp-<id> (stdio) or
// api:mcp-<id> (HTTP). The configuration file holds only their names.
const { documentOf } = require('../books/librorum-file.cjs');
const processes = require('../runtime/processes.cjs');

const PROTOCOL = '2025-06-18';
const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;
const LIMITS = { servers: 40, tools: 200, args: 64, env: 64, headers: 32, stderr: 4000 };
const RETRIES = [2000, 10000, 30000];
const KINDS = ['voice', 'worker'];

// The registry name of a server's tool, shaped like every operation name (lowercase letters,
// digits and dots, at most 80 characters).
function operationName(serverId, tool) {
  const part = String(tool).toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'tool';
  return ('mcp.' + serverId + '.' + part).slice(0, 76).replace(/\.+$/, '');
}

function slugOf(name) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24);
  return /^[a-z]/.test(slug) ? slug : 's' + slug.slice(0, 23);
}

// One JSON-RPC peer over whatever carries the messages.
function rpcPeer({ write, onNotification = () => {}, onRequest = () => ({ error: { code: -32601, message: 'Method not found' } }) }) {
  let next = 0;
  const pending = new Map();
  return {
    request(method, params, { timeoutMs = 30000, signal } = {}) {
      const id = ++next;
      return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(signal.reason ?? Error('Cancelled'));
        const done = (fn) => (value) => {
          if (!pending.delete(id)) return;
          clearTimeout(timer);
          signal?.removeEventListener('abort', abort);
          fn(value);
        };
        const fail = done(reject);
        const abort = () => {
          write({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: String(signal.reason?.message ?? 'Cancelled') } }).catch(() => {});
          fail(signal.reason ?? Error('Cancelled'));
        };
        const timer = setTimeout(() => fail(Error(method + ' got no answer within ' + Math.round(timeoutMs / 1000) + ' s')), timeoutMs);
        timer.unref?.();
        signal?.addEventListener('abort', abort, { once: true });
        pending.set(id, { resolve: done(resolve), reject: fail });
        Promise.resolve().then(() => write({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })).catch(fail);
      });
    },
    notify: (method, params) => write({ jsonrpc: '2.0', method, ...(params ? { params } : {}) }),
    receive(message) {
      if (!message || message.jsonrpc !== '2.0') return;
      if (message.method === undefined && message.id !== undefined) {
        const waiter = pending.get(message.id);
        if (!waiter) return;
        if (message.error) waiter.reject(Object.assign(Error(String(message.error.message ?? 'Error')), { code: message.error.code }));
        else waiter.resolve(message.result);
      } else if (typeof message.method === 'string' && message.id !== undefined) {
        const answer = message.method === 'ping' ? { result: {} } : onRequest(message);
        write({ jsonrpc: '2.0', id: message.id, ...answer }).catch(() => {});
      } else if (typeof message.method === 'string') onNotification(message);
    },
    failAll(error) {
      for (const waiter of [...pending.values()]) waiter.reject(error);
    },
  };
}

// A stdio server is a process tree under the process law (processes.cjs): owned by the book's MCP
// servers (owner), it ends when it is disconnected or removed and when the book closes, and the
// kernel ends it if Adam dies.
function stdioTransport({ command, args = [], env = {}, cwd, owner = null }) {
  let child;
  let stderr = '';
  return {
    kind: 'stdio',
    stderr: () => stderr,
    start({ onMessage, onClose }) {
      return new Promise((resolve, reject) => {
        child = processes.launch(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'], scope: true, owner });
        let buffer = '';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
          buffer += chunk;
          for (let end; (end = buffer.indexOf('\n')) >= 0;) {
            const line = buffer.slice(0, end).trim();
            buffer = buffer.slice(end + 1);
            if (!line) continue;
            try { onMessage(JSON.parse(line)); } catch { stderr = (stderr + '\n[not JSON-RPC] ' + line.slice(0, 200)).slice(-LIMITS.stderr); }
          }
          if (buffer.length > 8 * 1024 * 1024) child.kill();
        });
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-LIMITS.stderr); });
        child.once('spawn', resolve);
        child.once('error', (error) => {
          const failure = Error('Could not start ' + command + ': ' + error.message);
          reject(failure);
          onClose(failure);
        });
        child.once('exit', (code, signal) => {
          const last = stderr.trim().split('\n').filter(Boolean).at(-1);
          onClose(Error('The server process exited' + (signal ? ' on ' + signal : ' with code ' + code) + (last ? ': ' + last.slice(0, 300) : '')));
        });
      });
    },
    async send(message) {
      if (!child?.stdin.writable) throw Error('The server process is not running');
      child.stdin.write(JSON.stringify(message) + '\n');
    },
    close() {
      if (!child || child.exitCode !== null) return Promise.resolve();
      child.stdin.end();
      return processes.killTree(child);
    },
  };
}

// Server-sent events: blank-line separated, data lines joined.
async function readEvents(response, onMessage) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    for (let end; (end = buffer.search(/\r?\n\r?\n/)) >= 0;) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end).replace(/^\r?\n\r?\n/, '');
      const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).replace(/^ /, '')).join('\n');
      if (!data) continue;
      try { for (const message of [].concat(JSON.parse(data))) onMessage(message); } catch {}
    }
  }
}

function httpTransport({ url, headers = {} }) {
  let sessionId;
  let protocolVersion;
  let handlers;
  let closed = false;
  const controllers = new Set();
  const base = () => ({ 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers,
    ...(sessionId ? { 'mcp-session-id': sessionId } : {}), ...(protocolVersion ? { 'mcp-protocol-version': protocolVersion } : {}) });
  const tracked = (controller, work) => { controllers.add(controller); return work.finally(() => controllers.delete(controller)); };
  return {
    kind: 'http',
    stderr: () => '',
    set protocolVersion(value) { protocolVersion = value; },
    async start(given) { handlers = given; },
    async send(message) {
      if (closed) throw Error('The connection is closed');
      const controller = new AbortController();
      let response;
      try {
        response = await tracked(controller, fetch(url, { method: 'POST', headers: base(), body: JSON.stringify(message), signal: controller.signal }));
      } catch (error) {
        throw Error('Could not reach ' + new URL(url).origin + ': ' + (error.cause?.message ?? error.message));
      }
      const session = response.headers.get('mcp-session-id');
      if (session) sessionId = session;
      if (response.status === 404 && sessionId && message.method !== 'initialize') {
        const error = Error('The server ended the session');
        handlers.onClose(error);
        throw error;
      }
      if (!response.ok) {
        const text = (await response.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
        throw Error('The server answered HTTP ' + response.status + (response.status === 401 || response.status === 403 ? ' (check the token in Settings, Extensions)' : '') + (text ? ': ' + text : ''));
      }
      if (message.id === undefined || response.status === 202) { response.body?.cancel().catch(() => {}); return; }
      const type = response.headers.get('content-type') ?? '';
      if (type.includes('text/event-stream')) {
        tracked(controller, readEvents(response, handlers.onMessage)).catch(() => {});
        return;
      }
      const body = await response.json().catch(() => { throw Error('The server sent an answer that is not JSON'); });
      for (const item of [].concat(body)) handlers.onMessage(item);
    },
    // Notifications the server sends on its own (a changed tool list) come over a GET stream,
    // if the server offers one.
    listen() {
      const controller = new AbortController();
      tracked(controller, fetch(url, { method: 'GET', headers: { ...base(), accept: 'text/event-stream' }, signal: controller.signal })
        .then((response) => response.ok && (response.headers.get('content-type') ?? '').includes('text/event-stream')
          ? readEvents(response, handlers.onMessage) : response.body?.cancel())).catch(() => {});
    },
    close() {
      if (closed) return;
      closed = true;
      for (const controller of controllers) controller.abort();
      if (sessionId) fetch(url, { method: 'DELETE', headers: base() }).catch(() => {});
    },
  };
}

// One live connection: initialize, then the tool list, then calls.
async function openConnection(transport, { onToolsChanged, onClose, timeoutMs = 30000 }) {
  let ended = false;
  const peer = rpcPeer({
    write: (message) => transport.send(message),
    onNotification: (message) => { if (message.method === 'notifications/tools/list_changed') onToolsChanged(); },
  });
  const close = (error) => {
    if (ended) return;
    ended = true;
    peer.failAll(error);
    onClose(error);
  };
  await transport.start({ onMessage: (message) => peer.receive(message), onClose: close });
  let info;
  try {
    info = await peer.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'Adam', version: require('../package.json').version } }, { timeoutMs });
    if (!info || typeof info.protocolVersion !== 'string') throw Error('The server did not answer initialize');
    transport.protocolVersion = info.protocolVersion;
    await peer.notify('notifications/initialized');
  } catch (error) {
    const reason = transport.stderr().trim().split('\n').filter(Boolean).at(-1);
    ended = true;
    transport.close();
    throw Error(error.message + (reason && !error.message.includes(reason) ? ' (' + reason.slice(0, 300) + ')' : ''));
  }
  const connection = {
    info,
    async tools() {
      if (!info.capabilities?.tools) return [];
      const all = [];
      let cursor;
      do {
        const page = await peer.request('tools/list', cursor ? { cursor } : {}, { timeoutMs });
        all.push(...(Array.isArray(page?.tools) ? page.tools : []));
        cursor = page?.nextCursor;
      } while (cursor && all.length < LIMITS.tools);
      return all.filter((tool) => tool && typeof tool.name === 'string' && tool.name).slice(0, LIMITS.tools);
    },
    call: (name, args, { signal, timeoutMs: limit }) => peer.request('tools/call', { name, arguments: args }, { signal, timeoutMs: limit }),
    close() { ended = true; peer.failAll(Error('Disconnected')); transport.close(); },
  };
  transport.listen?.();
  return connection;
}

// What a tool's result becomes for the caller: its structured content when it has some,
// otherwise its text, with anything that is not text named in place.
function resultOf(result) {
  const parts = Array.isArray(result?.content) ? result.content : [];
  const text = parts.map((part) => part?.type === 'text' ? part.text
    : part?.type === 'resource' ? part.resource?.text ?? '[resource ' + part.resource?.uri + ']'
      : part?.type === 'resource_link' ? '[resource ' + part.uri + ']'
        : '[' + (part?.type ?? 'content') + (part?.mimeType ? ' ' + part.mimeType : '') + ' not shown]').join('\n');
  return { text, value: result?.structuredContent ?? text };
}

function createMcpServers({ file, doc, wallet, commands, notify = () => {}, onChange = () => {}, timeoutMs = 120000,
  transports = { stdio: stdioTransport, http: httpTransport }, retries = RETRIES }) {
  const store = documentOf({ doc, file });
  // Every server process of this book: they end with it (close).
  const owner = new processes.Owner('MCP servers');
  let servers = [];
  try {
    const stored = store.read();
    if (Array.isArray(stored.servers)) servers = stored.servers;
  } catch {}
  const live = new Map();   // id -> { status, error, tools, connection, info, attempt, timer }
  const persist = () => {
    store.write({ version: 1, servers });
  };
  const find = (id) => {
    const server = servers.find((item) => item.id === id);
    if (!server) throw Error('Unknown MCP server ' + id + '. Servers: ' + (servers.map((item) => item.id).join(', ') || 'none'));
    return server;
  };
  const stateOf = (id) => {
    if (!live.has(id)) live.set(id, { status: 'disconnected', tools: [] });
    return live.get(id);
  };
  const changed = (server) => {
    notify({ type: 'mcp.changed', payload: { id: server.id, status: stateOf(server.id).status } });
    onChange();
  };
  const credentialName = (server) => 'MCP ' + server.name;
  const use = (server) => (server.transport === 'http' ? 'api:' : 'program:') + 'mcp-' + server.id;
  // fromWallet: the secrets a server is given by the names of the wallet's entries (Settings,
  // Wallet, is where they are typed): its bearer token, and environment values and headers
  // by name. Each is read when the server connects. A server added before kept its own entry.
  function secrets(server) {
    let own = {};
    if (server.secretNames) {
      try { own = JSON.parse(wallet.use(credentialName(server), use(server)).secret); }
      catch (error) { throw Error('The secrets for ' + server.name + ' could not be read from the Secrets Wallet: ' + error.message); }
    }
    const refs = server.fromWallet;
    if (!refs) return own;
    const read = (name) => {
      try { return wallet.use(name, use(server)).secret; }
      catch (error) { throw Error(server.name + ' needs “' + name + '” from the Secrets Wallet: ' + error.message); }
    };
    return {
      env: { ...(own.env ?? {}), ...Object.fromEntries(Object.entries(refs.env ?? {}).map(([key, name]) => [key, read(name)])) },
      headers: { ...(own.headers ?? {}), ...Object.fromEntries(Object.entries(refs.headers ?? {}).map(([key, name]) => [key, read(name)])) },
      ...(refs.token ? { token: read(refs.token) } : own.token ? { token: own.token } : {}),
    };
  }
  // The wallet entries a server names may be used by it (and no longer once it is removed).
  function grantFromWallet(server, granted) {
    const names = new Set([...(server.fromWallet?.token ? [server.fromWallet.token] : []), ...Object.values(server.fromWallet?.env ?? {}), ...Object.values(server.fromWallet?.headers ?? {})]);
    for (const name of names) {
      const item = wallet.list().find((entry) => entry.name === name);
      if (!item) { if (granted) throw Error('No entry named ' + name + ' in the Secrets Wallet. Add it under Settings, Wallet.'); continue; }
      const allow = granted ? [...new Set([...item.allow, use(server)])] : item.allow.filter((entry) => entry !== use(server));
      if (allow.length !== item.allow.length || allow.some((entry, index) => entry !== item.allow[index])) wallet.save({ id: item.id, name: item.name, kind: item.kind, username: item.username ?? '', allow });
    }
  }
  function storeSecrets(server, { env = {}, headers = {}, token }) {
    const value = { env, headers, ...(token ? { token } : {}) };
    const existing = wallet.list().find((item) => item.name === credentialName(server));
    const empty = !Object.keys(env).length && !Object.keys(headers).length && !token;
    if (empty) {
      if (existing) wallet.remove(existing.id);
      delete server.secretNames;
      return;
    }
    wallet.save({ id: existing?.id, name: credentialName(server), kind: 'secret', note: 'Values the extension is started with', secret: JSON.stringify(value), allow: [use(server)] });
    server.secretNames = { env: Object.keys(env), headers: Object.keys(headers), token: Boolean(token) };
  }

  function view(server) {
    const state = stateOf(server.id);
    return {
      id: server.id, name: server.name, transport: server.transport, enabled: server.enabled !== false,
      ...(server.transport === 'stdio' ? { command: server.command, args: server.args ?? [], ...(server.cwd ? { cwd: server.cwd } : {}) } : { url: server.url }),
      secrets: server.secretNames ?? { env: [], headers: [], token: false },
      ...(server.fromWallet ? { fromWallet: structuredClone(server.fromWallet) } : {}),
      allow: { voice: server.allow?.voice !== false, worker: server.allow?.worker !== false },
      status: state.status, ...(state.error ? { error: state.error } : {}),
      ...(state.info ? { serverInfo: state.info.serverInfo ?? null } : {}),
      ...(state.connectedAt ? { connectedAt: state.connectedAt } : {}),
      tools: state.tools.map((tool) => ({ operation: tool.operation, name: tool.name, description: tool.description })),
    };
  }

  function unregister(id) {
    const state = stateOf(id);
    for (const tool of state.tools) commands.remove(tool.operation);
    state.tools = [];
  }

  function register(server, tools) {
    const state = stateOf(server.id);
    unregister(server.id);
    const used = new Set();
    state.tools = tools.map((tool) => {
      let operation = operationName(server.id, tool.name);
      for (let n = 2; used.has(operation) || commands.handlers.has(operation); n += 1) operation = operationName(server.id, tool.name).slice(0, 72) + '.' + n;
      used.add(operation);
      const description = '[' + server.name + ' MCP] ' + String(tool.description ?? tool.title ?? tool.name).slice(0, 4000);
      const inputSchema = tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object' };
      commands.addExternal(operation, { description, inputSchema, ...(tool.annotations ? { annotations: tool.annotations } : {}) },
        (args, principal, context) => call(server.id, tool.name, operation, args, principal, context), { timeoutMs });
      return { operation, name: tool.name, description: tool.description ?? '', inputSchema, ...(tool.annotations ? { annotations: tool.annotations } : {}) };
    });
  }

  function permitted(server, kind) {
    return !KINDS.includes(kind) || server.allow?.[kind] !== false;
  }

  async function call(id, name, operation, args, principal, context) {
    const server = find(id);
    const kind = principal?.kind;
    if (!permitted(server, kind)) throw Error('No permission for ' + operation + ': the MCP server ' + server.name + ' is not allowed for ' + (kind === 'voice' ? 'the voice assistant' : 'dispatched helpers') + '. The user can allow it in Settings, Extensions.');
    const state = stateOf(id);
    if (state.status !== 'connected' || !state.connection) throw Error('The MCP server ' + server.name + ' is ' + state.status + (state.error ? ': ' + state.error : '') + '. Reconnect it in Settings, Extensions.');
    const result = await state.connection.call(name, args, { signal: context?.signal, timeoutMs: timeoutMs + 5000 });
    const { text, value } = resultOf(result);
    if (result?.isError) throw Error(operation + ' failed on ' + server.name + ': ' + (wallet.redact?.(text) ?? text).slice(0, 2000));
    return value;
  }

  async function refreshTools(server) {
    const state = stateOf(server.id);
    if (!state.connection) return;
    try {
      register(server, await state.connection.tools());
      changed(server);
    } catch (error) {
      state.error = 'Could not list its tools: ' + error.message;
      changed(server);
    }
  }

  // retry: a failure is tried again a few times (a dropped connection, a server that was not up
  // yet when Adam started), then left for the user to reconnect.
  async function connect(id, { retry = false } = {}) {
    const server = find(id);
    const state = stateOf(id);
    clearTimeout(state.timer);
    state.connection?.close();
    state.connection = null;
    unregister(id);
    Object.assign(state, { status: 'connecting', error: undefined });
    changed(server);
    const generation = (state.generation ?? 0) + 1;
    state.generation = generation;
    try {
      const stored = secrets(server);
      const transport = server.transport === 'stdio'
        ? transports.stdio({ command: server.command, args: server.args ?? [], env: stored.env ?? {}, cwd: server.cwd, owner })
        : transports.http({ url: server.url, headers: { ...(stored.headers ?? {}), ...(stored.token ? { authorization: 'Bearer ' + stored.token } : {}) } });
      const connection = await openConnection(transport, {
        onToolsChanged: () => { if (state.generation === generation) refreshTools(server); },
        onClose: (error) => { if (state.generation === generation) lost(server, error); },
      });
      // Connected means its tools are registered: the list is read before the status says so.
      const tools = await connection.tools();
      if (state.generation !== generation) { connection.close(); return view(server); }
      Object.assign(state, { connection, info: connection.info, status: 'connected', connectedAt: new Date().toISOString() });
      register(server, tools);
      state.attempt = 0;
    } catch (error) {
      if (state.generation !== generation) return view(server);
      state.connection?.close();
      Object.assign(state, { connection: null, status: 'error', error: wallet.redact?.(error.message) ?? error.message });
      unregister(id);
      if (retry) retryLater(server);
    }
    changed(server);
    return view(server);
  }

  function retryLater(server) {
    const state = stateOf(server.id);
    const delay = server.enabled === false ? undefined : retries[state.attempt ?? 0];
    if (delay === undefined) return;
    state.error += ' Retrying in ' + Math.max(1, Math.round(delay / 1000)) + ' s.';
    state.attempt = (state.attempt ?? 0) + 1;
    const generation = state.generation;
    state.timer = setTimeout(() => { if (state.generation === generation) connect(server.id, { retry: true }); }, delay);
    state.timer.unref?.();
  }

  function lost(server, error) {
    const state = stateOf(server.id);
    if (state.status !== 'connected') return;
    state.connection = null;
    unregister(server.id);
    Object.assign(state, { status: 'error', error: wallet.redact?.(error.message) ?? error.message });
    retryLater(server);
    changed(server);
  }

  function disconnect(id, { keep = false } = {}) {
    const server = find(id);
    const state = stateOf(id);
    clearTimeout(state.timer);
    state.generation = (state.generation ?? 0) + 1;
    state.connection?.close();
    Object.assign(state, { connection: null, status: 'disconnected', error: undefined, info: undefined, connectedAt: undefined });
    unregister(id);
    if (!keep) { server.enabled = false; persist(); }
    changed(server);
    return view(server);
  }

  function checkList(value, key, limit, item) {
    if (value === undefined) return;
    if (!Array.isArray(value) || value.length > limit || !value.every(item)) throw Error('Invalid ' + key);
  }
  function checkMap(value, key, limit, keyPattern) {
    if (value === undefined) return;
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > limit ||
      !Object.entries(value).every(([k, v]) => keyPattern.test(k) && typeof v === 'string' && v.length <= 8192)) throw Error('Invalid ' + key);
  }
  function checkAllow(allow) {
    if (allow === undefined) return;
    if (!allow || typeof allow !== 'object' || !Object.entries(allow).every(([k, v]) => KINDS.includes(k) && typeof v === 'boolean'))
      throw Error('allow takes voice and worker, each true or false');
  }

  async function add({ name, transport, command, args = [], env = {}, cwd, url, headers = {}, token, allow = {}, fromWallet = null }) {
    if (typeof name !== 'string' || !NAME.test(name.trim())) throw Error('Give the server a name of letters, digits, spaces, dots, dashes or underscores (at most 60)');
    if (!['stdio', 'http'].includes(transport)) throw Error('transport must be stdio or http');
    if (servers.length >= LIMITS.servers) throw Error('At most ' + LIMITS.servers + ' MCP servers can be added');
    if (servers.some((item) => item.name.toLowerCase() === name.trim().toLowerCase())) throw Error('An MCP server named ' + name.trim() + ' already exists');
    if (transport === 'stdio' && (typeof command !== 'string' || !command.trim() || command.length > 1000)) throw Error('Enter the command that starts the server');
    checkList(args, 'args', LIMITS.args, (arg) => typeof arg === 'string' && arg.length <= 4000);
    checkMap(env, 'env', LIMITS.env, /^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
    checkMap(headers, 'headers', LIMITS.headers, /^[A-Za-z0-9-]{1,100}$/);
    checkAllow(allow);
    if (cwd !== undefined && (typeof cwd !== 'string' || cwd.length > 2000)) throw Error('Invalid cwd');
    if (token !== undefined && (typeof token !== 'string' || token.length > 4096)) throw Error('Invalid token');
    const walletName = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
    if (fromWallet !== null && (typeof fromWallet !== 'object' || Array.isArray(fromWallet) || Object.keys(fromWallet).some((key) => !['token', 'env', 'headers'].includes(key))
      || (fromWallet.token !== undefined && !walletName(fromWallet.token))
      || [fromWallet.env ?? {}, fromWallet.headers ?? {}].some((map) => typeof map !== 'object' || Array.isArray(map) || !Object.values(map).every(walletName))))
      throw Error('fromWallet names entries of the Secrets Wallet: { token, env: { NAME: entry }, headers: { Name: entry } }');
    if (fromWallet) { checkMap(fromWallet.env ?? {}, 'env', LIMITS.env, /^[A-Za-z_][A-Za-z0-9_]{0,127}$/); checkMap(fromWallet.headers ?? {}, 'headers', LIMITS.headers, /^[A-Za-z0-9-]{1,100}$/); }
    if (transport === 'http') {
      let parsed;
      try { parsed = new URL(url); } catch { throw Error('Enter the server\'s URL'); }
      if (!['http:', 'https:'].includes(parsed.protocol)) throw Error('The URL must start with http:// or https://');
      if (parsed.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) throw Error('Use https:// for a server that is not on this computer');
      if (parsed.username || parsed.password) throw Error('Put credentials in the token or headers, not in the URL');
    }
    let id = slugOf(name.trim());
    for (let n = 2; servers.some((item) => item.id === id); n += 1) id = slugOf(name.trim()).slice(0, 21) + n;
    const server = { id, name: name.trim(), transport, enabled: true, allow: { voice: allow.voice !== false, worker: allow.worker !== false },
      ...(transport === 'stdio' ? { command: command.trim(), args, ...(cwd ? { cwd } : {}) } : { url: new URL(url).href }), createdAt: new Date().toISOString() };
    storeSecrets(server, { env: transport === 'stdio' ? env : {}, headers: transport === 'http' ? headers : {}, token: transport === 'http' ? token : undefined });
    if (fromWallet) {
      const refs = transport === 'stdio' ? { env: { ...(fromWallet.env ?? {}) } } : { headers: { ...(fromWallet.headers ?? {}) }, ...(fromWallet.token ? { token: fromWallet.token.trim() } : {}) };
      if (Object.keys(refs.env ?? {}).length || Object.keys(refs.headers ?? {}).length || refs.token) server.fromWallet = refs;
      grantFromWallet(server, true);
    }
    servers.push(server);
    persist();
    return connect(id);
  }

  function update({ id, allow }) {
    const server = find(id);
    checkAllow(allow);
    if (allow) server.allow = { ...server.allow, ...allow };
    persist();
    changed(server);
    return view(server);
  }

  function remove(id) {
    const server = find(id);
    disconnect(id, { keep: true });
    servers = servers.filter((item) => item !== server);
    live.delete(id);
    storeSecrets(server, {});
    try { grantFromWallet(server, false); } catch {}
    persist();
    onChange();
    notify({ type: 'mcp.changed', payload: { id, removed: true } });
    return { removed: server.name };
  }

  return {
    list: () => servers.map(view),
    add,
    update,
    remove,
    connect: (id) => { const server = find(id); if (server.enabled === false) { server.enabled = true; persist(); } stateOf(id).attempt = 0; return connect(id); },
    disconnect: (id) => disconnect(id),
    // At startup: every server that was live when Adam last ran is connected again.
    restore: () => Promise.all(servers.filter((server) => server.enabled !== false).map((server) => connect(server.id, { retry: true }))),
    // The registry names of the tools now registered, all of them or those an agent kind may use.
    operations: () => [...live.values()].flatMap((state) => state.tools.map((tool) => tool.operation)),
    permittedFor: (kind) => servers.filter((server) => permitted(server, kind)).flatMap((server) => stateOf(server.id).tools.map((tool) => tool.operation)),
    isExternal: (operation) => [...live.values()].some((state) => state.tools.some((tool) => tool.operation === operation)),
    describe: (operation) => {
      for (const server of servers) {
        const tool = stateOf(server.id).tools.find((item) => item.operation === operation);
        if (tool) return { server: server.id, serverName: server.name, ...tool };
      }
      return undefined;
    },
    close() {
      for (const server of servers) {
        const state = stateOf(server.id);
        clearTimeout(state.timer);
        state.generation = (state.generation ?? 0) + 1;
        state.connection?.close();
      }
      // Resolves once every server process of the book is gone.
      return owner.end('the book closed');
    },
  };
}

function registerMcpServers({ add, mcp, call }) {
  const str = { type: 'string' };
  const id = { id: str };
  add('mcp.servers', {}, [], () => mcp.list(), 'List the external MCP servers Adam is connected to: state, error and tools. For the user only.');
  add('mcp.add', { name: str, transport: { type: 'string', enum: ['stdio', 'http'] }, command: str, args: { type: 'array' }, env: { type: 'object' }, cwd: str,
    url: str, headers: { type: 'object' }, token: str, allow: { type: 'object' }, fromWallet: { type: 'object' } }, ['name', 'transport'], (a) => mcp.add(a),
  'Add an external MCP server and connect it. For the user only.', { timeoutMs: 60_000 });
  add('mcp.update', { id: str, allow: { type: 'object' } }, ['id'], (a) => mcp.update(a), 'Change which agents may use an MCP server. For the user only.');
  add('mcp.connect', id, ['id'], (a) => mcp.connect(a.id), 'Connect or reconnect an MCP server. For the user only.', { timeoutMs: 60_000 });
  add('mcp.disconnect', id, ['id'], (a) => mcp.disconnect(a.id), 'Disconnect an MCP server; it stays off until reconnected. For the user only.');
  add('mcp.remove', id, ['id'], (a) => mcp.remove(a.id), 'Remove an MCP server and its stored secrets. For the user only.');
  // For agents whose tool list is fixed when they start (the voice helper): the external tools
  // they may use now, and a way to call one by name.
  add('mcp.tools', { server: str }, [], (a, principal) => {
    const granted = (operation) => !principal?.grants || principal.grants.has(operation);
    const kind = principal?.kind;
    const names = new Set(['voice', 'worker'].includes(kind) ? mcp.permittedFor(kind) : mcp.operations());
    const tools = mcp.operations().filter((operation) => names.has(operation) && granted(operation)).map(mcp.describe)
      .filter((tool) => !a.server || tool.server === a.server)
      .map((tool) => ({ tool: tool.operation, server: tool.serverName, description: tool.description, inputSchema: tool.inputSchema }));
    return { tools, ...(tools.length ? {} : { note: 'No external MCP tools are available to you. The user connects MCP servers in Settings, Extensions.' }) };
  }, 'List the tools of the external MCP servers the user connected (GitHub, a database, a search service, …) that you may use, with their descriptions and input schemas. Call one with mcp.call.');
  add('mcp.call', { tool: str, arguments: { type: 'object' } }, ['tool'], (a, principal) => {
    if (!mcp.isExternal(a.tool)) throw Error('Unknown MCP tool ' + a.tool + '. mcp.tools lists the tools you may call.');
    return call(a.tool, a.arguments ?? {}, principal);
  }, 'Call a tool of a connected external MCP server by the name mcp.tools gives (mcp.<server>.<tool>), with its arguments.');
}

module.exports = { createMcpServers, registerMcpServers, operationName };
