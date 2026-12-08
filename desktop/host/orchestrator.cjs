// The coordinator's inbox and worker receipts belong to the book. Each batch has a
// fixed end until its decision succeeds, including when more speech arrives during a retry.
function createOrchestrationStore(db, redact = text => text) {
  db.exec(`CREATE TABLE IF NOT EXISTS orchestration_calls (
      id TEXT PRIMARY KEY, temporary INTEGER NOT NULL DEFAULT 0, acknowledged INTEGER NOT NULL DEFAULT 0, pending INTEGER, decision TEXT);
    CREATE TABLE IF NOT EXISTS orchestration_events (
      seq INTEGER PRIMARY KEY, call TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, source TEXT,
      UNIQUE(call, source));
    CREATE INDEX IF NOT EXISTS orchestration_inbox ON orchestration_events(call, seq);
    CREATE TABLE IF NOT EXISTS orchestration_workers (
      id TEXT PRIMARY KEY, call TEXT NOT NULL, body TEXT NOT NULL);`);
  const events = (id, after, limit) => db.prepare('SELECT seq,kind,text FROM orchestration_events WHERE call=? AND seq>? ORDER BY seq LIMIT ?').all(id, after, limit);
  const state = id => db.prepare('SELECT * FROM orchestration_calls WHERE id=?').get(id);
  // Unremembered calls keep an operational inbox only while attached. On an
  // unclean exit the next book open removes it before the book is used again.
  for (const table of ['orchestration_events', 'orchestration_workers']) {
    db.exec('DELETE FROM ' + table + ' WHERE call IN (SELECT id FROM orchestration_calls WHERE temporary=1)');
  }
  db.exec('DELETE FROM orchestration_calls WHERE temporary=1');
  const open = (id, temporary = false) => {
    db.prepare('INSERT OR IGNORE INTO orchestration_calls(id,temporary) VALUES (?,?)').run(id, Number(temporary));
    return {
      append(kind, text, source = null) {
        if (!state(id)) return;
        const value = redact(String(text));
        // Bound the size of one decision without truncating an utterance, including Unicode.
        const chunks = value.match(/[\s\S]{1,1400}/gu) ?? [];
        db.exec('SAVEPOINT coordinator_append');
        try {
          chunks.forEach((chunk, index) => db.prepare('INSERT OR IGNORE INTO orchestration_events(call,kind,text,source) VALUES(?,?,?,?)')
            .run(id, kind, chunk, source == null ? null : source + '/' + index));
          db.exec('RELEASE coordinator_append');
        } catch (error) { db.exec('ROLLBACK TO coordinator_append'); db.exec('RELEASE coordinator_append'); throw error; }
      },
      read: (after = 0, limit = 8) => events(id, after, limit),
      next() {
        const { acknowledged, pending, decision } = state(id);
        const rows = events(id, acknowledged, 8);
        if (!rows.length) return null;
        const end = pending ?? rows.at(-1).seq;
        if (!pending) db.prepare('UPDATE orchestration_calls SET pending=? WHERE id=?').run(end, id);
        return { end, previous: decision, entries: rows.filter(row => row.seq <= end) };
      },
      acknowledge(end, decision) {
        return db.prepare('UPDATE orchestration_calls SET acknowledged=?,pending=NULL,decision=? WHERE id=? AND pending=?')
          .run(end, redact(String(decision)).slice(-3000), id, end).changes === 1;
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
        for (const table of ['orchestration_events', 'orchestration_workers']) db.prepare('DELETE FROM ' + table + ' WHERE call=?').run(id);
        db.prepare('DELETE FROM orchestration_calls WHERE id=?').run(id);
      },
    };
  };
  return { open };
}
module.exports = { createOrchestrationStore };
