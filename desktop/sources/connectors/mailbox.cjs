// The inbox of a book. Mail belongs to the book: a connected Maildir is where mail arrives, and
// every message found there is taken into the book's kept files (mail/<id>.eml, with
// mail/index.json saying when each arrived and whether it is unread). The inbox source and a
// message's body are read from the book, so the mail is still there when the folder is moved,
// emptied or gone, and it is sealed with the book.
//   folder   the Maildir (a folder with cur and new), or null when there is none to read
//   store    the book's kept files under mail/ (librorum-file.cjs within)
//   consume  true: a message taken into the book is removed from the folder, which is then only
//            a drop box (for a folder a connector of the user's writes for Adam alone)
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const LARGEST = 10 * 1024 * 1024;
const INDEX = 'index.json';
const fileOf = (id) => id + '.eml';

// A message's header fields, unfolded, from its first bytes.
function headerOf(bytes) {
  const header = bytes.subarray(0, 32768).toString('utf8').split(/\r?\n\r?\n/, 1)[0].replace(/\r?\n[ \t]+/g, ' ');
  return (name) => header.match(new RegExp('^' + name + ':\\s*(.*)$', 'im'))?.[1]?.trim();
}
const bodyOf = (bytes) => bytes.toString('utf8').split(/\r?\n\r?\n/).slice(1).join('\n\n');

function createMailbox({ folder = null, store, consume = false }) {
  let index = null;            // id -> { receivedAt, unread, hash }
  const rows = new Map();      // id -> the entry the source shows
  const row = (id, bytes) => {
    const get = headerOf(bytes);
    const kept = index[id];
    return { id, subject: get('subject') || '', sender: get('from') || 'Unknown', unread: kept.unread, receivedAt: kept.receivedAt,
      body: { kind: 'mail.body', id, revision: kept.hash } };
  };
  const load = () => {
    if (index) return;
    try { index = JSON.parse(store.read(INDEX).toString('utf8')); } catch { index = {}; }
    for (const id of Object.keys(index)) {
      try { rows.set(id, row(id, store.read(fileOf(id)))); } catch { delete index[id]; }
    }
  };
  // Take what is in the folder into the book. Returns whether the book changed.
  async function take(signal) {
    let changed = false;
    for (const directory of ['new', 'cur']) {
      let items;
      try { items = await fs.readdir(path.join(folder, directory), { withFileTypes: true }); } catch { continue; }
      for (const item of items) {
        if (!item.isFile()) continue;
        signal?.throwIfAborted();
        const file = path.join(folder, directory, item.name);
        // "name:2,flags"; where a colon cannot be in a file name (Windows) mail programs write ';' or '!'.
        const [name, flags] = item.name.split(/[:;!]2,/);
        const id = crypto.createHash('sha256').update(name).digest('hex');
        const unread = !flags?.includes('S');
        if (!index[id]) {
          const stat = await fs.stat(file);
          if (stat.size > LARGEST) continue;
          const bytes = await fs.readFile(file);
          store.write(fileOf(id), bytes);
          index[id] = { receivedAt: new Date(stat.mtimeMs).toISOString(), unread, hash: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16) };
          rows.set(id, row(id, bytes));
          changed = true;
        } else if (index[id].unread !== unread) {
          // Read elsewhere (another mail program moved it to cur and marked it seen).
          index[id].unread = unread;
          rows.get(id).unread = unread;
          changed = true;
        }
        if (consume) await fs.rm(file, { force: true });
      }
    }
    return changed;
  }
  return {
    async readMail({ signal } = {}) {
      load();
      if (folder && await take(signal)) store.write(INDEX, JSON.stringify(index));
      return [...rows.values()].map((entry) => ({ ...entry })).sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : a.receivedAt > b.receivedAt ? -1 : 0));
    },
    async readMailBody(ref) {
      load();
      if (!index[ref.id] || index[ref.id].hash !== ref.revision) throw Error('Mail revision unavailable');
      return bodyOf(store.read(fileOf(ref.id)));
    },
    // How many messages the book holds.
    count() { load(); return rows.size; },
  };
}

module.exports = { createMailbox };
