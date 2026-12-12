const { isDeepStrictEqual } = require('node:util');
const { createHash, randomUUID } = require('node:crypto');
// git runs under the process law (runtime/processes.cjs): its signal and timeout end its whole tree,
// and the kernel ends it if Adam dies.
const { execFile } = require('../../runtime/processes.cjs');
const { lstat, readdir } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { id, record, requireThat } = require('../validation.js');
const execute = promisify(execFile);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const oneOf = (...values) => (value) => values.includes(value);
const string = (value) => typeof value === 'string';
const bool = (value) => typeof value === 'boolean';
const count = (value) => Number.isSafeInteger(value) && value >= 0;
const utc = (value) => string(value) && value.endsWith('Z') && Number.isFinite(Date.parse(value));
const ref = (value) => record(value) && id(value.kind) && id(value.id) &&
  (!Object.hasOwn(value, 'revision') || id(value.revision)) &&
  Object.keys(value).every((key) => ['kind', 'id', 'revision'].includes(key));

const schemas = {
  files: {
    file: [{ path: id, modifiedAt: utc }, { size: count }],
    directory: [{ path: id, modifiedAt: utc }],
  },
  news: { article: [{ title: id }, { publishedAt: utc, article: ref, url: id }] },
  inbox: { message: [{ subject: string, sender: id, unread: bool, receivedAt: utc, body: ref }] },
  processes: {
    process: [{ label: id, runState: oneOf('queued', 'running', 'exited', 'failed', 'cancelled') },
      { cleanup: oneOf('pending', 'succeeded', 'failed'), taskId: id, result: ref, parentRunId: id, detail: string, activity: string }],
  },
  git: {
    status: [{ dirty: bool }, { branch: id, head: id }],
    changedFile: [{ path: id, area: oneOf('index', 'worktree'),
      change: oneOf('added', 'modified', 'deleted', 'renamed', 'untracked', 'conflict') },
    { previousPath: id, diff: ref }],
    branch: [{ name: id, tip: id }, { upstream: id, ahead: count, behind: count }],
    workflow: [{ name: id, branch: id, head: id,
      status: oneOf('queued', 'running', 'succeeded', 'failed', 'cancelled') }, { details: ref }],
  },
};
schemas.processes.subagent = schemas.processes.process;

function schema(domain) {
  const variants = schemas[domain];
  return {
    fields: Object.fromEntries(Object.entries(variants).map(([kind, [required, optional = {}]]) =>
      [kind, { required: Object.keys(required), optional: Object.keys(optional) }])),
    validateEntry(entry) {
      if (!record(entry) || !id(entry.id) || !Object.hasOwn(variants, entry.kind)) return false;
      const [required, optional = {}] = variants[entry.kind];
      return Object.entries(required).every(([key, check]) => Object.hasOwn(entry, key) && check(entry[key])) &&
        Object.keys(entry).every((key) => ['id', 'kind'].includes(key) ||
          Object.hasOwn(required, key) || (Object.hasOwn(optional, key) && optional[key](entry[key])));
    },
  };
}

function gitCommand(root, signal) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const launch = (args) => execute('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false',
    '-c', 'core.untrackedCache=false', '-C', root, ...args], {
    signal, maxBuffer: 8 * 1024 * 1024, timeout: 15_000,
    env: { ...env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: args[0] === 'check-ignore' ? '0' : '1' },
  });
  const git = async (...args) => (await launch(args)).stdout;
  git.ignoredDirectories = async (candidates) => {
    if (!candidates.length) return new Set();
    const checking = launch(['check-ignore', '--no-index', '-z', '--stdin']);
    checking.child.stdin.on('error', () => {});
    checking.child.stdin.end(candidates.map((candidate) => './' + candidate + '/\0').join(''));
    try {
      const { stdout } = await checking;
      return new Set(stdout.split('\0').filter(Boolean).map((folder) => folder.slice(2, -1)));
    } catch (error) {
      if (error.code === 1) return new Set();
      throw error;
    }
  };
  return git;
}

async function indexedStat(root, relative) {
  try {
    return await lstat(path.join(root, relative));
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
  }
}

// An entry's path inside the workspace, which is also its id: always with forward slashes, as git
// prints paths, whatever the system's own separator. path.join would give src\\lib on Windows, a
// second id for the folder git calls src/lib.
const entryPath = (parent, name) => (parent && parent !== '.' ? parent + '/' + name : name);

