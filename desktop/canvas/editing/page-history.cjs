// What each change to the document took away and put in its place, kept in the book. A save
// replaces the chapter's pages whole, so without this nothing holds what a page said before: a
// session that erased a chapter to rewrite it left no way back to the old text (a call of
// 2026-12-08, where it was pieced together from the run log by luck).
//
// One row per save that changed the text: when, whose change it was (the user's own hand, the
// voice, a session by its run id, an outside client, a widget, the host), the chapter, and two
// texts as Markdown that canvas.write reads back: `was`, the blocks the change removed and the
// changed blocks as they were, and `became`, the blocks it added and the changed blocks as they
// are. Blocks that only moved are not a change. Typing in one block is one row, not one a pause.
//
// createPageHistory({ db, markdown(block), now, limit }) -> { record({ before, after, by, revision }),
//   search({ text, limit }), get(id), count() }
// db: the book's database. The table is page_changes (LIBRORUM-FORMAT.md).
const MOST = 4000;          // rows kept; the oldest go first
const TEXT = 400_000;       // characters of one side of one change
const TYPING_MS = 5 * 60_000;

const words = (text) => String(text ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

function createPageHistory({ db, markdown, now = () => Date.now(), limit = MOST }) {
  db.exec(`CREATE TABLE IF NOT EXISTS page_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, revision INTEGER NOT NULL,
    by TEXT NOT NULL, run TEXT, chapter_id TEXT, chapter TEXT NOT NULL, summary TEXT NOT NULL, was TEXT NOT NULL, became TEXT NOT NULL)`);
  const insert = db.prepare('INSERT INTO page_changes (at, revision, by, run, chapter_id, chapter, summary, was, became) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const extend = db.prepare('UPDATE page_changes SET at = ?, revision = ?, became = ? WHERE id = ?');
  const blocksOf = (doc) => (doc?.pages ?? []).flatMap((page) => page.blocks ?? []);
  const text = (block) => { try { return String(markdown(block) ?? ''); } catch { return ''; } };
  const join = (parts) => parts.filter((part) => part.trim()).join('\n\n').slice(0, TEXT);
  // The last row, while it is one block being typed in by the same hand.
  let typing = null;
  let since = 0;

  function record({ before, after, by = { kind: 'host' }, revision = 0 }) {
    const was = new Map(blocksOf(before).map((block) => [block.id, block]));
    const is = new Map(blocksOf(after).map((block) => [block.id, block]));
    const removed = [...was.values()].filter((block) => !is.has(block.id));
    const added = [...is.values()].filter((block) => !was.has(block.id));
    const changed = [...is.values()].filter((block) => was.has(block.id) && text(was.get(block.id)) !== text(block));
    // An empty block coming or going says nothing.
    const gone = join([...removed.map(text), ...changed.map((block) => text(was.get(block.id)))]);
    const came = join([...added.map(text), ...changed.map(text)]);
    if (!gone && !came) return null;
    const chapter = (before?.chapters ?? after?.chapters ?? []).find((one) => one.current) ?? null;
    const at = new Date(now()).toISOString();
    const who = String(by?.kind ?? 'host'), run = typeof by?.runId === 'string' ? by.runId : null;
    const only = !removed.length && !added.length && changed.length === 1 ? changed[0].id : null;
    if (only && typing && typing.block === only && typing.who === who && typing.run === run && now() - typing.at < TYPING_MS) {
      extend.run(at, revision, came, typing.id);
      typing.at = now();
      return typing.id;
    }
    const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
    const summary = [removed.length && 'removed ' + count(removed.length, 'block'), changed.length && 'changed ' + count(changed.length, 'block'), added.length && 'added ' + count(added.length, 'block')].filter(Boolean).join(', ');
    const id = Number(insert.run(at, revision, who, run, chapter?.id ?? after?.chapterId ?? before?.chapterId ?? null, String(chapter?.title ?? ''), summary, gone, came).lastInsertRowid);
    typing = only ? { id, block: only, who, run, at: now() } : null;
    if (++since >= 50) {
      since = 0;
      db.prepare('DELETE FROM page_changes WHERE id <= (SELECT MAX(id) FROM page_changes) - ?').run(limit);
    }
    return id;
  }

  const shape = (row) => ({ id: 'change-' + row.id, at: row.at, revision: row.revision, by: row.by, ...(row.run ? { session: row.run } : {}), chapter: row.chapter, summary: row.summary });
  // The words' surroundings in a text, for a list of hits.
  const around = (whole, sought, most = 240) => {
    const flat = String(whole).replace(/\s+/g, ' ');
    const at = sought.length ? Math.max(0, flat.toLowerCase().indexOf(sought[0]) - 60) : 0;
    return (at ? '…' : '') + flat.slice(at, at + most) + (flat.length > at + most ? '…' : '');
  };
  // Newest first. text: words that must all occur in what the change removed or put in (any case);
  // none lists the latest changes.
  function search({ text: sought = '', limit: most = 10 } = {}) {
    const need = words(sought);
    const out = [];
    // Read one at a time and no further than the hits asked for: a change holds whole blocks,
    // and all at once they were all in memory for every search. Every change kept is looked at:
    // with the latest 2,000 only, an older one still kept was never found.
    for (const row of db.prepare('SELECT * FROM page_changes ORDER BY id DESC').iterate()) {
      const hay = (row.was + '\n' + row.became).toLowerCase();
      if (!need.every((word) => hay.includes(word))) continue;
      const inWas = need.length && need.every((word) => row.was.toLowerCase().includes(word));
      out.push({ ...shape(row), ...(row.was ? { was: around(row.was, inWas ? need : []) } : {}), ...(row.became ? { became: around(row.became, inWas ? [] : need) } : {}),
        chars: { was: row.was.length, became: row.became.length } });
      if (out.length >= Math.max(1, Math.min(most, 50))) break;
    }
    return out;
  }
  // One change in full: both texts whole.
  function get(id) {
    const row = db.prepare('SELECT * FROM page_changes WHERE id = ?').get(Number(String(id).replace(/^change-/, '')));
    return row ? { ...shape(row), was: row.was, became: row.became } : null;
  }
  return { record, search, get, count: () => db.prepare('SELECT COUNT(*) AS n FROM page_changes').get().n };
}

module.exports = { createPageHistory };
