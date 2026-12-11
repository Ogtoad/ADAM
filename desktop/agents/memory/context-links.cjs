// Files and folders linked into the voice conversation's context. A link is a reference, not the
// content: the path, what it is (a file or a directory), its size or number of entries, and when
// it was added. Agents read the item with their own file tools when they need it. Links are kept
// in the workspace database, so a call that starts later is told about them too; a link whose
// target has moved or been deleted is kept and reported as missing.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const LIMITS = { links: 200, pathChars: 4096, briefingLinks: 60 };
const stamp = (iso) => iso.slice(0, 16).replace('T', ' ');

function measure(file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return { missing: true }; }
  if (stat.isDirectory()) {
    let entries = null;
    try { entries = fs.readdirSync(file).length; } catch {}
    return { kind: 'directory', entries, missing: false };
  }
  return { kind: 'file', size: stat.size, missing: false };
}

function sizeText(bytes) {
  if (!Number.isFinite(bytes)) return '';
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes, unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return (unit ? value.toFixed(value < 10 ? 1 : 0) : String(value)) + ' ' + units[unit];
}

function createContextLinks({ db, root = null, now = () => new Date() }) {
  db.exec('CREATE TABLE IF NOT EXISTS context_links (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, size INTEGER, entries INTEGER, added TEXT NOT NULL, added_by TEXT NOT NULL)');
  const rows = () => db.prepare('SELECT id, path, kind, size, entries, added, added_by AS addedBy FROM context_links ORDER BY added, rowid').all();
  const resolve = (given) => {
    const text = String(given ?? '').trim();
    if (!text) throw Error('context.add: a path is empty');
    if (text.length > LIMITS.pathChars) throw Error('context.add: a path is longer than ' + LIMITS.pathChars + ' characters');
    if (text.includes('\0')) throw Error('context.add: a path contains a NUL character');
    const expanded = require('../../runtime/platform.cjs').current.expandHome(text);
    if (!path.isAbsolute(expanded) && !root) throw Error('context.add: ' + text + ' is relative and there is no workspace folder; give an absolute path');
    return path.resolve(root ?? '/', expanded);
  };
  // A link as it stands now: what was recorded, and whether it is still there.
  const view = (row) => {
    const current = measure(row.path);
    const inside = root && (row.path === root || row.path.startsWith(root.endsWith(path.sep) ? root : root + path.sep));
    // relative: the link's name inside the workspace folder, with forward slashes on every system
    // (a name to show and to say; path is the file system's own spelling).
    const link = { id: row.id, path: row.path, ...(inside ? { relative: path.relative(root, row.path).split(path.sep).join('/') || '.' } : {}), kind: row.kind,
      ...(row.kind === 'file' ? { size: row.size } : { entries: row.entries }), added: row.added, addedBy: row.addedBy, missing: current.missing };
    if (current.missing) link.note = 'Not found at this path any more: it was moved or deleted.';
    else if (current.kind !== row.kind) Object.assign(link, { kind: current.kind, note: 'It was a ' + row.kind + ' when added and is a ' + current.kind + ' now.' });
    if (!current.missing && current.kind === 'file') link.size = current.size;
    if (!current.missing && current.kind === 'directory') link.entries = current.entries;
    return link;
  };
  const line = (link) => '- [' + link.id + '] ' + link.path + ' (' + link.kind +
    (link.kind === 'file' ? ', ' + sizeText(link.size) : link.entries != null ? ', ' + link.entries + (link.entries === 1 ? ' entry' : ' entries') : '') +
    ', added ' + stamp(link.added) + ' UTC' + (link.missing ? '; MISSING: moved or deleted since' : '') + ')';

  const links = {
    list: () => ({ links: rows().map(view), note: 'These are references, not contents: read an item with your own file tools when you need it.' }),
    // Add one or more paths. A path that is already linked is refreshed, not duplicated.
    add(paths, { by = 'user' } = {}) {
      if (!Array.isArray(paths) || !paths.length) throw Error('context.add: give at least one path');
      if (paths.length > 50) throw Error('context.add: at most 50 paths at once');
      const resolved = [...new Set(paths.map(resolve))];
      const known = new Map(rows().map((row) => [row.path, row]));
      const fresh = resolved.filter((file) => !known.has(file));
      if (known.size + fresh.length > LIMITS.links) throw Error('context.add: the context already holds ' + known.size + ' links; at most ' + LIMITS.links + '. Remove some with context.remove first.');
      // Check every path before adding any, so a bad one leaves the context as it was.
      const measured = resolved.map((file) => {
        const found = measure(file);
        if (found.missing) throw Error('context.add: nothing exists at ' + file + '. Nothing was added.');
        return { file, found };
      });
      const at = now().toISOString();
      const added = [], refreshed = [];
      for (const { file, found } of measured) {
        const row = known.get(file);
        const size = found.kind === 'file' ? found.size : null, entries = found.kind === 'directory' ? found.entries : null;
        if (row) {
          db.prepare('UPDATE context_links SET kind=?, size=?, entries=? WHERE id=?').run(found.kind, size, entries, row.id);
          refreshed.push(row.id);
        } else {
          const id = randomUUID().slice(0, 8);
          db.prepare('INSERT INTO context_links VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, file, found.kind, size, entries, at, String(by).slice(0, 40));
          added.push(id);
        }
      }
      const all = rows().map(view);
      return { added: all.filter((link) => added.includes(link.id)), refreshed: all.filter((link) => refreshed.includes(link.id)) };
    },
    // Remove by id or by path.
    remove(idOrPath) {
      const given = String(idOrPath ?? '').trim();
      const row = rows().find((item) => item.id === given) ?? (given ? rows().find((item) => item.path === resolve(given)) : null);
      if (!row) throw Error('context.remove: no link ' + JSON.stringify(given) + ' in the context. context.list shows the links and their ids.');
      db.prepare('DELETE FROM context_links WHERE id=?').run(row.id);
      return { removed: view(row) };
    },
    // For the helper's instructions at the start of a call.
    briefing() {
      const all = rows().map(view);
      if (!all.length) return '';
      const shown = all.slice(-LIMITS.briefingLinks);
      return 'Context linked to this conversation: files and folders the user (or an agent) added. They are references, not contents; read an item with your own file tools when it is relevant to what is asked, and say so if one is missing. list_context lists them, add_to_context and remove_from_context change them.\n' +
        (all.length > shown.length ? '(' + (all.length - shown.length) + ' older links not shown; list_context has them all.)\n' : '') + shown.map(line).join('\n');
    },
    // A developer note for a call that is running when the context changes.
    note({ added = [], removed = [] }) {
      const parts = [];
      if (added.length) parts.push('added to the conversation\'s context (links, not contents; read them with your own file tools when relevant):\n' + added.map(line).join('\n'));
      if (removed.length) parts.push('removed from the context: ' + removed.map((link) => link.path).join(', '));
      return parts.length ? 'ADAM_CONTEXT — The user ' + parts.join('\nand ') : '';
    },
    // Appended to an assignment handed to workers, so they can find what the user pointed at.
    assignment() {
      const all = rows().map(view);
      if (!all.length) return '';
      return '\n\nContext linked to the conversation this assignment came from (paths, not contents; read with your own file tools only the ones the assignment needs; a MISSING one was moved or deleted):\n' +
        all.slice(-LIMITS.briefingLinks).map(line).join('\n');
    },
  };
  return links;
}

// pick({ defaultPath }): the host's native picker for files and folders; resolves to the chosen
// paths, or to an empty list when the user cancels.
function registerContextLinks({ add, links, voice = null, pick = null, root = null }) {
  // Tell a running call about a change it did not make itself.
  const tell = (change, principal) => {
    if (principal?.kind === 'voice' || !voice?.active()) return;
    const text = links.note(change);
    if (text) voice.note(text).catch?.(() => {});
  };
  const by = (principal) => principal?.kind === 'voice' ? 'voice' : principal?.kind === 'worker' ? 'worker' : principal?.id === 'local-owner' ? 'user' : 'client';
  add('context.list', {}, [], () => links.list(),
    'List the files and folders linked to the voice conversation\'s context: path, kind, size or number of entries, when and by whom each was added, and missing: true when its target has moved or been deleted. Links are references; read an item with your own file tools when you need it.');
  add('context.add', { paths: { type: 'array' } }, ['paths'], (a, principal) => {
    const result = links.add(a.paths, { by: by(principal) });
    tell({ added: result.added }, principal);
    return result;
  }, 'Link files or folders to the voice conversation\'s context by path (absolute, or relative to the workspace folder), so this and later calls, and dispatched work, know about them. Only the reference is stored. Every path must exist; nothing is added otherwise.');
  add('context.remove', { link: { type: 'string' } }, ['link'], (a, principal) => {
    const result = links.remove(a.link);
    tell({ removed: [result.removed] }, principal);
    return result;
  }, 'Remove a link from the voice conversation\'s context, by its id from context.list or by its path. The file itself is not touched.');
  // The user's menu action: choose files or folders in a native picker and link them.
  add('context.pick', { kind: { type: 'string', enum: ['files', 'directories', 'any'] } }, [], async (a, principal) => {
    if (!pick) throw Error('context.pick: this host has no file picker');
    const chosen = await pick({ defaultPath: root ?? undefined, kind: a.kind ?? 'any' });
    if (!chosen?.length) return { cancelled: true, added: [], refreshed: [] };
    const result = links.add(chosen, { by: by(principal) });
    tell({ added: result.added }, principal);
    return result;
  }, 'Choose files or folders (kind) in a native picker and link them to the conversation\'s context. For the user only.',
  // The picker stays open for as long as the user takes.
  { timeoutMs: 3_600_000 });
  return { tell };
}

module.exports = { createContextLinks, registerContextLinks, LIMITS };
