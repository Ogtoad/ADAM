// Following the sessions of another AHP host: Adam as a client of a host that is not itself
// (Harness2's per-repository host, another agent host that speaks AHP 1.0.0 over a local socket).
// What happens in its sessions is said in the same words as Adam's own (sources/session-events.js)
// and handed on, to be journaled as the same session.* signals with the host's name on them.
//
// The wire is the plain one both hosts share: JSON-RPC, one message a line. initialize on the
// root, listSessions, subscribe to each session and its chats, then `action` notifications as
// they happen and root/sessionAdded for sessions that come later. Nothing is ever sent that
// changes the other host: this only listens.
//
// A connection that ends is made again after a pause that doubles up to the longest. Sessions
// are subscribed afresh then (their snapshot, not a replay), and an action already told is not
// told again: the host's sequence numbers say which those are.
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { sessionSignal } = require('../sources/session-events.js');

const ROOT = 'ahp-root://';
const RETRY = { firstMs: 2000, longestMs: 60000 };
// How many of the sessions a host already has are followed when it is first reached (the most
// recently changed); every session it adds afterwards is followed.
const LISTED = 40;
const bare = (resource) => String(resource ?? '').replace(/^ahp-session:\/*/, '');
const chatsOf = (value, found = new Set(), depth = 0) => {
  if (typeof value === 'string') { if (value.startsWith('ahp-chat:')) found.add(value); }
  else if (value && typeof value === 'object' && depth < 6) for (const inner of Object.values(value)) chatsOf(inner, found, depth + 1);
  return found;
};

// connect(): a new duplex stream to the host (a socket). onSignal({ type, session, title?, payload })
// is a session.* signal's worth; onSession({ session, title, status, removed? }) is a session
// seen, changed or gone; onState(state, detail) is connecting | following | waiting | closed.
function followHost({ name, connect, clientId = 'adam-' + randomUUID(), onSignal = () => {}, onSession = () => {}, onState = () => {},
  retry = RETRY, listed = LISTED, requestMs = 15000 }) {
  let stream = null, closed = false, pause = retry.firstMs, again = null, nextId = 1, state = 'connecting', detail = null;
  let lastSeq = 0;
  const waiting = new Map();     // request id -> { resolve, reject, timer }
  const sessions = new Map();    // session resource -> { title, status }
  const owner = new Map();       // channel (a session's or one of its chats') -> session resource
  const say = (next, why = null) => { state = next; detail = why; try { onState(next, why); } catch {} };

  function request(method, params) {
    const on = stream;
    return new Promise((resolve, reject) => {
      if (!on || on.destroyed) { reject(Error('Not connected')); return; }
      const id = nextId++;
      const timer = setTimeout(() => { waiting.delete(id); reject(Error(method + ' was not answered')); }, requestMs);
      timer.unref?.();
      waiting.set(id, { resolve, reject, timer });
      on.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  async function follow(summary) {
    const session = summary?.resource;
    if (typeof session !== 'string' || !session) return;
    const known = sessions.has(session);
    sessions.set(session, { title: String(summary.title ?? '').slice(0, 120), status: summary.status });
    try { onSession({ session: bare(session), title: sessions.get(session).title, status: summary.status }); } catch {}
    if (known && owner.has(session)) return;
    owner.set(session, session);
    const { snapshot } = await request('subscribe', { channel: session });
    const chats = chatsOf([summary.chats, summary.defaultChat, snapshot?.state]);
    for (const chat of chats) {
      if (owner.has(chat)) continue;
      owner.set(chat, session);
      await request('subscribe', { channel: chat }).catch(() => { owner.delete(chat); });
    }
  }

  function action(envelope) {
    const { channel, serverSeq, action: what } = envelope ?? {};
    if (!what || typeof channel !== 'string') return;
    if (Number.isSafeInteger(serverSeq)) { if (serverSeq <= lastSeq) return; lastSeq = serverSeq; }
    const session = owner.get(channel);
    if (!session) return;
    // A chat the session gains later is followed too.
    if (what.type === 'session/chatAdded') for (const chat of chatsOf(what)) if (!owner.has(chat)) {
      owner.set(chat, session);
      request('subscribe', { channel: chat }).catch(() => { owner.delete(chat); });
    }
    const said = sessionSignal(what);
    if (!said) return;
    try {
      onSignal({ type: said.type, session: bare(session), title: sessions.get(session)?.title ?? '',
        payload: { ...said.payload, ...(Number.isSafeInteger(serverSeq) ? { sequence: serverSeq } : {}) } });
    } catch {}
  }

  function notified(method, params) {
    if (method === 'action') action(params);
    else if (method === 'root/sessionAdded') follow(params?.summary).catch(() => {});
    else if (method === 'root/sessionSummaryChanged') {
      const summary = params?.summary;
      if (!sessions.has(summary?.resource)) { follow(summary).catch(() => {}); return; }
      sessions.set(summary.resource, { title: String(summary.title ?? '').slice(0, 120), status: summary.status });
      try { onSession({ session: bare(summary.resource), title: sessions.get(summary.resource).title, status: summary.status }); } catch {}
    } else if (method === 'root/sessionRemoved') {
      const session = params?.session ?? params?.resource ?? params?.summary?.resource;
      if (!sessions.delete(session)) return;
      for (const [channel, of] of owner) if (of === session) owner.delete(channel);
      try { onSession({ session: bare(session), removed: true }); } catch {}
    }
  }

  async function begin() {
    const hello = await request('initialize', { channel: ROOT, clientId, protocolVersions: ['1.0.0'], initialSubscriptions: [ROOT] });
    // A host whose store began again counts from the start again.
    if (Number.isSafeInteger(hello?.serverSeq) && hello.serverSeq < lastSeq) lastSeq = 0;
    const found = [];
    for (let cursor, pages = 0; pages < 10; pages += 1) {
      const page = await request('listSessions', { channel: ROOT, limit: 100, ...(cursor ? { cursor } : {}) });
      found.push(...(page?.items ?? []));
      cursor = page?.nextCursor;
      if (!cursor) break;
    }
    const when = (summary) => Date.parse(summary.modifiedAt ?? summary.createdAt ?? '') || 0;
    // The most recently changed, and after a reconnect every one that was being followed.
    const ordered = found.sort((a, b) => when(b) - when(a));
    const recent = ordered.filter((summary, at) => at < listed || sessions.has(summary.resource));
    say('following', recent.length + ' of ' + found.length + ' sessions');
    pause = retry.firstMs;
    for (const summary of recent.reverse()) await follow(summary).catch(() => {});
  }

  function ended(why) {
    if (!stream) return;
    stream.removeAllListeners?.();
    stream.on?.('error', () => {});
    stream.destroy?.();
    stream = null;
    for (const { reject, timer } of waiting.values()) { clearTimeout(timer); reject(Error('The connection ended')); }
    waiting.clear();
    owner.clear();
    if (closed) return;
    say('waiting', why);
    again = setTimeout(open, pause);
    again.unref?.();
    pause = Math.min(pause * 2, retry.longestMs);
  }

  function open() {
    again = null;
    if (closed) return;
    say('connecting');
    let held = '';
    try { stream = connect(); } catch (error) { stream = { destroy() {} }; ended(error.message); return; }
    stream.setEncoding?.('utf8');
    stream.on('data', (chunk) => {
      held += chunk;
      for (let at; (at = held.indexOf('\n')) >= 0;) {
        const line = held.slice(0, at); held = held.slice(at + 1);
        if (!line.trim()) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id !== undefined && waiting.has(message.id) && !message.method) {
          const { resolve, reject, timer } = waiting.get(message.id);
          waiting.delete(message.id); clearTimeout(timer);
          if (message.error) reject(Error(message.error.message ?? 'Request failed')); else resolve(message.result);
        } else if (message.method) notified(message.method, message.params);
      }
      // A host that sends no line end is not one of these: do not keep what it sends.
      if (held.length > 8_000_000) ended('The host sent a message too long to read');
    });
    stream.on('error', (error) => ended(error.message));
    stream.on('close', () => ended('The host closed the connection'));
    const started = () => begin().catch((error) => ended(error.message));
    if (stream.connecting) stream.once('connect', started); else started();
  }

  open();
  return {
    name,
    status: () => ({ name, state, ...(detail ? { detail } : {}), sessions: sessions.size }),
    close() { closed = true; clearTimeout(again); ended(); say('closed'); },
  };
}

// Where Harness2 keeps the AHP socket of a repository (its ahp/internal.h): in its own folder of
// the temporary directory, named by the FNV-1a hash of the repository's common Git directory.
// Git is asked through the process layer (runtime/processes.cjs), as every command is; resolves to
// the socket's path.
async function harnessSocket(worktree, { execFile = promisify(require('../runtime/processes.cjs').execFile), os = require('node:os'), path = require('node:path'), fs = require('node:fs') } = {}) {
  const common = (await execFile('git', ['-C', worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', timeout: 15000 })).stdout.trim();
  let hash = 14695981039346656037n;
  for (const byte of Buffer.from(fs.realpathSync(common))) hash = ((hash ^ BigInt(byte)) * 1099511628211n) & 0xffffffffffffffffn;
  return path.join(os.tmpdir(), 'harness-ahp-' + os.userInfo().uid, hash.toString(16).padStart(16, '0') + '.sock');
}

// The hosts a book follows, kept with the book: [{ name, socket, wake? }]. With wake, a session
// there that waits on the user or ends is flagged (`wake: true`) for whoever listens to be woken
// (wake-listener.cjs). publish(type, runId, payload)
// journals a signal; process(entry | { id, removed }) keeps the Processes list.
const NAME = /^[a-z][a-z0-9-]{0,30}$/;
function createFollowedHosts({ doc, publish, process: listed = () => {}, notify = () => {}, connectTo = (socket) => net.createConnection(socket), follow = followHost, socketOf = harnessSocket }) {
  let known = [];
  try { known = (doc.read() ?? []).filter((host) => NAME.test(host?.name ?? '') && typeof host.socket === 'string'); } catch {}
  const live = new Map();        // name -> { follower, entries: Set of process ids }
  const idOf = (name, session) => 'remote.' + name + '.' + session.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80);
  const runStates = { completed: 'exited', failed: 'failed', cancelled: 'cancelled' };
  const wakes = (name, type, payload) => known.find((host) => host.name === name)?.wake === true &&
    (type === 'session.ended' || (type === 'session.tool' && payload.event === 'waiting'));
  function start({ name, socket }) {
    const entries = new Map();   // process id -> entry
    const put = (session, title, change) => {
      const id = idOf(name, session);
      const entry = { id, kind: 'subagent', label: (name + ': ' + (title || session)).slice(0, 160), runState: 'running', ...entries.get(id), ...change };
      entries.set(id, entry);
      try { listed(entry); } catch {}
    };
    const follower = follow({ name, connect: () => connectTo(socket),
      onSignal({ type, session, title, payload }) {
        const runId = name + ':' + session;
        try { publish(type, runId, { runId, host: name, ...(type === 'session.started' && title ? { title } : {}), ...payload, ...(wakes(name, type, payload) ? { wake: true } : {}) }); } catch {}
        if (type === 'session.started') put(session, title, { runState: 'running', activity: 'thinking' });
        else if (type === 'session.tool') put(session, title, { runState: 'running',
          activity: payload.event === 'waiting' ? 'waiting for approval' : payload.event === 'started' ? ('calling ' + (payload.tool ?? 'a tool')).slice(0, 80) : 'thinking' });
        else if (type === 'session.ended') put(session, title, { runState: runStates[payload.outcome] ?? 'exited', activity: payload.outcome });
      },
      onSession({ session, removed }) {
        const id = idOf(name, session);
        if (removed && entries.delete(id)) try { listed({ id, removed: true }); } catch {}
      },
      onState: (state, detail) => notify({ type: 'sessions.host.changed', payload: { name, state, ...(detail ? { detail } : {}) } }) });
    live.set(name, { follower, entries });
  }
  function stop(name) {
    const host = live.get(name);
    if (!host) return;
    host.follower.close();
    for (const id of host.entries.keys()) try { listed({ id, removed: true }); } catch {}
    live.delete(name);
  }
  for (const host of known) start(host);
  return {
    list: () => known.map((host) => ({ ...host, ...(live.get(host.name)?.follower.status() ?? { state: 'closed' }) })),
    // (Given a worktree and no socket, the answer is a promise: Git is asked where the repository is.)
    add({ name, socket, worktree, wake }) {
      if (!NAME.test(name ?? '')) throw Error('Give the host a short lowercase name, such as harness or lab');
      const followed = (socket) => {
        if (typeof socket !== 'string' || !socket.trim()) throw Error('Give socket (the path of the host\'s AHP socket) or worktree (a repository Harness2 hosts)');
        stop(name);
        known = [...known.filter((host) => host.name !== name), { name, socket: socket.trim(), ...(wake === true ? { wake: true } : {}) }];
        doc.write(known);
        start(known.at(-1));
        return { name, following: true, wake: wake === true };
      };
      // A Harness2 repository is named by its folder: its socket follows from that.
      if (!socket && typeof worktree === 'string' && worktree.trim())
        return socketOf(worktree.trim()).then(followed, () => { throw Error(worktree + ' is not a Git repository Harness2 could host'); });
      return followed(socket);
    },
    // Whether that host's sessions are flagged to wake; it goes on being followed as it is.
    wake({ name, wake }) {
      const host = known.find((item) => item.name === name);
      if (!host) throw Error('No followed host named ' + name);
      known = known.map((item) => (item === host ? { name, socket: host.socket, ...(wake === true ? { wake: true } : {}) } : item));
      doc.write(known);
      return { name, wake: wake === true };
    },
    remove({ name }) {
      if (!known.some((host) => host.name === name)) throw Error('No followed host named ' + name);
      stop(name);
      known = known.filter((host) => host.name !== name);
      doc.write(known);
      return { name, removed: true };
    },
    close() { for (const name of [...live.keys()]) stop(name); },
  };
}

function registerFollowedHosts({ add, followedHosts }) {
  const str = { type: 'string' };
  add('sessions.hosts', {}, [], () => ({ hosts: followedHosts.list(), ...(process.env.ADAM_REHEARSE ? { rehearsal: true } : {}) }),
    'The other AHP hosts whose sessions this book follows, with each one\'s state (connecting, following, waiting to try again). Their sessions are journaled as session.* signals with host set, and listed under Processes.');
  add('sessions.host.add', { name: str, socket: str, worktree: str, wake: { type: 'boolean' } }, ['name'], (a) => followedHosts.add(a),
    'Follow the sessions of another AHP host: name is a short lowercase name for it; socket is the path of its AHP socket, or worktree the folder of a repository Harness2 hosts (its socket follows from that). Adam only listens there. For the user only.');
  add('sessions.host.wake', { name: str, wake: { type: 'boolean' } }, ['name', 'wake'], (a) => followedHosts.wake(a),
    'Whether a followed host\'s sessions wake the assistant: with wake true, a session there that waits for the user\'s approval, or ends, is flagged, and the assistant is woken for it when no call is in progress. For the user only.');
  add('sessions.host.remove', { name: str }, ['name'], (a) => followedHosts.remove(a), 'Stop following an AHP host. For the user only.');
}

module.exports = { registerFollowedHosts, followHost, createFollowedHosts, harnessSocket, ROOT };