function directoryEntry(name, stat) {
  const row = { id: name, path: name, kind: stat.isDirectory() ? 'directory' : 'file',
    modifiedAt: stat.mtime.toISOString() };
  if (row.kind === 'file') row.size = stat.size;
  return row;
}

async function gitDirectory(root, git, signal, { maxEntries, ignored }) {
  const files = await git('ls-files', '-z', '--cached', '--others', '--exclude-standard');
  const levels = new Map();
  const paths = new Set();
  const add = (relative) => {
    const parts = relative.replace(/\/$/, '').split('/');
    if (parts.some((part) => !part || part === '.' || part === '..' || ignored.has(part))) return;
    let prefix = '';
    for (const [depth, part] of parts.entries()) {
      prefix = prefix ? prefix + '/' + part : part;
      if (paths.has(prefix)) continue;
      paths.add(prefix);
      if (paths.size > maxEntries) throw new Error('Directory index exceeded its configured entry limit');
      if (!levels.has(depth)) levels.set(depth, []);
      levels.get(depth).push(prefix);
    }
  };
  for (const name of files.split('\0')) if (name) add(name);
  const directories = new Set(['.']);
  const entries = [];
  for (const names of levels.values()) {
    for (let offset = 0; offset < names.length; offset += 32) {
      signal.throwIfAborted();
      const batch = names.slice(offset, offset + 32).filter((name) => directories.has(path.posix.dirname(name)));
      const stats = await Promise.all(batch.map((name) => indexedStat(root, name)));
      for (const [index, stat] of stats.entries()) {
        if (!stat || (!stat.isFile() && !stat.isDirectory())) continue;
        const row = directoryEntry(batch[index], stat);
        if (row.kind === 'directory') directories.add(row.id);
        entries.push(row);
      }
    }
  }
  // Git's index and untracked-file listing omit empty folders. Walk only real,
  // nonignored directories to preserve their entries without descending into worktrees.
  let frontier = [...directories];
  while (frontier.length) {
    const candidates = [];
    for (let offset = 0; offset < frontier.length; offset += 32) {
      signal.throwIfAborted();
      const batch = frontier.slice(offset, offset + 32);
      const listings = await Promise.all(batch.map(async (folder) => {
        try {
          return await readdir(path.join(root, folder), { withFileTypes: true });
        } catch (error) {
          if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
          return [];
        }
      }));
      for (const [index, list] of listings.entries()) {
        const parent = batch[index];
        if (parent !== '.' && list.some(({ name }) => name === '.git')) continue;
        for (const child of list) {
          if (!child.isDirectory() || ignored.has(child.name)) continue;
          const relative = entryPath(parent, child.name);
          if (!directories.has(relative)) candidates.push(relative);
        }
      }
    }
    const excluded = await git.ignoredDirectories(candidates);
    frontier = [];
    for (const candidate of candidates) {
      if (excluded.has(candidate)) continue;
      if (entries.length >= maxEntries) throw new Error('Directory index exceeded its configured entry limit');
      const stat = await indexedStat(root, candidate);
      if (!stat?.isDirectory()) continue;
      directories.add(candidate);
      frontier.push(candidate);
      entries.push(directoryEntry(candidate, stat));
    }
  }
  return entries;
}

async function directory(root, { signal }, options) {
  const git = gitCommand(root, signal);
  const isWorktree = await git('rev-parse', '--is-inside-work-tree').then(
    (value) => value.trim() === 'true',
    (error) => {
      if (error.code === 'ENOENT' || (error.code === 128 && /^fatal: not a git repository/.test(error.stderr))) return false;
      throw error;
    },
  );
  if (isWorktree) return gitDirectory(root, git, signal, options);
  const { maxEntries, ignored } = options;
  const entries = [];
  const pending = [''];
  while (pending.length) {
    signal.throwIfAborted();
    const relative = pending.pop();
    for (const child of await readdir(path.join(root, relative), { withFileTypes: true })) {
      signal.throwIfAborted();
      if (ignored.has(child.name) || (!child.isDirectory() && !child.isFile())) continue;
      const name = entryPath(relative, child.name);
      const stat = await indexedStat(root, name);
      if (!stat || (!stat.isDirectory() && !stat.isFile())) continue;
      const entry = directoryEntry(name, stat);
      if (entry.kind === 'directory') pending.push(name);
      entries.push(entry);
      if (entries.length > maxEntries) throw new Error('Directory index exceeded its configured entry limit');
    }
  }
  return entries;
}

