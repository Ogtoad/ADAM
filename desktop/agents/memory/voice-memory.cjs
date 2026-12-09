// What the voice assistant remembers in a workspace, kept in the workspace's own database so it
// outlasts a call and a restart. Two things: the conversation (what was said and what the
// helper did), and notes the helper chose to keep. At the start of a call the helper is briefed
// from both, and the speaking model is given the most recent turns. It also keeps the book's
// record of the helper thread the last call used, so a call that continues it can resume it.
const { randomUUID } = require('node:crypto');

const ROLES = ['user', 'assistant', 'action'];
// How many events of calls are kept (voice_events).
const EVENTS = 20000;
const LIMITS = { turns: 3000, turnChars: 4000, notes: 100, noteChars: 600, briefingTurns: 30, briefingTurnChars: 320, briefingChars: 6000, results: 20 };
// The recap leaves this much of the briefing to the workspace snapshot, whatever the snapshot's
// own length, so the same history always gives the same recap.
const SNAPSHOT_CHARS = 1500;
const WHO = { user: 'User', assistant: 'You said', action: 'You did' };

// helperDoc: the book's document for the helper thread record ({ read, write }); read throws
// when there is none.
function createVoiceMemory({ db, redact = (text) => text, now = () => new Date(), helperDoc = null }) {
  db.exec(`CREATE TABLE IF NOT EXISTS voice_turns (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, call TEXT, role TEXT NOT NULL, text TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS voice_notes (id TEXT PRIMARY KEY, text TEXT NOT NULL, at TEXT NOT NULL, updated TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS voice_calls (call TEXT PRIMARY KEY, at TEXT NOT NULL, tools TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS voice_events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, call TEXT, source TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL)`);
  const insertEvent = db.prepare('INSERT INTO voice_events (at, call, source, type, detail) VALUES (?, ?, ?, ?, ?)');
  let eventsSince = 0;
  const insert = db.prepare('INSERT INTO voice_turns (at, call, role, text) VALUES (?, ?, ?, ?)');
  const count = () => db.prepare('SELECT COUNT(*) AS n, MIN(at) AS since FROM voice_turns').get();
  const lastTurns = (limit) => db.prepare('SELECT at, call, role, text FROM voice_turns ORDER BY id DESC LIMIT ?').all(limit).reverse();
  const notes = () => db.prepare('SELECT id, text, at, updated FROM voice_notes ORDER BY at').all();
  const helperThread = () => {
    if (!helperDoc) return null;
    try { return helperDoc.read() ?? null; } catch { return null; }
  };
  const saveHelperThread = (record) => { if (helperDoc) helperDoc.write(record ?? null); };

  return {
    // One thing said or done in a call. Stored values from the Secrets Wallet are masked first.
    record({ call = null, role, text }) {
      const clean = redact(String(text ?? '').trim()).slice(0, LIMITS.turnChars);
      if (!ROLES.includes(role) || !clean) return false;
      insert.run(now().toISOString(), call, role, clean);
      const { n } = count();
      if (n > LIMITS.turns + 200) db.prepare('DELETE FROM voice_turns WHERE id IN (SELECT id FROM voice_turns ORDER BY id LIMIT ?)').run(n - LIMITS.turns);
      return true;
    },
    // One event of a call as its session sent it, for whoever asks afterwards what happened on
    // it: source is the channel it came on ('sideband': through the call's module or app-server;
    // 'page': the page's own data channel, unparsed; 'adam': what Adam did with it). Not read by
    // any model. The oldest are dropped past EVENTS.
    event({ call = null, source, type, detail = '' }) {
      if (typeof source !== 'string' || typeof type !== 'string' || !source || !type) return false;
      insertEvent.run(now().toISOString(), call, source.slice(0, 40), type.slice(0, 120), redact(String(detail ?? '')).slice(0, 600));
      if (++eventsSince >= 500) { eventsSince = 0; db.prepare('DELETE FROM voice_events WHERE id <= (SELECT MAX(id) FROM voice_events) - ?').run(EVENTS); }
      return true;
    },
    // The tools a call started with, by name: the transcript says which tools were used, this
    // says which were there, so a later call can tell what was added or removed.
    recordCall({ call, tools = [] }) {
      if (typeof call !== 'string' || !call) return false;
      const names = [...new Set(tools.filter((name) => typeof name === 'string' && name))].sort();
      db.prepare('INSERT OR REPLACE INTO voice_calls (call, at, tools) VALUES (?, ?, ?)').run(call, now().toISOString(), JSON.stringify(names));
      const n = db.prepare('SELECT COUNT(*) AS n FROM voice_calls').get().n;
      if (n > 200) db.prepare('DELETE FROM voice_calls WHERE call IN (SELECT call FROM voice_calls ORDER BY at LIMIT ?)').run(n - 200);
      return true;
    },
    // The latest call's tools against the call before it, and when the set last changed.
    tools() {
      const calls = db.prepare('SELECT call, at, tools FROM voice_calls ORDER BY at DESC, rowid DESC LIMIT 200').all().map((row) => ({ call: row.call, at: row.at, tools: JSON.parse(row.tools) }));
      if (!calls.length) return { recorded: 0, note: 'No call has been recorded with its tools yet; tool lists are kept from now on.' };
      const [current, previous] = calls;
      const differs = (a, b) => a.length !== b.length || a.some((name, i) => name !== b[i]);
      const changedAt = calls.find((entry, i) => calls[i + 1] && differs(entry.tools, calls[i + 1].tools));
      const older = changedAt && calls[calls.indexOf(changedAt) + 1];
      const diff = (from, to) => ({ added: to.filter((name) => !from.includes(name)), removed: from.filter((name) => !to.includes(name)) });
      return {
        recorded: calls.length, current: { at: current.at, count: current.tools.length, tools: current.tools },
        ...(previous ? { sincePreviousCall: { previousAt: previous.at, ...diff(previous.tools, current.tools) } } : { note: 'This is the first call recorded with its tools: there is nothing earlier to compare with.' }),
        ...(changedAt ? { lastChange: { at: changedAt.at, ...diff(older.tools, changedAt.tools) } } : previous ? { lastChange: null } : {}),
      };
    },
    // The most recent spoken turns, oldest first, for the speaking model.
    seed(maxItems = 6, maxChars = 800) {
      return db.prepare("SELECT role, text FROM voice_turns WHERE role IN ('user','assistant') ORDER BY id DESC LIMIT ?").all(maxItems).reverse()
        .map(({ role, text }) => ({ role, text: Array.from(text).slice(0, maxChars).join('') }));
    },
    remember({ text, id }) {
      const clean = redact(String(text ?? '').trim());
      if (!clean) throw Error('memory.remember: say what to remember');
      if (clean.length > LIMITS.noteChars) throw Error('memory.remember: keep a note under ' + LIMITS.noteChars + ' characters; split it if needed');
      const at = now().toISOString();
      if (id) {
        if (!db.prepare('UPDATE voice_notes SET text=?, updated=? WHERE id=?').run(clean, at, id).changes) throw Error('Unknown note ' + id + '. Use memory.recall to list notes.');
        return { id, text: clean, updated: at };
      }
      if (notes().length >= LIMITS.notes) throw Error('memory.remember: the workspace already has ' + LIMITS.notes + ' notes; forget or replace one');
      const noteId = randomUUID().slice(0, 8);
      db.prepare('INSERT INTO voice_notes VALUES (?, ?, ?, ?)').run(noteId, clean, at, at);
      return { id: noteId, text: clean, updated: at };
    },
    forget(id) {
      if (!db.prepare('DELETE FROM voice_notes WHERE id=?').run(id).changes) throw Error('Unknown note ' + id + '. Use memory.recall to list notes.');
      return { forgotten: id };
    },
    // Notes and earlier conversation; with a query, only what contains all its words.
    *searchable() {
      for (const note of notes()) yield { ...note, kind: 'note' };
      for (const turn of db.prepare('SELECT id, at, call, role, text FROM voice_turns ORDER BY id DESC').iterate()) yield { ...turn, kind: 'turn' };
    },
    readRecord(kind, id) {
      return kind === 'note' ? db.prepare('SELECT id, at, text FROM voice_notes WHERE id = ?').get(id) :
        db.prepare('SELECT id, at, call, role, text FROM voice_turns WHERE id = ?').get(id);
    },
    recall({ query, limit = LIMITS.results } = {}) {
      const max = Math.max(1, Math.min(limit, 100));
      const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const has = (text) => words.every((word) => text.toLowerCase().includes(word));
      const allNotes = notes();
      if (!words.length) return { notes: allNotes, conversation: lastTurns(max), stored: count().n };
      const found = [];
      for (const turn of db.prepare('SELECT at, call, role, text FROM voice_turns ORDER BY id DESC').iterate()) {
        if (has(turn.text)) found.push(turn);
        if (found.length === max) break;
      }
      found.reverse();
      return { notes: allNotes.filter((note) => has(note.text)), conversation: found, stored: count().n };
    },
    // What the helper is told when a call starts, in two parts that always come in this order
    // after its stable instructions. recap: the notes and the most recent conversation, the same
    // text on two starts with nothing new in between (no clock, no workspace state in it).
    // snapshot: the workspace as it is now, from the snapshot lines given. Together within chars.
    briefing({ snapshot = [], turns: wanted = LIMITS.briefingTurns, chars = LIMITS.briefingChars } = {}) {
      const kept = notes();
      const turns = wanted > 0 ? lastTurns(wanted) : [];
      const parts = [];
      if (kept.length) parts.push('Notes you saved:\n' + kept.map((note) => '- [' + note.id + '] ' + note.text).join('\n'));
      if (turns.length) {
        // One date line per day, then the time of each turn: lean, and still says when.
        const render = (list) => {
          let day = '';
          return list.flatMap((turn) => {
            const line = turn.at.slice(11, 16) + ' ' + WHO[turn.role] + ': ' + (turn.text.length > LIMITS.briefingTurnChars ? turn.text.slice(0, LIMITS.briefingTurnChars) + '…' : turn.text);
            if (turn.at.slice(0, 10) === day) return [line];
            day = turn.at.slice(0, 10);
            return [day, line];
          }).join('\n');
        };
        // Keep the newest when the whole thing is too long.
        let shown = turns;
        while (shown.length > 4 && render(shown).length > Math.max(500, chars - SNAPSHOT_CHARS)) shown = shown.slice(1);
        parts.push('The most recent conversation from earlier calls, oldest first (dates and times are UTC):\n' + render(shown));
      }
      const recap = parts.length
        ? ('Your memory of this workspace from earlier calls (background, not a new request):\n\n' + parts.join('\n\n')).slice(0, Math.max(500, chars - SNAPSHOT_CHARS))
        : '';
      const view = snapshot.length ? ('The workspace right now:\n' + snapshot.map((line) => '- ' + line).join('\n')).slice(0, Math.min(SNAPSHOT_CHARS, chars - recap.length)) : '';
      return { recap, snapshot: view };
    },
    // The helper thread the last call used: { threadId, fingerprint, created, lastActive, ended,
    // discard? }, or null. Kept in the book, so another book has its own.
    helperThread,
    saveHelperThread,
    summary({ includeConversation = false, before } = {}) {
      const result = { notes: notes(), turns: count().n, since: count().since, capacity: { turns: LIMITS.turns, turnChars: LIMITS.turnChars, notes: LIMITS.notes, noteChars: LIMITS.noteChars } };
      if (includeConversation) {
        const rows = db.prepare('SELECT id, at, role, text FROM voice_turns WHERE id < ? ORDER BY id DESC LIMIT 101').all(before ?? Number.MAX_SAFE_INTEGER);
        const page = rows.slice(0, 100).reverse();
        result.conversation = page;
        if (rows.length > 100) result.before = page[0].id;
      }
      return result;
    },
    clear(what = 'history') {
      if (!['history', 'notes', 'all'].includes(what)) throw Error('memory.clear: what is history, notes or all');
      if (what !== 'notes') db.exec('DELETE FROM voice_turns; DELETE FROM voice_calls; DELETE FROM voice_events');
      if (what !== 'history') db.exec('DELETE FROM voice_notes');
      // The helper thread holds the conversation too: the next call starts a fresh one, and the
      // old one is deleted from the Codex profile then.
      const thread = helperThread();
      if (thread?.threadId) saveHelperThread({ ...thread, discard: true });
      return { cleared: what };
    },
  };
}

