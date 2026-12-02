const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
// gh runs under the process law (processes.cjs): its signal and timeout end its whole tree, and
// the kernel ends it if Adam dies.
const { execFile } = require('./processes.cjs');
const { promisify } = require('node:util');
const execute = promisify(execFile);
function providers(settings) {
  const bodies = new Map();
  const config = {};
  if (settings.workflow)
    config.readWorkflow = async ({ root, signal }) => {
      const { stdout } = await execute(
        'gh',
        [
          'run',
          'list',
          '--limit',
          '25',
          '--json',
          'databaseId,name,headBranch,headSha,status,conclusion',
        ],
        { cwd: root, signal, timeout: 15000 },
      );
      return JSON.parse(stdout).map((row) => ({
        id: String(row.databaseId),
        name: row.name,
        head: row.headSha,
        branch: row.headBranch || '(detached)',
        status:
          row.status === 'completed'
            ? { success: 'succeeded', cancelled: 'cancelled' }[row.conclusion] || 'failed'
            : row.status === 'in_progress'
              ? 'running'
              : 'queued',
      }));
    };
  return config;
}
module.exports = { providers };
