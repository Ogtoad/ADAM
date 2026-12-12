// Settings, Extensions: the external MCP servers Adam uses, and Settings, Sharing: what Adam
// itself shares with outside MCP clients and which clients may connect. Both apply at once.
import { askFirst, button, call, commandList, copyText, element, notice } from '../ui/ui.mjs';

function labelled(text, control, hint) {
  const label = element('label', 'setting h-field', text);
  label.append(control);
  if (hint) label.append(element('span', 'quiet setting-hint', hint));
  return label;
}
function input(value = '', placeholder = '', type = 'text') {
  const node = element('input', 'h-input');
  node.type = type;
  node.autocomplete = type === 'password' ? 'new-password' : 'off';
  node.value = value;
  node.placeholder = placeholder;
  return node;
}
function area(placeholder = '') {
  const node = element('textarea', 'h-textarea');
  node.placeholder = placeholder;
  return node;
}
function check(text, checked, onchange, hint) {
  const label = element('label', 'setting-check');
  const box = element('input');
  box.type = 'checkbox';
  box.checked = checked === true;
  if (onchange) box.onchange = () => onchange(box.checked);
  const words = element('span', '', text);
  if (hint) words.append(element('span', 'quiet setting-hint', hint));
  label.append(box, words);
  return { label, input: box };
}
const lines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);
// KEY=value or Name: value lines into an object.
function pairs(text, separator, what) {
  const result = {};
  for (const line of lines(text)) {
    const at = line.indexOf(separator);
    if (at < 1) throw Error('Write each ' + what + ' as name' + separator + 'value: ' + line.slice(0, 40));
    result[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return result;
}

const STATES = { connected: 'Connected', connecting: 'Connecting…', error: 'Needs attention', disconnected: 'Disconnected' };

export async function mcpPane() {
  const node = element('div', 'settings-pane');
  const list = element('section', 'settings-group');
  const status = element('p', 'error quiet h-notice h-bad');
  const guard = (fn) => async () => { status.textContent = ''; try { await fn(); await load(); } catch (err) { status.textContent = err.message; } };
  let shown = '';
  async function load() {
    const servers = await call('mcp.servers');
    const signature = JSON.stringify(servers);
    if (signature === shown) return;
    shown = signature;
    list.replaceChildren(element('h3', '', 'MCP servers'),
      element('p', 'quiet settings-note', 'Programs that give Adam more tools, over the Model Context Protocol. You, your clients and widgets can use a connected server’s tools; the sessions of a call can when its switch is on. Connected servers reconnect when Adam starts.'));
    for (const server of servers) {
      const card = element('article', 'entry');
      const head = element('header');
      const state = element('span', 'entry-state', STATES[server.status] ?? server.status);
      if (server.status !== 'disconnected' && server.status !== 'connecting') state.dataset.ready = String(server.status === 'connected');
      head.append(element('h4', '', server.name), state);
      const where = server.transport === 'stdio' ? [server.command, ...server.args].join(' ') : server.url;
      const secrets = [...server.secrets.env.map((name) => 'env ' + name), ...server.secrets.headers.map((name) => 'header ' + name), server.secrets.token ? 'bearer token' : ''].filter(Boolean);
      const info = server.serverInfo ? server.serverInfo.name + (server.serverInfo.version ? ' ' + server.serverInfo.version : '') : '';
      card.append(head, element('p', 'quiet', [server.transport === 'stdio' ? 'stdio' : 'HTTP', where, info].filter(Boolean).join(' · ')));
      if (secrets.length) card.append(element('p', 'quiet', 'In the Secrets Wallet as “MCP ' + server.name + '”: ' + secrets.join(', ')));
      const refs = server.fromWallet ? [...Object.entries(server.fromWallet.env ?? {}).map(([key, entry]) => 'env ' + key + ' ← ' + entry),
        ...Object.entries(server.fromWallet.headers ?? {}).map(([key, entry]) => 'header ' + key + ' ← ' + entry), ...(server.fromWallet.token ? ['bearer token ← ' + server.fromWallet.token] : [])] : [];
      if (refs.length) card.append(element('p', 'quiet', 'From the Secrets Wallet: ' + refs.join(', ')));
      if (server.error) { const error = element('p', 'result', server.error); error.dataset.ok = 'false'; card.append(error); }
      // The voice only talks and hands over: whether the work may use a server is one choice, for the sessions that do it.
      const who = element('div', 'settings-pair');
      who.append(check('Sessions may use its tools', server.allow.worker, (on) => guard(() => call('mcp.update', { id: server.id, allow: { voice: on, worker: on } }))()).label);
      const tools = element('details', 'disclosure h-disclosure');
      const rows = element('ul', 'rows');
      for (const tool of server.tools) {
        const line = element('li', 'row row-pair');
        line.dataset.allowed = 'true';
        line.append(element('span', 'row-name', tool.operation), element('span', 'quiet row-detail', tool.description.slice(0, 240)));
        rows.append(line);
      }
      tools.append(element('summary', 'quiet', server.tools.length + ' tools'), rows);
      card.append(who, ...(server.tools.length ? [tools] : []), commandList('settings-actions',
        server.status === 'connected' || server.status === 'connecting'
          ? button('Disconnect', guard(() => call('mcp.disconnect', { id: server.id })))
          : button(server.status === 'error' ? 'Try again' : 'Reconnect', guard(() => call('mcp.connect', { id: server.id }))),
        askFirst('Remove', 'Remove ' + server.name + '? Its tools go', guard(() => call('mcp.remove', { id: server.id })))));
      list.append(card);
    }
    if (!servers.length) list.append(element('p', 'quiet h-empty', 'None yet.'));
  }

  // Adding a server: a program Adam starts (stdio) or an address it calls (streamable HTTP).
  const adder = element('details', 'disclosure h-disclosure settings-group');
  const name = input('', 'GitHub');
  const transport = element('select', 'h-select');
  for (const [value, label] of [['stdio', 'A program Adam starts (stdio)'], ['http', 'A web address (streamable HTTP)']]) {
    const option = element('option', '', label);
    option.value = value;
    transport.append(option);
  }
  const command = input('', 'npx');
  const args = area('-y\n@modelcontextprotocol/server-everything');
  // Secrets are the Secrets Wallet's: typed there (Settings, Wallet), and named here.
  const env = area('LOG_LEVEL=info');
  const envFromWallet = area('GITHUB_TOKEN=GitHub token');
  const url = input('', 'https://example.com/mcp');
  const token = element('select', 'h-select');
  const headers = area('X-Client: adam');
  const headersFromWallet = area('X-Api-Key: Example API key');
  const offerWallet = async () => {
    const names = (await call('wallet.list').catch(() => ({ credentials: [] }))).credentials.map((item) => item.name);
    token.replaceChildren(new Option('None', ''), ...names.map((name) => new Option(name, name)));
    return names;
  };
  const worker = check('Sessions may use its tools', true);
  const pair = element('div', 'settings-pair');
  pair.append(labelled('Name', name), labelled('Kind', transport));
  const stdio = element('div');
  const fromWalletHint = 'Values that are secrets: one per line, with the name of its entry in the Secrets Wallet. Add the entry under Wallet first; the server is then allowed to use it.';
  stdio.append(labelled('Command', command), labelled('Arguments', args, 'One per line.'), labelled('Environment', env, 'One KEY=value per line, for values that are not secret.'),
    labelled('Environment from the Wallet', envFromWallet, fromWalletHint + ' KEY=entry name.'));
  const web = element('div');
  web.append(labelled('URL', url, 'https:// for a server elsewhere; http:// only on this computer.'), labelled('Bearer token', token, 'An entry of the Secrets Wallet, or none.'),
    labelled('Headers', headers, 'One Name: value per line, for values that are not secret.'), labelled('Headers from the Wallet', headersFromWallet, fromWalletHint + ' Name: entry name.'));
  adder.addEventListener('toggle', () => { if (adder.open) offerWallet(); });
  const sync = () => { stdio.hidden = transport.value !== 'stdio'; web.hidden = transport.value !== 'http'; };
  transport.onchange = sync;
  sync();
  const who = element('div', 'settings-pair');
  who.append(worker.label);
  adder.append(element('summary', 'quiet', 'Add a server'), pair, stdio, web, who, commandList('settings-actions', button('Connect', guard(async () => {
    const request = { name: name.value, transport: transport.value, allow: { voice: worker.input.checked, worker: worker.input.checked } };
    if (transport.value === 'stdio') Object.assign(request, { command: command.value, args: lines(args.value), env: pairs(env.value, '=', 'variable'),
      fromWallet: { env: pairs(envFromWallet.value, '=', 'variable') } });
    else Object.assign(request, { url: url.value.trim(), headers: pairs(headers.value, ':', 'header'),
      fromWallet: { headers: pairs(headersFromWallet.value, ':', 'header'), ...(token.value ? { token: token.value } : {}) } });
    const added = await call('mcp.add', request);
    for (const field of [name, command, args, env, envFromWallet, url, headers, headersFromWallet]) field.value = '';
    token.value = '';
    adder.open = false;
    notice(added.status === 'connected' ? added.name + ' connected with ' + added.tools.length + ' tools' : added.name + ': ' + (added.error ?? added.status));
  }))));
  await load();
  node.append(list, adder, status);
  // A server connecting or dropping changes its card while the pane is open.
  const timer = setInterval(() => load().catch(() => {}), 1500);
  return { node, live: true, close: () => clearInterval(timer) };
}

// ----- sharing

const DATA_LABELS = {
  canvas: ['Canvas pages', 'Read the pages and their blocks.'],
  signals: ['Changes', 'Be told what changes in the shared sources, as it happens.'],
  sessions: ['Agent sessions', 'See running and finished sessions live: state, tool calls, output, results. Read-only.'],
};

// A scope: data kinds, sources and tools, each a checkbox. limit: the workspace's own scope,
// which a client's cannot exceed (shown, not enforced here: the host enforces it).
function scopeEditor(scope, shareable, limit) {
  const node = element('div');
  const flags = {};
  for (const kind of ['canvas', 'signals', 'sessions']) {
    const [label, hint] = DATA_LABELS[kind];
    const box = check(label + (limit && !limit[kind] ? ' (not shared by the workspace)' : ''), scope[kind], null, hint);
    flags[kind] = box.input;
    node.append(box.label);
  }
  const sourceBoxes = new Map();
  const sources = element('details', 'disclosure h-disclosure');
  const all = check('All sources, including ones added later', scope.sources.includes('*'));
  sources.append(element('summary', 'quiet', 'Sources · ' + (scope.sources.includes('*') ? 'all' : scope.sources.length)), all.label);
  for (const id of shareable.sources) {
    const box = check(id, scope.sources.includes(id));
    sourceBoxes.set(id, box.input);
    sources.append(box.label);
  }
  const toolBoxes = new Map();
  const tools = element('details', 'disclosure h-disclosure');
  tools.append(element('summary', 'quiet', 'Tools · ' + scope.tools.length + ' beyond the read tools of the data above'));
  for (const name of shareable.tools) {
    const allowed = !limit || limit.tools.includes(name);
    const box = check(name + (allowed ? '' : ' (not shared by the workspace)'), scope.tools.includes(name));
    toolBoxes.set(name, box.input);
    tools.append(box.label);
  }
  node.append(sources, tools);
  return {
    node,
    value: () => ({
      canvas: flags.canvas.checked, signals: flags.signals.checked, sessions: flags.sessions.checked,
      sources: all.input.checked ? ['*'] : [...sourceBoxes].filter(([, box]) => box.checked).map(([id]) => id),
      tools: [...toolBoxes].filter(([, box]) => box.checked).map(([name]) => name),
    }),
  };
}

function failure(text) {
  const node = element('p', 'result', text);
  node.dataset.ok = 'false';
  return node;
}

function summary(effective) {
  const parts = [effective.canvas && 'canvas', effective.sources.length && (effective.sources.includes('*') ? 'all sources' : effective.sources.length + ' sources'),
    effective.signals && 'signals', effective.sessions && 'sessions', effective.tools.length + ' tools'].filter(Boolean);
  return parts.join(', ');
}

// How to connect, for the client just made: its token appears here once.
function reveal(token, connection, name) {
  const box = element('section', 'settings-group');
  const stdio = { mcpServers: { adam: { command: connection.stdio.command, args: connection.stdio.args, env: { ...connection.stdio.env, ADAM_TOKEN: token } } } };
  const text = JSON.stringify(stdio, null, 2);
  const pre = element('pre', 'output', text);
  box.append(element('h3', '', 'Token for ' + name),
    element('p', 'quiet settings-note', 'Shown once. Adam keeps only a hash of it; if it is lost, make a new one. A client that starts programs (Claude Desktop, Claude Code, Codex) uses the stdio bridge below.'),
    pre, commandList('settings-actions', button('Copy configuration', () => copyText(text).then(() => notice('Copied')).catch(notice)), button('Copy token', () => copyText(token).then(() => notice('Copied')).catch(notice))));
  if (connection.http) box.append(element('p', 'quiet settings-note', 'Over HTTP on this computer: ' + connection.http.url + ' with the header Authorization: Bearer <token>.'));
  else box.append(element('p', 'quiet settings-note', 'Turn on the loopback endpoint below for clients that speak streamable HTTP.'));
  return box;
}

export async function sharingPane() {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  let revealed = null;
  const guard = (fn) => async () => { status.textContent = ''; try { await fn(); await load(); } catch (err) { status.textContent = err.message; } };
  async function load() {
    const state = await call('sharing.read');
    const workspace = element('section', 'settings-group');
    const editor = scopeEditor(state.scope, state.shareable);
    workspace.append(element('h3', '', 'What the workspace shares'),
      element('p', 'quiet settings-note', 'The most any outside client may get. Each client below gets its own part of this. Your own local attachment always has full access; nothing is shared with anyone else until you choose it here.'),
      editor.node);
    // Every choice here applies as it is made.
    editor.node.addEventListener('change', guard(() => call('sharing.setScope', { scope: editor.value() })));
    const clients = element('section', 'settings-group');
    clients.append(element('h3', '', 'Clients'),
      element('p', 'quiet settings-note', 'Other Adam instances, Claude, Codex or an inspector. Each has its own token and its own part of what the workspace shares; revoking cuts it off at once.'));
    for (const client of state.clients) {
      const card = element('article', 'entry');
      const head = element('header');
      const used = element('span', 'entry-state', client.lastUsedAt ? 'Last used ' + new Date(client.lastUsedAt).toLocaleString() : 'Not used yet');
      if (client.lastUsedAt) used.dataset.ready = 'true';
      head.append(element('h4', '', client.name), used);
      const edit = element('details', 'disclosure h-disclosure');
      const own = scopeEditor(client.scope, state.shareable, state.scope);
      edit.append(element('summary', 'quiet', 'Scope'), own.node);
      own.node.addEventListener('change', guard(() => call('sharing.updateClient', { id: client.id, scope: own.value() })));
      card.append(head, element('p', 'quiet', 'Gets: ' + summary(client.effective)), edit, commandList('settings-actions',
        button('New token', guard(async () => { const made = await call('sharing.rotate', { id: client.id }); revealed = reveal(made.token, made.connection, made.client.name); })),
        askFirst('Revoke', 'Revoke? ' + client.name + ' is cut off and needs a new token', guard(() => call('sharing.revoke', { id: client.id })))));
      clients.append(card);
    }
    if (!state.clients.length) clients.append(element('p', 'quiet h-empty', 'None.'));
    const adder = element('details', 'disclosure h-disclosure');
    const name = input('', 'Claude Desktop');
    const scope = scopeEditor(state.scope, state.shareable, state.scope);
    adder.append(element('summary', 'quiet', 'Add a client'), labelled('Name', name), scope.node, commandList('settings-actions', button('Add', guard(async () => {
      const made = await call('sharing.addClient', { name: name.value, scope: scope.value() });
      revealed = reveal(made.token, made.connection, made.client.name);
    }))));
    clients.append(adder);
    const endpoint = element('section', 'settings-group');
    const on = check('Loopback HTTP endpoint', state.http.enabled, null, 'Streamable HTTP on 127.0.0.1 only, for clients that do not start programs. Web pages cannot reach it. A remote client needs a tunnel, which Adam does not provide.');
    const port = input(String(state.http.port || ''), 'any free port');
    endpoint.append(element('h3', '', 'Transports'),
      element('p', 'quiet settings-note', 'Clients reach Adam through its private socket with the stdio bridge, or over the loopback endpoint.'),
      on.label, labelled('Port', port), ...(state.connection.http ? [element('p', 'quiet', 'Listening at ' + state.connection.http.url)] : []),
      ...(state.connection.httpError ? [failure(state.connection.httpError)] : []));
    const apply = guard(() => call('sharing.setHttp', { enabled: on.input.checked, port: Number(port.value) || 0 }));
    on.input.addEventListener('change', apply);
    port.addEventListener('change', apply);
    node.replaceChildren(...(revealed ? [revealed] : []), workspace, clients, endpoint, status);
  }
  await load();
  return { node, live: true };
}
