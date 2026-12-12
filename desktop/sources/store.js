// The live-sources store: a journal of events (live_events), the current entries of every source
// (live_entries), the batches already applied (live_batches, so a repeated batch id is answered
// instead of applied twice), and content that entries refer to by { kind, id } (live_content, for
// example a file's diff). It lives in the book's own database, so it must stay bounded.
//
// Retention (RETENTION below; prune()): the store is pruned when it opens and then every
// RETENTION.everyMs, each time in one transaction:
//   - events older than RETENTION.eventAgeMs go, and the oldest beyond RETENTION.eventRows; the
//     newest event always stays (positions are never reused) and nothing a connected subscriber
//     has yet to be sent is removed. A cursor that points before the oldest kept event resumes
//     with a reset (a fresh snapshot), as any cursor the store cannot honour does.
//   - a batch record goes with the events of its time: repeating a batch id that old applies it anew.
//   - content goes once no current entry and no kept event refers to it; if what is left exceeds
//     RETENTION.contentBytes, the oldest that no current entry refers to goes too (an old event
//     may then name content that is gone, which resolves to nothing).
// Current entries are never pruned: they are the sources' present state, replaced as it changes.
const { DatabaseSync } = require('node:sqlite');
const { randomBytes, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { detached } = require('../runtime/cancel.cjs');

const RETENTION = Object.freeze({
  eventAgeMs: 14 * 24 * 3600_000,   // recent() (changes.search) and resumed cursors reach this far back
  eventRows: 50_000,
  contentBytes: 64 * 1024 * 1024,
  everyMs: 10 * 60_000,
});
const sourceChange = 'source.entry.changed';
const sourceStatus = 'source.status.changed';
const { id, record, requireThat, scope, within, encode } = require('./validation');
const { BookSignals } = require('./signals');

function same(left, right) {
  return isDeepStrictEqual(left, right);
}

class LiveSources extends BookSignals {
  // database: a file name, or an open database (a book's) that stays open when the store closes.
  // retention: RETENTION, or other limits in its shape (tests); now: the clock pruning goes by.
  constructor(database, { authorize = () => false, validateTarget = () => false, retention = RETENTION, now = Date.now } = {}) {
    super();
    requireThat(Object.keys(RETENTION).every((key) => Number.isSafeInteger(retention?.[key]) && retention[key] > 0) &&
      retention.everyMs <= 2 ** 31 - 1, 'Invalid retention limits');
    this.retention = retention;
    this.now = now;
    this.authorize = authorize;
    this.validateTarget = validateTarget;
    this.ownsDb = typeof database === 'string';
    this.db = this.ownsDb ? new DatabaseSync(database) : database;
    if (this.ownsDb) this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS live_events (
        position INTEGER PRIMARY KEY, event_id TEXT NOT NULL UNIQUE, event TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS live_entries (
        source_id TEXT NOT NULL, entry_id TEXT NOT NULL, entry TEXT NOT NULL,
        PRIMARY KEY(source_id, entry_id)
      );
      CREATE TABLE IF NOT EXISTS live_batches (
        source_id TEXT NOT NULL, batch_id TEXT NOT NULL, input TEXT NOT NULL, position INTEGER NOT NULL,
        PRIMARY KEY(source_id,batch_id)
      );
      CREATE TABLE IF NOT EXISTS live_source_meta (
        source_id TEXT PRIMARY KEY, registration TEXT NOT NULL, status TEXT
      );
      CREATE TABLE IF NOT EXISTS live_keys (id INTEGER PRIMARY KEY, secret TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS live_content (
        workspace_id TEXT NOT NULL, kind TEXT NOT NULL, ref_id TEXT NOT NULL, content TEXT NOT NULL,
        PRIMARY KEY(workspace_id, kind, ref_id)
      );
    `);
    this.db.prepare('INSERT OR IGNORE INTO live_keys VALUES (1, ?)').run(randomBytes(32).toString('hex'));
    this.secret = Buffer.from(this.db.prepare('SELECT secret FROM live_keys WHERE id=1').get().secret, 'hex');
    this.sources = new Map();
    this.closed = false;
    this.prune();
    this.pruning = setInterval(() => {
      // The book's database can close before its store is told; the next open prunes again.
      try { this.prune(); } catch {}
    }, retention.everyMs);
    this.pruning.unref();
  }

  // Keeps the store within its retention limits (the file header says what goes), in one
  // transaction. Answers what was removed.
  prune() {
    if (this.closed) return { events: 0, batches: 0, content: 0 };
    const { eventAgeMs, eventRows, contentBytes } = this.retention;
    return this.transaction(() => {
      const newest = this.position();
      const aged = this.db.prepare("SELECT COALESCE(MAX(position),0) AS position FROM live_events WHERE json_extract(event,'$.utcTime') < ?")
        .get(new Date(this.now() - eventAgeMs).toISOString()).position;
      const waiting = Math.min(newest, ...[...this.subscribers].map((sub) => sub.position));
      const cutoff = Math.min(Math.max(aged, newest - eventRows), newest - 1, waiting);
      const events = cutoff > 0 ? Number(this.db.prepare('DELETE FROM live_events WHERE position<=?').run(cutoff).changes) : 0;
      const batches = cutoff > 0 ? Number(this.db.prepare('DELETE FROM live_batches WHERE position<=?').run(cutoff).changes) : 0;
      // Content is referred to as { kind, id } anywhere inside an entry or an event.
      const refs = (rows, column) => {
        const found = new Set();
        const visit = (value) => {
          if (Array.isArray(value)) return value.forEach(visit);
          if (!record(value)) return;
          if (id(value.kind) && id(value.id)) found.add(value.kind + '\n' + value.id);
          Object.values(value).forEach(visit);
        };
        for (const row of rows) visit(JSON.parse(row[column]));
        return found;
      };
      const stored = this.db.prepare('SELECT rowid AS row, kind, ref_id, length(content) AS size FROM live_content ORDER BY rowid').all();
      let content = 0;
      if (stored.length) {
        const current = refs(this.db.prepare('SELECT entry FROM live_entries').iterate(), 'entry');
        const kept = refs(this.db.prepare('SELECT event FROM live_events').iterate(), 'event');
        const remove = this.db.prepare('DELETE FROM live_content WHERE rowid=?');
        let bytes = stored.reduce((sum, row) => sum + row.size, 0);
        for (const row of stored) {
          const key = row.kind + '\n' + row.ref_id;
          if (current.has(key) || (kept.has(key) && bytes <= contentBytes)) continue;
          remove.run(row.row);
          bytes -= row.size;
          content += 1;
        }
      }
      return { events, batches, content };
    });
  }

  // The position before the oldest kept event: a cursor from before it has missed what was pruned.
  floor() {
    const oldest = this.db.prepare('SELECT MIN(position) AS position FROM live_events').get().position;
    return oldest ? oldest - 1 : 0;
  }

  transaction(operation) {
    if (this.db.isTransaction) return operation();
    this.db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      result = operation();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.flush();
    return result;
  }

  registerSource(definition) {
    const { id: sourceId, schemaId, fields, validateEntry, fetch, intervalMs, start } = definition;
    requireThat(id(sourceId) && id(schemaId) && scope(definition.scope) && record(fields) &&
      typeof validateEntry === 'function' && !this.sources.has(sourceId) &&
      (start === undefined || typeof start === 'function') &&
      (fetch === undefined || (typeof fetch === 'function' && Number.isSafeInteger(intervalMs) &&
        intervalMs >= 1 && intervalMs <= 2 ** 31 - 1)) && !(fetch && start), 'Invalid source registration');
    const source = { ...definition, scope: structuredClone(definition.scope), fields: structuredClone(fields),
      abort: new AbortController() };
    const registration = { schemaId, scope: source.scope };
    this.db.prepare('INSERT OR IGNORE INTO live_source_meta VALUES (?, ?, NULL)').run(sourceId, encode(registration));
    const stored = this.db.prepare('SELECT registration FROM live_source_meta WHERE source_id=?').get(sourceId);
    requireThat(same(JSON.parse(stored.registration), registration), 'Source identity or schema changed');
    this.sources.set(sourceId, source);
    // Polls belong to the book and its source's abort signal, even when a command connects it.
    if (fetch) detached(() => this.poll(source, 0));
    if (start) {
      const sink = {
        signal: source.abort.signal,
        replace: (batch) => this.runBatch(source, 'replace', batch),
        publish: (batch) => this.runBatch(source, 'publish', batch),
      };
      detached(() => Promise.resolve().then(() => {
        if (!source.abort.signal.aborted) return start(sink);
      }).catch(() => {
        if (!source.abort.signal.aborted) this.setStatus(source, 'stale');
      }));
    }
    return () => this.unregisterSource(sourceId, source);
  }

  unregisterSource(sourceId, source = this.sources.get(sourceId)) {
    if (!source || this.sources.get(sourceId) !== source) return;
    source.abort.abort();
    clearTimeout(source.timer);
    this.sources.delete(sourceId);
    this.flush();
  }

  assertRun(source) {
    requireThat(!this.closed && source && !source.abort.signal.aborted &&
      this.sources.get(source.id) === source, 'Source run unavailable');
  }

  entries(sourceId) {
    return this.db.prepare('SELECT entry FROM live_entries WHERE source_id=? ORDER BY entry_id').all(sourceId)
      .map(({ entry }) => JSON.parse(entry));
  }

  status(sourceId) {
    return this.db.prepare('SELECT status FROM live_source_meta WHERE source_id=?').get(sourceId)?.status;
  }

  replace(sourceId, batch) {
    return this.runBatch(this.sources.get(sourceId), 'replace', batch);
  }

  clear(sourceId) {
    return this.runBatch(this.sources.get(sourceId), 'replace', { batchId: randomUUID(), entries: [] }, true, 'unavailable');
  }

  apply(sourceId, batch) {
    return this.runBatch(this.sources.get(sourceId), 'publish', batch);
  }

  runBatch(source, method, batch, observe = false, status = 'ready') {
    this.assertRun(source);
    const data = JSON.parse(encode(batch));
    const { batchId } = data ?? {};
    requireThat(id(batchId) && record(data) && Object.keys(data).length === 2, 'Invalid source batch');
    const validateEntry = (entry) => {
      requireThat(record(entry) && id(entry.id) && id(entry.kind) && source.validateEntry(entry),
        'Invalid source entry');
    };
    const array = method === 'replace' ? data.entries : data.changes;
    requireThat(Array.isArray(array), 'Invalid source batch collection');
    if (method === 'replace') {
      array.forEach(validateEntry);
      requireThat(new Set(array.map((entry) => entry.id)).size === array.length, 'Duplicate entry ID');
    } else {
      for (const change of array) {
        requireThat(record(change) && Object.keys(change).length === 2, 'Invalid source change');
        if (change.op === 'remove') requireThat(id(change.entryId), 'Invalid removal');
        else {
          requireThat(['add', 'update'].includes(change.op), 'Invalid source change operation');
          validateEntry(change.entry);
        }
      }
    }
    const input = observe ? undefined : encode({ method, data });
    return this.transaction(() => {
      const existing = !observe && this.db.prepare('SELECT input,position FROM live_batches WHERE source_id=? AND batch_id=?')
        .get(source.id, batchId);
      if (existing) {
        requireThat(same(JSON.parse(existing.input), JSON.parse(input)), 'Batch ID already used with different input');
        return existing.position;
      }
      const entries = new Map(this.entries(source.id).map((entry) => [entry.id, entry]));
      const changes = method === 'replace' ? this.diff(entries, array) : array;
      if (observe && changes.length === 0 && this.status(source.id) === status) return this.position();
      const remove = this.db.prepare('DELETE FROM live_entries WHERE source_id=? AND entry_id=?');
      const upsert = this.db.prepare('INSERT OR REPLACE INTO live_entries VALUES (?,?,?)');
      for (const change of changes) {
        const entryId = change.op === 'remove' ? change.entryId : change.entry.id;
        requireThat(entries.has(entryId) === (change.op !== 'add'), 'Change disagrees with current source state');
        if (change.op === 'remove') {
          entries.delete(entryId);
          remove.run(source.id, entryId);
        } else {
          entries.set(entryId, change.entry);
          upsert.run(source.id, entryId, encode(change.entry));
        }
        this.append({ type: sourceChange, scope: source.scope,
          subject: { kind: 'entry', sourceId: source.id, entryId }, payload: change },
        { kind: 'adapter', id: source.id });
      }
      this.writeStatus(source, status);
      const position = this.position();
      if (!observe) this.db.prepare('INSERT INTO live_batches VALUES (?,?,?,?)').run(source.id, batchId, input, position);
      return position;
    });
  }

  diff(previous, next) {
    const nextIds = new Set(next.map((entry) => entry.id));
    const changes = [...previous.keys()].filter((entryId) => !nextIds.has(entryId))
      .map((entryId) => ({ op: 'remove', entryId }));
    for (const entry of next) {
      if (!previous.has(entry.id)) changes.push({ op: 'add', entry });
      else if (!same(previous.get(entry.id), entry)) changes.push({ op: 'update', entry });
    }
    return changes;
  }

  setStatus(source, status) {
    this.assertRun(source);
    this.transaction(() => this.writeStatus(source, status));
  }

  writeStatus(source, status) {
    if (this.status(source.id) === status) return;
    this.db.prepare('UPDATE live_source_meta SET status=? WHERE source_id=?').run(status, source.id);
    this.append({ type: sourceStatus, scope: source.scope,
      subject: { kind: 'source', sourceId: source.id }, payload: { status } },
    { kind: 'adapter', id: source.id });
  }

  poll(source, delay) {
    clearTimeout(source.timer);
    source.timer = setTimeout(async () => {
      let next = source.intervalMs;
      try {
        const entries = await source.fetch({ signal: source.abort.signal });
        if (source.abort.signal.aborted) return;
        this.runBatch(source, 'replace', { batchId: randomUUID(), entries }, true);
        source.failures = 0;
        source.lastError = undefined;
      } catch (error) {
        if (source.abort.signal.aborted) return;
        // Kept so that whoever asks why a source is stale or unavailable gets the reason.
        source.lastError = { message: String(error?.message ?? error).slice(0, 500), at: new Date().toISOString() };
        this.setStatus(source, this.status(source.id) && this.status(source.id) !== 'unavailable'
          ? 'stale' : 'unavailable');
        source.failures = (source.failures ?? 0) + 1;
        next = Math.max(Math.min(source.intervalMs * 2 ** source.failures, Math.max(source.intervalMs, 300_000)),
          Number.isFinite(error?.retryAfterMs) ? error.retryAfterMs : 0);
      }
      if (!source.abort.signal.aborted) this.poll(source, Math.min(next, 2 ** 31 - 1));
    }, delay);
    source.timer.unref();
  }

  list(actor, selectedScope) {
    requireThat(scope(selectedScope), 'Invalid source scope');
    return [...this.sources.values()].filter((source) =>
      within(selectedScope, source.scope) && this.authorize(actor, 'source.read', source))
      .map(({ id, scope, schemaId, fields, lastError }) => structuredClone({ id, scope, schemaId, fields, status: this.status(id),
        ...(lastError ? { error: lastError.message, errorAt: lastError.at } : {}) }));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.pruning);
    for (const source of this.sources.values()) this.unregisterSource(source.id, source);
    for (const pending of this.effects.values()) pending.finish('unavailable');
    this.effectViews.clear();
    this.subscribers.clear();
    if (this.ownsDb) this.db.close();
  }
}

module.exports = { LiveSources, RETENTION, id, record, requireThat };
