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
const { createCipheriv, createDecipheriv, randomUUID, randomBytes } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const RETENTION = Object.freeze({
  eventAgeMs: 14 * 24 * 3600_000,   // recent() (changes.search) and resumed cursors reach this far back
  eventRows: 50_000,
  contentBytes: 64 * 1024 * 1024,
  everyMs: 10 * 60_000,
});
const sourceChange = 'source.entry.changed';
const sourceStatus = 'source.status.changed';
const { id, record, requireThat } = require('./validation');
const scope = (value) => record(value) && id(value.workspaceId) &&
  Object.entries(value).every(([key, part]) => ['workspaceId', 'projectId', 'taskId'].includes(key) && id(part));
const within = (selector, value) => Object.entries(selector).every(([key, part]) => value?.[key] === part);

function encode(value) {
  return JSON.stringify(value, (_, part) => {
    requireThat(part === null || ['string', 'boolean'].includes(typeof part) ||
      Number.isFinite(part) || Array.isArray(part) || record(part), 'Expected JSON data');
    return part;
  });
}

function same(left, right) {
  return isDeepStrictEqual(left, right);
}

class LiveSources {
  // database: a file name, or an open database (a book's) that stays open when the store closes.
  // retention: RETENTION, or other limits in its shape (tests); now: the clock pruning goes by.
  constructor(database, { authorize = () => false, validateTarget = () => false, retention = RETENTION, now = Date.now } = {}) {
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
    this.subscribers = new Set();
    this.effects = new Map();
    this.effectViews = new Set();
    this.signals = new Map();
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

  registerSignal(type, validate) {
    requireThat(id(type) && ![sourceChange, sourceStatus, 'ui.effect'].includes(type) &&
      !this.signals.has(type) && typeof validate === 'function', 'Invalid or duplicate signal type');
    this.signals.set(type, validate);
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
    if (fetch) this.poll(source, 0);
    if (start) {
      const sink = {
        signal: source.abort.signal,
        replace: (batch) => this.runBatch(source, 'replace', batch),
        publish: (batch) => this.runBatch(source, 'publish', batch),
      };
      Promise.resolve().then(() => {
        if (!source.abort.signal.aborted) return start(sink);
      }).catch(() => {
        if (!source.abort.signal.aborted) this.setStatus(source, 'stale');
      });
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

  apply(sourceId, batch) {
    return this.runBatch(this.sources.get(sourceId), 'publish', batch);
  }

  runBatch(source, method, batch, observe = false) {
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
      if (observe && changes.length === 0 && this.status(source.id) === 'ready') return this.position();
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
      this.writeStatus(source, 'ready');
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

  position() {
    return this.db.prepare('SELECT COALESCE(MAX(position),0) AS position FROM live_events').get().position;
  }

  publish(actor, input) {
    const fact = JSON.parse(encode(input));
    requireThat(record(fact) && id(actor?.id) && id(actor?.kind) && scope(fact.scope) &&
      record(fact.subject) && id(fact.subject.kind) && record(fact.payload) &&
      Object.keys(fact).every((key) => ['type', 'scope', 'subject', 'payload', 'causeEventId'].includes(key)) &&
      (!Object.hasOwn(fact, 'causeEventId') || id(fact.causeEventId)) &&
      this.signals.get(fact.type)?.(fact) && this.authorize(actor, 'publish', fact), 'Invalid or unauthorized signal');
    return this.transaction(() => this.append(fact, actor));
  }

  append(fact, actor) {
    const position = this.position() + 1;
    const event = { ...fact, version: 1, eventId: randomUUID(), utcTime: new Date().toISOString(),
      producer: { id: actor.id, kind: actor.kind }, delivery: 'durable' };
    this.db.prepare('INSERT INTO live_events VALUES (?,?,?)').run(position, event.eventId, encode(event));
    return event;
  }

  list(actor, selectedScope) {
    requireThat(scope(selectedScope), 'Invalid source scope');
    return [...this.sources.values()].filter((source) =>
      within(selectedScope, source.scope) && this.authorize(actor, 'source.read', source))
      .map(({ id, scope, schemaId, fields, lastError }) => structuredClone({ id, scope, schemaId, fields, status: this.status(id),
        ...(lastError ? { error: lastError.message, errorAt: lastError.at } : {}) }));
  }

  cursor(context, position) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.secret, nonce);
    cipher.setAAD(Buffer.from(encode(context)));
    return Buffer.concat([nonce, cipher.update(String(position)), cipher.final(), cipher.getAuthTag()])
      .toString('base64url');
  }

  resumePosition(context, token) {
    if (typeof token !== 'string' || !/^[\w-]{39,60}$/.test(token)) return NaN;
    try {
      const data = Buffer.from(token, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', this.secret, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(encode(context)));
      decipher.setAuthTag(data.subarray(-16));
      const position = Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
      return Number(position.toString());
    } catch {
      return NaN;
    }
  }

  selector(selector) {
    const validList = (values, check) => Array.isArray(values) && values.length > 0 && values.every(check);
    requireThat(record(selector) && scope(selector.scope) &&
      Object.keys(selector).every((key) => ['scope', 'types', 'sourceIds', 'subject'].includes(key)) &&
      (!Object.hasOwn(selector, 'types') || validList(selector.types, (type) =>
        [sourceChange, sourceStatus].includes(type) || this.signals.has(type))) &&
      (!Object.hasOwn(selector, 'sourceIds') || validList(selector.sourceIds, (sourceId) => this.sources.has(sourceId))) &&
      (!Object.hasOwn(selector, 'subject') || (record(selector.subject) && id(selector.subject.kind) &&
        Object.values(selector.subject).every(id))), 'Invalid selector');
    return selector;
  }

  matches(selector, event) {
    return within(selector.scope, event.scope) &&
      (!selector.types || selector.types.includes(event.type)) &&
      (!selector.sourceIds || selector.sourceIds.includes(event.subject.sourceId)) &&
      (!selector.subject || within(selector.subject, event.subject));
  }

  visible(actor, event) {
    if (event.subject.sourceId) {
      const source = this.sources.get(event.subject.sourceId);
      if (!source || !this.authorize(actor, 'source.read', source)) return false;
    }
    return this.authorize(actor, 'event.read', event);
  }

  redactCause(actor, event) {
    if (!event.causeEventId) return event;
    const row = this.db.prepare('SELECT event FROM live_events WHERE event_id=?').get(event.causeEventId);
    if (!row || !this.visible(actor, JSON.parse(row.event))) delete event.causeEventId;
    return event;
  }

  recent(actor, { selector, since, until, text, limit = 100 }) {
    this.selector(selector);
    requireThat(this.authorize(actor, 'subscribe', selector) && Number.isSafeInteger(limit) && limit > 0 && limit <= 1000 &&
      (since === undefined || Number.isFinite(Date.parse(since))) && (until === undefined || Number.isFinite(Date.parse(until))) &&
      (text === undefined || typeof text === 'string'), 'Invalid or unauthorized recent query');
    const results = [];
    for (const { event: encoded } of this.db.prepare('SELECT event FROM live_events ORDER BY position DESC').iterate()) {
      const event = JSON.parse(encoded);
      const time = Date.parse(event.utcTime);
      if ((since && time < Date.parse(since)) || (until && time > Date.parse(until)) ||
        !this.matches(selector, event) || !this.visible(actor, event)) continue;
      this.redactCause(actor, event);
      if (text && !encode(event).toLowerCase().includes(text.toLowerCase())) continue;
      results.push(event);
      if (results.length === limit) break;
    }
    return results;
  }

  subscribe(actor, request, send) {
    const options = JSON.parse(encode(request));
    requireThat(record(options) && Object.keys(options).every((key) =>
      ['selector', 'projectionSourceIds', 'start'].includes(key)), 'Invalid subscription options');
    const { selector, projectionSourceIds = [], start } = options;
    this.selector(selector);
    requireThat(id(actor?.id) && id(actor?.kind) && typeof send === 'function' &&
      record(start) && ['snapshot', 'resume', 'live'].includes(start.mode) &&
      Object.keys(start).every((key) => key === 'mode' || (key === 'after' && start.mode === 'resume')) &&
      Array.isArray(projectionSourceIds) && new Set(projectionSourceIds).size === projectionSourceIds.length &&
      projectionSourceIds.every(id) &&
      this.authorize(actor, 'subscribe', selector), 'Invalid or unauthorized subscription');
    const sub = { actor: structuredClone(actor), selector, projectionSourceIds, send,
      context: [actor.kind, actor.id, actor.accessContext ?? null, JSON.parse(JSON.stringify(selector, (key, value) =>
        record(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value)),
        [...projectionSourceIds].sort()] };
    requireThat(this.subscriptionAllowed(sub), 'Unauthorized source projection');
    for (const sourceId of projectionSourceIds) {
      const source = this.sources.get(sourceId);
      requireThat(source && start.mode !== 'live' && within(selector.scope, source.scope) &&
        (!selector.types || selector.types.includes(sourceChange)) &&
        (!selector.sourceIds || selector.sourceIds.includes(sourceId)) &&
        (!selector.subject || (selector.subject.kind === 'entry' &&
          Object.keys(selector.subject).every((key) => ['kind', 'sourceId'].includes(key)) &&
          (!selector.subject.sourceId || selector.subject.sourceId === sourceId))),
      'Selector omits projection changes');
    }
    const watermark = this.position();
    sub.position = watermark;
    let initial;
    if (start.mode === 'resume') {
      const after = this.resumePosition(sub.context, start.after);
      if (Number.isSafeInteger(after) && after >= this.floor() && after <= watermark) sub.position = after;
      else initial = 'reset';
    } else if (start.mode === 'snapshot') initial = 'snapshot';
    if (initial) {
      const projections = Object.fromEntries(projectionSourceIds.map((sourceId) => [sourceId, this.entries(sourceId)]));
      const statuses = Object.fromEntries(projectionSourceIds.map((sourceId) => [sourceId, this.status(sourceId)]));
      send({ kind: initial, cursor: this.cursor(sub.context, watermark), projections, statuses });
    }
    this.subscribers.add(sub);
    this.flush();
    return () => this.subscribers.delete(sub);
  }

  subscriptionAllowed(sub) {
    return this.authorize(sub.actor, 'subscribe', sub.selector) &&
      [...new Set([...sub.projectionSourceIds, ...(sub.selector.sourceIds ?? [])])].every((sourceId) => {
        const source = this.sources.get(sourceId);
        return source && this.authorize(sub.actor, 'source.read', source);
      });
  }

  flush() {
    if (this.flushing || this.closed) return;
    this.flushing = true;
    try {
      let watermark;
      do {
        watermark = this.position();
        for (const sub of this.subscribers) {
          try {
            if (!this.subscriptionAllowed(sub)) {
              this.subscribers.delete(sub);
              sub.send({ kind: 'revoked' });
              continue;
            }
            if (watermark <= sub.position) continue;
            const rows = this.db.prepare('SELECT position,event FROM live_events WHERE position>? AND position<=? ORDER BY position')
              .all(sub.position, watermark);
            for (const row of rows) {
              if (!this.subscribers.has(sub)) break;
              if (!this.subscriptionAllowed(sub)) {
                this.subscribers.delete(sub);
                sub.send({ kind: 'revoked' });
                break;
              }
              const event = JSON.parse(row.event);
              if (this.matches(sub.selector, event) && this.visible(sub.actor, event)) {
                sub.send({ kind: 'event', event: { ...this.redactCause(sub.actor, event),
                  cursor: this.cursor(sub.context, row.position) } });
              } else if (event.type === sourceChange && sub.projectionSourceIds.includes(event.subject.sourceId)) {
                this.subscribers.delete(sub);
                sub.send({ kind: 'revoked' });
                break;
              }
            }
            if (!this.subscribers.has(sub)) continue;
            sub.position = watermark;
            sub.send({ kind: 'checkpoint', cursor: this.cursor(sub.context, watermark) });
          } catch {
            this.subscribers.delete(sub);
          }
        }
      } while (!this.closed && this.position() > watermark);
    } finally {
      this.flushing = false;
    }
  }

  registerView(actor, viewId, send) {
    requireThat(id(viewId) && typeof send === 'function' && this.authorize(actor, 'view.register', { viewId }),
      'Invalid or unauthorized effect view');
    const view = { actor, viewId, send };
    this.effectViews.add(view);
    return () => this.effectViews.delete(view);
  }

  // page: the page that was current when the effect was asked for, so a view that has moved on
  // since (the user turned a page, an agent showed another) is not taken back by it.
  // revision: the document's revision then, so a view can first catch up to it.
  // stay: the view is not to turn to another page for it; it marks its target only if that is on
  // the page showing.
  effect(actor, { scope: effectScope, target, action, ttlMs = 2000, ack = false, page, revision, stay = false }) {
    requireThat(id(actor?.id) && id(actor?.kind) && scope(effectScope) && record(target) && id(target.canvasId) &&
      id(target.viewId) && (!target.element || (['block', 'panel'].includes(target.element.kind) && id(target.element.id))) &&
      ['show', 'highlight', 'focus', 'select', 'point'].includes(action) && Number.isSafeInteger(ttlMs) &&
      ttlMs > 0 && ttlMs <= 30_000 && (page === undefined || id(page)) && (revision === undefined || Number.isSafeInteger(revision)) && this.validateTarget(actor, effectScope, target, action), 'Invalid effect target');
    const view = [...this.effectViews].find((entry) => entry.viewId === target.viewId &&
      this.authorize(entry.actor, 'effect.read', { scope: effectScope, target }));
    requireThat(view, 'Effect view unavailable');
    const event = { version: 1, eventId: randomUUID(), utcTime: new Date().toISOString(),
      producer: { kind: actor.kind, id: actor.id }, scope: effectScope, subject: target.element ?? { kind: 'canvas', id: target.canvasId },
      type: 'ui.effect', payload: { action, ...(page ? { page } : {}), ...(revision !== undefined ? { revision } : {}), ...(stay === true ? { stay: true } : {}) }, target: structuredClone(target), delivery: 'live',
      expiresAt: new Date(Date.now() + ttlMs).toISOString(), ...(ack ? { ack: 'applied' } : {}) };
    return new Promise((resolve, reject) => {
      const finish = (outcome) => {
        clearTimeout(timer);
        this.effects.delete(event.eventId);
        resolve({ eventId: event.eventId, outcome });
      };
      const timer = setTimeout(() => finish('expired'), ttlMs);
      if (ack) this.effects.set(event.eventId, { view, finish });
      try {
        view.send({ kind: 'effect', event });
        if (!ack) finish('sent');
      } catch (error) {
        clearTimeout(timer);
        this.effects.delete(event.eventId);
        reject(error);
      }
    });
  }

  acknowledge(actor, viewId, eventId) {
    const pending = this.effects.get(eventId);
    if (!pending || pending.view.viewId !== viewId || pending.view.actor.id !== actor?.id ||
      pending.view.actor.kind !== actor?.kind || !this.effectViews.has(pending.view)) return false;
    pending.finish('applied');
    return true;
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
Object.assign(module.exports, require('./adapters'));
Object.assign(module.exports, require('./schedules'));
