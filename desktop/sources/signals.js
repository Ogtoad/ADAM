// Journal queries, scoped cursor delivery and transient view effects on the book's store.
const { createCipheriv, createDecipheriv, randomUUID, randomBytes } = require('node:crypto');
const { id, record, requireThat, scope, within, encode } = require('./validation');
const sourceChange = 'source.entry.changed';
const sourceStatus = 'source.status.changed';

class BookSignals {
  constructor() {
    this.subscribers = new Set();
    this.effects = new Map();
    this.effectViews = new Set();
    this.signals = new Map();
  }

  registerSignal(type, validate) {
    requireThat(id(type) && ![sourceChange, sourceStatus, 'ui.effect'].includes(type) &&
      !this.signals.has(type) && typeof validate === 'function', 'Invalid or duplicate signal type');
    this.signals.set(type, validate);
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

}

module.exports = { BookSignals };
