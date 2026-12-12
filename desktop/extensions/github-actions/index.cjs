const { promisify } = require('node:util');
// The host process guard stops gh and its child processes on cancellation or timeout.
const { execFile } = require('../../runtime/processes.cjs');
const execute = promisify(execFile);

async function readRuns({ root, signal }) {
  const { stdout } = await execute('gh', [
    'run', 'list', '--limit', '25', '--json', 'databaseId,name,headBranch,headSha,status,conclusion',
  ], { cwd: root, signal, timeout: 15_000 });
  return JSON.parse(stdout).map((row) => ({
    id: String(row.databaseId),
    name: row.name,
    head: row.headSha,
    branch: row.headBranch || '(detached)',
    status: row.status === 'completed'
      ? { success: 'succeeded', cancelled: 'cancelled' }[row.conclusion] || 'failed'
      : row.status === 'in_progress' ? 'running' : 'queued',
  }));
}

const githubActions = {
  id: 'adam.github-actions',
  activate(ctx, { repository, readRuns: reader = readRuns, intervalMs = 60_000 }) {
    if (typeof reader !== 'function') throw Error('Expected a workflow reader');
    const git = ctx.bind({ mountId: repository, name: 'workflow' }, { kind: 'request', type: 'git.workflow/v1' });
    let cache, problem;
    let expires = 0;
    ctx.onDispose(git.attach({
      warning: () => problem,
      async read({ root, signal: sourceSignal }) {
        sourceSignal.throwIfAborted();
        if (ctx.signal.aborted) return [];
        if (Date.now() < expires) return cache;
        const signal = AbortSignal.any([ctx.signal, sourceSignal]);
        let stop;
        const stopped = new Promise((resolve) => {
          stop = () => resolve([]);
          signal.addEventListener('abort', stop, { once: true });
        });
        try {
          const rows = await Promise.race([Promise.resolve().then(() => {
            signal.throwIfAborted();
            return reader({ root, signal });
          }), stopped]);
          sourceSignal.throwIfAborted();
          if (ctx.signal.aborted) return [];
          cache = rows;
          problem = undefined;
        } catch (error) {
          sourceSignal.throwIfAborted();
          if (ctx.signal.aborted) return [];
          cache = [];
          problem = 'CI runs could not be read: ' + String(error?.message ?? error).split('\n')[0].slice(0, 300);
        } finally {
          signal.removeEventListener('abort', stop);
        }
        expires = Date.now() + intervalMs;
        return cache;
      },
    }));
  },
};

module.exports = { extension: githubActions };
