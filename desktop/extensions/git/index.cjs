const { createHash } = require('node:crypto');
const { realpath } = require('node:fs/promises');
const { id, scope: isScope, requireThat } = require('../../sources/validation.js');
const { schema, oneOf, bool, count, ref } = require('../../sources/entry-schema.cjs');
const { gitCommand } = require('./command.cjs');

const gitSchema = schema({
  status: [{ dirty: bool }, { branch: id, head: id }],
  changedFile: [{ path: id, area: oneOf('index', 'worktree'),
    change: oneOf('added', 'modified', 'deleted', 'renamed', 'untracked', 'conflict') },
  { previousPath: id, diff: ref }],
  branch: [{ name: id, tip: id }, { upstream: id, ahead: count, behind: count }],
  workflow: [{ name: id, branch: id, head: id,
    status: oneOf('queued', 'running', 'succeeded', 'failed', 'cancelled') }, { details: ref }],
});
const contentKind = 'git.diff';
const hash = (value) => createHash('sha256').update(value).digest('hex');

// The original workspace mount wrote plain hashes. New mounts carry their source identity
// in the reference, so equal patches from different repositories remain independently scoped.
function gitDiffMountId(referenceId, legacySourceId) {
  if (!id(referenceId)) return;
  if (/^[a-f0-9]{64}$/.test(referenceId)) return legacySourceId;
  return /^(.+):[a-f0-9]{64}$/.exec(referenceId)?.[1];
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

const git = {
  id: 'adam.git',
  activate(ctx, { scope, root, storeContent, readContent, intervalMs = 5_000,
    legacy = false }) {
    const sourceId = ctx.id;
    requireThat(isScope(scope) && id(root), 'Invalid Git source settings');
    const storeDiff = (patch, signal) => {
      signal.throwIfAborted();
      const digest = hash(patch);
      const refId = legacy ? digest : sourceId + ':' + digest;
      storeContent(refId, patch);
      return { kind: contentKind, id: refId, revision: refId };
    };
    let workflow;
    ctx.provide('changes', { kind: 'state', type: 'adam.source/v1', value: {
      id: sourceId, scope, schemaId: 'git/v1', ...gitSchema, intervalMs,
      async fetch(context) {
        const { signal } = context;
        if (!legacy) {
          requireThat(await realpath(root) === root, 'The mounted Git worktree path has moved');
          const top = await gitCommand(root, signal)('rev-parse', '--show-toplevel');
          requireThat(await realpath(top.replace(/\r?\n$/, '')) === root, 'Choose the Git worktree root');
        }
        const attached = workflow;
        const entries = await gitSnapshot(root, context, (patch) => storeDiff(patch, signal), attached?.read);
        return attached === workflow ? entries : entries.filter((entry) => entry.kind !== 'workflow');
      },
    } });
    ctx.provide('workflow', { kind: 'request', type: 'git.workflow/v1', value: Object.freeze({
      warning: () => workflow?.warning(),
      attach(reader) {
        requireThat(!workflow, 'This Git worktree already has a CI attachment');
        workflow = reader;
        return () => { if (workflow === reader) workflow = undefined; };
      },
    }) });
    ctx.provide('diff', { kind: 'request', type: 'git.diff/v1', value: (reference) => {
      if (!ref(reference) || reference.kind !== contentKind ||
        (reference.revision && reference.revision !== reference.id) ||
        gitDiffMountId(reference.id, legacy ? sourceId : undefined) !== sourceId) return;
      return readContent(reference.id);
    } });
  },
};

module.exports = { extension: git, gitDiffMountId };