function registerVoiceMemory({ add, memory }) {
  const str = { type: 'string' }, int = { type: 'integer' };
  add('memory.remember', { text: { type: 'string', maxLength: 2000 }, id: str }, ['text'], (args) => memory.remember(args),
    'Keep a note about this workspace or its user for future calls: a preference, a name, a decision, what is being worked on. One fact per note, in a full sentence. Give id to replace an existing note. Notes are shown to you at the start of every call and the user can see and remove them.');
  add('memory.recall', { query: str, limit: int }, [], (args) => memory.recall(args),
    'Look into your memory of this workspace: your notes and the conversation from earlier calls. With query, only what contains all its words; without, the notes and the latest conversation.');
  add('memory.tools', {}, [], () => memory.tools(),
    'The tools you have in this call, by name, and what changed: against the previous call (added, removed) and when the set last changed. Use it when the user asks whether your tools or toolchain were updated.');
  add('memory.forget', { id: str }, ['id'], ({ id }) => memory.forget(id), 'Remove one of your notes by id, when it is wrong or the user asks you to forget it.');
  add('memory.summary', { includeConversation: { type: 'boolean' }, before: int }, [], args => memory.summary(args), 'What the voice assistant has stored. For the user only.');
  add('memory.clear', { what: { type: 'string', enum: ['history', 'notes', 'all'] } }, [], ({ what }) => memory.clear(what), 'Clear stored conversation, notes or both. For the user only.');
}

module.exports = { createVoiceMemory, registerVoiceMemory, LIMITS };
