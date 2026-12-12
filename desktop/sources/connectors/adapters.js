const { isDeepStrictEqual } = require('node:util');
const { randomUUID } = require('node:crypto');
const { MountRegistry } = require('../../extensions/registry.cjs');
const { extension: git, gitDiffMountId } = require('../../extensions/git/index.cjs');
const { extension: githubActions } = require('../../extensions/github-actions/index.cjs');
const { gitCommand } = require('../../extensions/git/command.cjs');
const { realpathSync } = require('node:fs');
const { lstat, readdir } = require('node:fs/promises');
const path = require('node:path');
const { id, requireThat } = require('../validation.js');
const { schema, oneOf, string, bool, count, utc, ref } = require('../entry-schema.cjs');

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
};
schemas.processes.subagent = schemas.processes.process;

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

// A saved source identity can be rebound to a different worktree. Retire its old projection
// and diff bodies before the new mount can serve queries, even if its first observation fails.
function reconcileRepository(sources, workspaceId, sourceId, root) {
  const { db } = sources;
  db.exec('CREATE TABLE IF NOT EXISTS git_mount_repositories (source_id TEXT PRIMARY KEY, root TEXT NOT NULL)');
  const previous = db.prepare('SELECT root FROM git_mount_repositories WHERE source_id=?').get(sourceId);
  if (previous?.root === root) return;
  if (previous) {
    sources.clear(sourceId);
    const prefix = sourceId + ':';
    db.prepare('DELETE FROM live_content WHERE workspace_id=? AND kind=? AND substr(ref_id,1,?)=?')
      .run(workspaceId, 'git.diff', prefix.length, prefix);
  }
  db.prepare('INSERT OR REPLACE INTO git_mount_repositories VALUES (?,?)').run(sourceId, root);
}

function installWorkspaceSources(sources, options) {
  const { workspaceId, root, feedUrl,
    intervalMs = 5000, providerIntervalMs = 60_000, maxDirectoryEntries = 50_000,
    directoryIgnore = ['.git', 'node_modules', '.venv', '__pycache__'] } = options;
  const { extensions = new MountRegistry(), readWorkflow } = options;
  let { readMail, readMailBody } = options;
  requireThat(id(workspaceId) && id(root), 'Invalid workspace source settings');
  const feedAddress = (value) => {
    const parsed = new URL(value);
    requireThat(['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password, 'Invalid feed URL');
    return parsed;
  };
  const parsedFeed = feedUrl ? feedAddress(feedUrl) : undefined;
  const connected = new Map();   // domain -> unregister, for sources connected after startup
  const scope = { workspaceId };
  const ids = {};
  const close = [];
  const mountRepository = (domain, repository, legacy = false) => {
    const sourceId = `${workspaceId}.${domain}`;
    const repositoryRoot = legacy ? repository : realpathSync(repository);
    const storeContent = sources.db.prepare('INSERT OR IGNORE INTO live_content VALUES (?,?,?,?)');
    const readContent = sources.db.prepare('SELECT content FROM live_content WHERE workspace_id=? AND kind=? AND ref_id=?');
    const ownsDiff = (refId) => gitDiffMountId(refId, legacy ? sourceId : undefined) === sourceId;
    const activate = () => extensions.mount(sourceId, git, {
      scope, root: repositoryRoot, intervalMs, legacy,
      storeContent(refId, patch) {
        requireThat(ownsDiff(refId), 'Git diff is outside the mounted source');
        storeContent.run(workspaceId, 'git.diff', refId, patch);
      },
      readContent: (refId) => ownsDiff(refId) ? readContent.get(workspaceId, 'git.diff', refId)?.content : undefined,
    });
    if (legacy) return activate();
    let mount;
    try {
      return sources.transaction(() => {
        mount = activate();
        reconcileRepository(sources, workspaceId, sourceId, repositoryRoot);
        return mount;
      });
    } catch (error) {
      mount?.dispose();
      throw error;
    }
  };
  let ci;
  const setWorkflow = (reader) => {
    ci?.dispose();
    ci = reader ? extensions.mount(`${workspaceId}.ci`, githubActions, {
      repository: ids.git, intervalMs: providerIntervalMs, ...(reader !== true && { readRuns: reader }),
    }) : undefined;
    return ids.git;
  };
  const register = (domain, shape, fetch, interval) => sources.registerSource({
    id: `${workspaceId}.${domain}`, scope, schemaId: `${shape}/v1`, ...schema(schemas[shape]),
    ...(fetch ? { fetch, intervalMs: interval } : {}) });
  const add = (domain, fetch, interval = intervalMs) => {
    ids[domain] = `${workspaceId}.${domain}`;
    close.push(register(domain, domain, fetch, interval));
  };
  const mailEntries = async (context) => (await readMail(context)).map((message) => ({ ...message, kind: 'message' }));
  try {
    close.push(extensions.watch({ kind: 'state', type: 'adam.source/v1' }, {
      add(_port, registration) {
        requireThat(registration.scope.workspaceId === workspaceId, 'Mounted source belongs to a different workspace');
        return sources.registerSource(registration);
      },
    }));
    add('files', (context) => directory(root, context, {
      maxEntries: maxDirectoryEntries, ignored: new Set(directoryIgnore),
    }));
    const mounted = mountRepository('git', root, true);
    ids.git = mounted.id;
    close.push(() => mounted.dispose());
    if (readWorkflow) setWorkflow(readWorkflow);
    add('processes');
    if (parsedFeed) add('news', (context) => fetchFeed(parsedFeed, context), providerIntervalMs);
    if (readMail) add('inbox', mailEntries, providerIntervalMs);
  } catch (error) {
    ci?.dispose();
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
      requireThat(ref(reference), 'Invalid or unauthorized content reference');
      const sourceId = reference.kind === 'git.diff' ? gitDiffMountId(reference.id, ids.git) : undefined;
      requireThat(sources.authorize(actor, 'content.read', { scope, reference, ...(sourceId && { sourceId }) }),
        'Invalid or unauthorized content reference');
      if (reference.kind === 'git.diff') {
        if (!sourceId || !extensions.ports({ mountId: sourceId, kind: 'request', type: 'git.diff/v1' }).length) return;
        signal?.throwIfAborted();
        const read = extensions.resolve({ mountId: sourceId, name: 'diff' }, { kind: 'request', type: 'git.diff/v1' });
        return read(reference);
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
    mountGit(domain, repository) {
      requireThat(id(domain) && !ids[domain] && !connected.has(domain), 'Source name is taken');
      const mount = mountRepository(domain, repository);
      connected.set(domain, () => mount.dispose());
      return mount.id;
    },
    // Workflow runs continue to be entries of the original Git source.
    setWorkflow,
    warnings() {
      const { warning } = extensions.resolve({ mountId: ids.git, name: 'workflow' },
        { kind: 'request', type: 'git.workflow/v1' });
      const problem = warning();
      return problem ? { [ids.git]: problem } : {};
    },
    disconnect(domain) {
      const unregister = connected.get(domain);
      if (!unregister) return false;
      unregister();
      connected.delete(domain);
      if (domain === 'inbox') readMail = readMailBody = undefined;
      return true;
    },
    close() {
      ci?.dispose();
      for (const unregister of close) unregister();
      for (const unregister of connected.values()) unregister();
      connected.clear();
    },
  };
}

module.exports = { installWorkspaceSources, parseFeed, entryPath };