const decode = (value) => value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
  if (!entity.startsWith('#')) return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity] ?? match;
  const code = /^#x/i.test(entity) ? Number.parseInt(entity.slice(2), 16) : Number(entity.slice(1));
  return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\uFFFD';
});

function parseFeed(xml) {
  const stack = [];
  const entries = new Map();
  let item = null;
  let root;
  const tokens = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/?[\w:.-]+(?:[^"'<>]|"[^"]*"|'[^']*')*>|[^<]+/gy;
  let token;
  let consumed = 0;
  while ((token = tokens.exec(xml))) {
    consumed = tokens.lastIndex;
    const value = token[0];
    if (value.startsWith('<!--') || value.startsWith('<?')) continue;
    if (value.startsWith('</')) {
      const name = value.slice(2, -1).trim();
      const frame = stack.pop();
      requireThat(frame?.name === name, 'Mismatched feed XML tag');
      if (item && frame.depth === item.depth + 1) {
        const field = frame.local;
        const text = frame.text.join('').trim();
        if (field === 'link') {
          if (text) item.url ??= text;
        } else if (['title', 'guid', 'id', 'pubDate', 'published', 'updated'].includes(field)) {
          item[field] ??= text;
        }
      }
      if (item && frame.depth === item.depth) {
        const key = item.guid || item.id || item.url || item.title;
        if (key && item.title) {
          const entry = { id: key, kind: 'article', title: item.title };
          const publishedAt = Date.parse(item.pubDate || item.published || item.updated);
          if (Number.isFinite(publishedAt)) entry.publishedAt = new Date(publishedAt).toISOString();
          try {
            const url = new URL(item.url);
            if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) entry.url = url.href;
          } catch {}
          entries.set(key, entry);
        }
        item = null;
      }
    } else if (value.startsWith('<') && !value.startsWith('<![CDATA[')) {
      const [, name] = /^<([\w:.-]+)/.exec(value);
      const local = name.split(':').at(-1);
      const depth = stack.length;
      if (depth === 0) {
        requireThat(!root && ['rss', 'feed', 'RDF'].includes(local), 'Expected RSS or Atom feed');
        root = local;
      }
      if (!item && ['item', 'entry'].includes(local)) item = { depth };
      if (item && depth === item.depth + 1 && local === 'link') {
        const href = /\shref\s*=\s*(['"])(.*?)\1/s.exec(value)?.[2];
        const rel = /\srel\s*=\s*(['"])(.*?)\1/s.exec(value)?.[2];
        if (href && (!rel || rel === 'alternate')) item.url = decode(href);
      }
      if (!value.endsWith('/>')) stack.push({ name, local, depth, text: [] });
      else if (item?.depth === depth) item = null;
    } else {
      const content = value.startsWith('<![CDATA[') ? value.slice(9, -3) : decode(value);
      if (item) {
        const field = stack[item.depth + 1];
        if (field) field.text.push(content);
      }
      requireThat(stack.length > 0 || !content.trim(), 'Unexpected text outside feed root');
    }
  }
  requireThat(root && consumed === xml.length && stack.length === 0, 'Incomplete or unsupported feed XML');
  return [...entries.values()];
}

async function fetchFeed(url, { signal }) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]), redirect: 'error' });
  if (!response.ok) {
    const error = new Error('Feed fetch failed');
    const retry = response.headers.get('retry-after');
    if (retry) error.retryAfterMs = /^\d+$/.test(retry) ? Number(retry) * 1000 : Math.max(0, Date.parse(retry) - Date.now());
    await response.body?.cancel();
    throw error;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    requireThat(size <= 4 * 1024 * 1024, 'Feed response exceeded size limit');
    chunks.push(chunk);
  }
  return parseFeed(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
}

function workflowEntries(entries) {
  return entries.map(({ id: workflowId, name, branch, head, status, details }) => ({
    id: `workflow:${workflowId}`, kind: 'workflow', name, branch, head, status, ...(details ? { details } : {}),
  }));
}

async function gitSnapshot(root, { signal }, includeDiff, readWorkflow) {
  const git = gitCommand(root, signal);
  const statusArgs = ['status', '--porcelain=v1', '-z', '--untracked-files=normal'];
  const revisions = ['for-each-ref', '--format=%(refname:short)%00%(objectname)%00%(upstream:short)%00%(upstream:track)', 'refs/heads/'];
  const [status, refs, branch, head] = await Promise.all([
    git(...statusArgs), git(...revisions),
    git('symbolic-ref', '--quiet', '--short', 'HEAD').then((value) => value.trim(), (error) => {
      if (error.code !== 1) throw error;
    }),
    git('rev-parse', '--verify', 'HEAD').then((value) => value.trim(), (error) => {
      if (error.code !== 128) throw error;
    }),
  ]);
  const entries = [{ id: 'status', kind: 'status', dirty: Boolean(status), ...(branch ? { branch } : {}),
    ...(head ? { head } : {}) }];
  const tokens = status.split('\0');
  const codes = { A: 'added', M: 'modified', T: 'modified', D: 'deleted', R: 'renamed', C: 'added', U: 'conflict', '?': 'untracked' };
  const conflicts = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const token = tokens[index];
    const state = token.slice(0, 2);
    const filename = token.slice(3);
    const previousPath = /[RC]/.test(state) ? tokens[++index] : undefined;
    for (const [area, code] of [['index', state[0]], ['worktree', state[1]]]) {
      if (!codes[code] || (code === '?' && area === 'index')) continue;
      const entry = { id: `${area}:${filename}`, kind: 'changedFile', path: filename, area,
        change: conflicts.has(state) ? 'conflict' : codes[code], ...(previousPath ? { previousPath } : {}) };
      const patchPaths = previousPath ? [filename, previousPath] : [filename];
      if (includeDiff && entry.change !== 'untracked') {
        const args = ['diff', '--no-ext-diff', '--no-textconv', ...(area === 'index' ? ['--cached'] : []), '--', ...patchPaths];
        const patch = await git(...args).catch((error) => {
          if (error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw error;
          return '';
        });
        if (patch) entry.diff = includeDiff(patch);
      }
      entries.push(entry);
    }
  }
  for (const line of refs.trimEnd().split('\n').filter(Boolean)) {
    const [name, tip, upstream, divergence] = line.split('\0');
    const entry = { id: `branch:${name}`, kind: 'branch', name, tip };
    if (upstream) entry.upstream = upstream;
    if (upstream && divergence !== '[gone]') {
      entry.ahead = Number(/ahead (\d+)/.exec(divergence)?.[1] ?? 0);
      entry.behind = Number(/behind (\d+)/.exec(divergence)?.[1] ?? 0);
    }
    entries.push(entry);
  }
  if (readWorkflow) entries.push(...workflowEntries(await readWorkflow({ signal, root })));
  requireThat(await git(...statusArgs) === status, 'Git status changed during observation');
  return entries;
}

function installWorkspaceSources(sources, options) {
  const { workspaceId, root, feedUrl,
    intervalMs = 5000, providerIntervalMs = 60_000, maxDirectoryEntries = 50_000,
    directoryIgnore = ['.git', 'node_modules', '.venv', '__pycache__'] } = options;
  // Mail and workflow readers can be swapped while running: connections come and go.
  let { readMail, readMailBody, readWorkflow } = options;
  requireThat(id(workspaceId) && id(root), 'Invalid workspace source settings');
  const feedAddress = (value) => {
    const parsed = new URL(value);
    requireThat(['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password, 'Invalid feed URL');
    return parsed;
  };
  const parsedFeed = feedUrl ? feedAddress(feedUrl) : undefined;
  const connected = new Map();   // domain -> unregister, for sources connected after startup
  let workflowProblem;
  const scope = { workspaceId };
  const ids = {};
  const close = [];
  // Diffs are kept in the store's live_content table (index.js), which prunes what nothing refers to.
  const storeDiff = (patch) => {
    const id = digest(patch);
    sources.db.prepare('INSERT OR IGNORE INTO live_content VALUES (?,?,?,?)').run(workspaceId, 'git.diff', id, patch);
    return { kind: 'git.diff', id, revision: id };
  };
  const register = (domain, shape, fetch, interval) => sources.registerSource({
    id: `${workspaceId}.${domain}`, scope, schemaId: `${shape}/v1`, ...schema(shape),
    ...(fetch ? { fetch, intervalMs: interval } : {}) });
  const add = (domain, fetch, interval = intervalMs) => {
    ids[domain] = `${workspaceId}.${domain}`;
    close.push(register(domain, domain, fetch, interval));
  };
  const mailEntries = async (context) => (await readMail(context)).map((message) => ({ ...message, kind: 'message' }));
  try {
    add('files', (context) => directory(root, context, {
      maxEntries: maxDirectoryEntries, ignored: new Set(directoryIgnore),
    }));
    let workflowCache;
    let workflowExpires = 0;
    const fetchWorkflow = async (context) => {
      if (!readWorkflow) { workflowExpires = 0; return []; }
      if (Date.now() < workflowExpires) return workflowCache;
      // CI is an extra on the git source: when it cannot be read, git status still updates.
      try {
        workflowCache = await readWorkflow(context);
        workflowProblem = undefined;
      } catch (error) {
        if (context.signal?.aborted) throw error;
        workflowCache = [];
        workflowProblem = 'CI runs could not be read: ' + String(error?.message ?? error).split('\n')[0].slice(0, 300);
      }
      workflowExpires = Date.now() + providerIntervalMs;
      return workflowCache;
    };
    add('git', (context) => gitSnapshot(root, context, storeDiff, fetchWorkflow));
    add('processes');
    if (parsedFeed) add('news', (context) => fetchFeed(parsedFeed, context), providerIntervalMs);
    if (readMail) add('inbox', mailEntries, providerIntervalMs);
  } catch (error) {
    for (const unregister of close) unregister();
    throw error;
  }
  const entryById = sources.db.prepare('SELECT entry FROM live_entries WHERE source_id=? AND entry_id=?');
  const readProcess = (entryId) => {
    const stored = entryById.get(ids.processes, entryId)?.entry;
    return stored && JSON.parse(stored);
  };
  const updateProcess = (entry, merge) => {
    const current = readProcess(entry.id);
    // News of a process that is not listed (it ended before it was, or its line is gone) and
    // that does not say what it is: there is nothing to record.
    if (merge && !current && !entry.label) return;
    const next = { kind: 'process', ...(merge ? current : null), ...entry };
    if (!isDeepStrictEqual(current, next)) {
      sources.apply(ids.processes, { batchId: randomUUID(), changes: [{ op: current ? 'update' : 'add', entry: next }] });
    }
  };
  return {
    ids: Object.freeze(ids),
    upsertProcess(entry) { return updateProcess(entry, true); },
    setProcess(entry) { return updateProcess(entry, false); },
    removeProcess(entryId) {
      if (!readProcess(entryId)) return false;
      sources.apply(ids.processes, { batchId: randomUUID(), changes: [{ op: 'remove', entryId }] });
      return true;
    },
    async resolveContent(actor, reference, { signal } = {}) {
      requireThat(ref(reference) && sources.authorize(actor, 'content.read', { scope, reference }),
        'Invalid or unauthorized content reference');
      if (reference.kind === 'git.diff' && (!reference.revision || reference.revision === reference.id)) {
        return sources.db.prepare('SELECT content FROM live_content WHERE workspace_id=? AND kind=? AND ref_id=?')
          .get(workspaceId, reference.kind, reference.id)?.content;
      }
      if (reference.kind === 'mail.body' && readMailBody) return readMailBody(reference, { signal });
    },
    // Connections made while running. Each becomes a source that panels and widgets subscribe to.
    connectFeed(domain, url) {
      requireThat(id(domain) && !ids[domain] && !connected.has(domain), 'Source name is taken');
      const parsed = feedAddress(url);
      connected.set(domain, register(domain, 'news', (context) => fetchFeed(parsed, context), providerIntervalMs));
      return `${workspaceId}.${domain}`;
    },
    connectMail(read, readBody) {
      requireThat(!ids.inbox && !connected.has('inbox'), 'A mailbox is already connected');
      readMail = read;
      readMailBody = readBody;
      connected.set('inbox', register('inbox', 'inbox', mailEntries, providerIntervalMs));
      return `${workspaceId}.inbox`;
    },
    // Workflow runs are entries of the git source; null stops reading them.
    setWorkflow(reader) { readWorkflow = reader || undefined; if (!reader) workflowProblem = undefined; return ids.git; },
    // Partial failures that leave a source running: sourceId -> what is missing.
    warnings() { return workflowProblem ? { [ids.git]: workflowProblem } : {}; },
    disconnect(domain) {
      const unregister = connected.get(domain);
      if (!unregister) return false;
      unregister();
      connected.delete(domain);
      if (domain === 'inbox') readMail = readMailBody = undefined;
      return true;
    },
    close() {
      for (const unregister of close) unregister();
      for (const unregister of connected.values()) unregister();
      connected.clear();
    },
  };
}

module.exports = { installWorkspaceSources, parseFeed, entryPath };
