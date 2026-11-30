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
  if (settings.maildir) {
    config.readMail = async ({ signal }) => {
      const next = new Map(),
        rows = [];
      for (const directory of ['new', 'cur']) {
        const folder = path.join(settings.maildir, directory);
        for (const item of await fs.readdir(folder, { withFileTypes: true })) {
          if (!item.isFile()) continue;
          signal.throwIfAborted();
          const file = path.join(folder, item.name),
            stat = await fs.stat(file);
          if (stat.size > 10 * 1024 * 1024) continue;
          const handle = await fs.open(file, 'r');
          let header;
          try {
            const buffer = Buffer.alloc(32768);
            const { bytesRead } = await handle.read(buffer);
            header = buffer
              .toString('utf8', 0, bytesRead)
              .split(/\r?\n\r?\n/, 1)[0]
              .replace(/\r?\n[ \t]+/g, ' ');
          } finally {
            await handle.close();
          }
          const get = (name) =>
            header.match(new RegExp('^' + name + ':\\s*(.*)$', 'im'))?.[1]?.trim();
          const id = crypto.createHash('sha256').update(item.name.split(':2,')[0]).digest('hex');
          const revision = stat.size + '-' + stat.mtimeMs;
          next.set(id, { file, revision });
          rows.push({
            id,
            subject: get('subject') || '',
            sender: get('from') || 'Unknown',
            unread: !item.name.split(':2,')[1]?.includes('S'),
            receivedAt: new Date(stat.mtimeMs).toISOString(),
            body: { kind: 'mail.body', id, revision },
          });
        }
      }
      bodies.clear();
      for (const [k, v] of next) bodies.set(k, v);
      return rows;
    };
    config.readMailBody = async (ref) => {
      const entry = bodies.get(ref.id);
      if (!entry || entry.revision !== ref.revision) throw Error('Mail revision unavailable');
      const stat = await fs.stat(entry.file);
      if (stat.size + '-' + stat.mtimeMs !== entry.revision)
        throw Error('Mail revision unavailable');
      return (await fs.readFile(entry.file, 'utf8'))
        .split(/\r?\n\r?\n/)
        .slice(1)
        .join('\n\n');
    };
  }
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
