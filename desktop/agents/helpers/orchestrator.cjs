// The call's helper inbox and worker receipts belong to the book. A coordinator batch has a
// fixed end until its decision succeeds, including when more speech arrives during a retry.
// The most events one turn is given: the queue whole, within what a turn can hold.
const QUEUE = 200;
// What starts a turn of the coordinator: something asked of it (the user, a handoff), a
// worker's end, the voice having promised something nobody has (promised), or a note from Adam
// (note: an ADAM_ note, call-roles.cjs NOTES). What the voice said, a worker's progress, what the
// user said that asks for nothing (heard: the request filter's NO) and what was put on the page
// (page: an ADAM_PAGE note) wait in the queue and are read with the next.
const WAKES = new Set(['user', 'handoff', 'worker', 'promised', 'note']);
// What starts no session of a Mitosis call and is read by the next one.
const WAITS = ['voice', 'page'];
function createOrchestrationStore(db, redact = text => text) {
  db.exec(`CREATE TABLE IF NOT EXISTS orchestration_calls (
      id TEXT PRIMARY KEY, temporary INTEGER NOT NULL DEFAULT 0, acknowledged INTEGER NOT NULL DEFAULT 0, pending INTEGER, decision TEXT);
    CREATE TABLE IF NOT EXISTS orchestration_events (
      seq INTEGER PRIMARY KEY, call TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, source TEXT,
      UNIQUE(call, source));
    CREATE INDEX IF NOT EXISTS orchestration_inbox ON orchestration_events(call, seq);
    CREATE TABLE IF NOT EXISTS orchestration_claims (
      call TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, turn TEXT NOT NULL, state TEXT NOT NULL,
      run TEXT, outcome TEXT, PRIMARY KEY(call,last));
    CREATE TABLE IF NOT EXISTS orchestration_workers (
      id TEXT PRIMARY KEY, call TEXT NOT NULL, body TEXT NOT NULL);`);
  const events = (id, after, limit) => db.prepare('SELECT seq,kind,text FROM orchestration_events WHERE call=? AND seq>? ORDER BY seq LIMIT ?').all(id, after, limit);
  const state = id => db.prepare('SELECT * FROM orchestration_calls WHERE id=?').get(id);
  // Unremembered calls keep an operational inbox only while attached. On an
  // unclean exit the next book open removes it before the book is used again.
  for (const table of ['orchestration_events', 'orchestration_workers', 'orchestration_claims']) {
    db.exec('DELETE FROM ' + table + ' WHERE call IN (SELECT id FROM orchestration_calls WHERE temporary=1)');
  }
  db.exec('DELETE FROM orchestration_calls WHERE temporary=1');
  db.prepare("UPDATE orchestration_claims SET state='interrupted' WHERE state='running'").run();
  const open = (id, temporary = false) => {
    db.prepare('INSERT OR IGNORE INTO orchestration_calls(id,temporary) VALUES (?,?)').run(id, Number(temporary));
    return {
      append(kind, text, source = null, { whole = false } = {}) {
        if (!state(id)) return;
        const value = redact(String(text));
        // Bound the size of one decision without truncating an utterance, including Unicode.
        const chunks = whole ? [value] : value.match(/[\s\S]{1,1400}/gu) ?? [];
        db.exec('SAVEPOINT coordinator_append');
        try {
          chunks.forEach((chunk, index) => db.prepare('INSERT OR IGNORE INTO orchestration_events(call,kind,text,source) VALUES(?,?,?,?)')
            .run(id, kind, chunk, source == null ? null : source + '/' + index));
          db.exec('RELEASE coordinator_append');
        } catch (error) { db.exec('ROLLBACK TO coordinator_append'); db.exec('RELEASE coordinator_append'); throw error; }
      },
      // An event that waited under one kind becomes another where it stands (what was heard
      // turns out to be a request): true when no turn has been given it yet.
      promote(source, kind) {
        if (source == null || !state(id)) return false;
        const { acknowledged, pending } = state(id);
        return db.prepare("UPDATE orchestration_events SET kind=? WHERE call=? AND seq>? AND substr(source,1,?)=?")
          .run(kind, id, pending ?? acknowledged, String(source).length + 1, source + '/').changes > 0;
      },
      read: (after = 0, limit = 8) => events(id, after, limit),
      next() {
        const { acknowledged, pending, decision } = state(id);
        // The whole queue: everything that arrived since the last turn is that turn's.
        const rows = events(id, acknowledged, QUEUE);
        if (!rows.length) return null;
        if (!pending && !rows.some(row => WAKES.has(row.kind))) return null;
        const end = pending ?? rows.at(-1).seq;
        if (!pending) db.prepare('UPDATE orchestration_calls SET pending=? WHERE id=?').run(end, id);
        return { end, previous: decision, entries: rows.filter(row => row.seq <= end) };
      },
      acknowledge(end, decision) {
        return db.prepare('UPDATE orchestration_calls SET acknowledged=?,pending=NULL,decision=? WHERE id=? AND pending=?')
          .run(end, redact(String(decision)).slice(-3000), id, end).changes === 1;
      },
      // Parallel helpers claim at dispatch. The role's cursor moves before a second
      // slot can claim, independently of the order in which the runs finish.
      claim(turn) {
        db.exec('SAVEPOINT helper_claim');
        try {
          const { acknowledged } = state(id);
          const wake = db.prepare('SELECT 1 FROM orchestration_events WHERE call=? AND seq>? AND kind NOT IN (' + WAITS.map(() => '?').join() + ') LIMIT 1').get(id, acknowledged, ...WAITS);
          if (!wake) { db.exec('RELEASE helper_claim'); return null; }
          const rows = db.prepare('SELECT seq,kind,text,source FROM orchestration_events WHERE call=? AND seq>? ORDER BY seq LIMIT 9').all(id, acknowledged);
          let bytes = 0;
          const entries = [];
          for (const row of rows) {
            bytes += Buffer.byteLength(row.text) + 128;
            if (entries.length && (entries.length === 8 || bytes > 12000)) {
              if (row.kind === 'handoff' && entries.length > 1 && entries.at(-1).kind === 'user') entries.pop();
              break;
            }
            entries.push(row);
          }
          const end = entries.at(-1).seq;
          db.prepare("INSERT INTO orchestration_claims(call,first,last,turn,state) VALUES(?,?,?,?,'running')").run(id, entries[0].seq, end, turn);
          db.prepare('UPDATE orchestration_calls SET acknowledged=? WHERE id=?').run(end, id);
          db.exec('RELEASE helper_claim');
          return entries;
        } catch (error) { db.exec('ROLLBACK TO helper_claim'); db.exec('RELEASE helper_claim'); throw error; }
      },
      updateClaim(end, turn, run, status, outcome = '') {
        db.prepare('UPDATE orchestration_claims SET turn=?,run=?,state=?,outcome=? WHERE call=? AND last=?')
          .run(turn, run ?? null, status, redact(String(outcome)), id, end);
      },
      worker(workerId) {
        const row = db.prepare('SELECT body FROM orchestration_workers WHERE call=? AND id=?').get(id, workerId);
        return row ? JSON.parse(row.body) : null;
      },
      workers: () => db.prepare('SELECT body FROM orchestration_workers WHERE call=? ORDER BY rowid').all(id).map(row => JSON.parse(row.body)),
      saveWorker(entry) {
        if (!state(id)) return;
        db.prepare('INSERT INTO orchestration_workers(id,call,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body')
          .run(entry.id, id, JSON.stringify(entry, (_, value) => typeof value === 'string' ? redact(value) : value));
      },
      forget() {
        for (const table of ['orchestration_events', 'orchestration_workers', 'orchestration_claims']) db.prepare('DELETE FROM ' + table + ' WHERE call=?').run(id);
        db.prepare('DELETE FROM orchestration_calls WHERE id=?').run(id);
      },
    };
  };
  return { open };
}
module.exports = { createOrchestrationStore };
