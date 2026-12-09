// Subscriptions for the voice helper: it watches a source and Adam hands it what changed as
// ADAM_SIGNAL developer notes during a call. Changes are gathered for a moment so a burst
// arrives as one note.
const LIMITS = { watches: 8, entries: 8, entryChars: 600, delayMs: 2000 };

function registerSourceWatch({ add, sources, user, scope, voice, delayMs = LIMITS.delayMs }) {
  const str = { type: 'string' };
  const watches = new Map();   // sourceId -> { close, pending, timer, delivered, dropped, since }
  const known = () => sources.list(user, scope);
  const find = (sourceId) => {
    const all = known();
    const source = all.find((item) => item.id === sourceId);
    if (!source) throw Error('Unknown source ' + sourceId + '. Registered sources: ' + (all.map((item) => item.id).join(', ') || 'none'));
    return source;
  };
  const state = (source) => ({
    sourceId: source.id, status: source.status ?? 'starting', available: source.status !== 'unavailable',
    ...(source.error ? { error: source.error } : {}),
  });
  function flush(sourceId) {
    const watch = watches.get(sourceId);
    if (!watch) return;
    watch.timer = null;
    const changes = watch.pending.splice(0);
    if (!changes.length) return;
    if (!voice.active()) { watch.dropped += changes.length; return; }
    watch.delivered += changes.length;
    voice.note('ADAM_SIGNAL ' + JSON.stringify({
      sourceId, status: sources.status(sourceId) ?? 'starting',
      changes: changes.slice(0, LIMITS.entries), ...(changes.length > LIMITS.entries ? { more: changes.length - LIMITS.entries } : {}),
    }));
  }
  function receive(sourceId, event) {
    const watch = watches.get(sourceId);
    if (!watch) return;
    if (event.type === 'source.status.changed') watch.pending.push({ op: 'status', status: event.payload.status });
    else if (event.type === 'source.entry.changed') {
      const { op, entry, entryId } = event.payload;
      const trimmed = entry && JSON.parse(JSON.stringify(entry, (key, value) =>
        (typeof value === 'string' && value.length > LIMITS.entryChars ? value.slice(0, LIMITS.entryChars) + '…' : value)));
      watch.pending.push({ op, id: entryId ?? entry?.id, ...(trimmed ? { entry: trimmed } : {}) });
    } else return;
    watch.timer ??= setTimeout(() => flush(sourceId), delayMs);
    watch.timer.unref?.();
  }
  add('sources.watch', { sourceId: str }, ['sourceId'], ({ sourceId }) => {
    const source = find(sourceId);
    if (!watches.has(sourceId)) {
      if (watches.size >= LIMITS.watches) throw Error('sources.watch: at most ' + LIMITS.watches + ' sources can be watched at once; unwatch one first');
      const watch = { pending: [], timer: null, delivered: 0, dropped: 0, since: new Date().toISOString() };
      watches.set(sourceId, watch);
      try {
        watch.close = sources.subscribe(user, { selector: { scope, sourceIds: [sourceId] }, start: { mode: 'live' } },
          (frame) => { if (frame.kind === 'event') receive(sourceId, frame.event); });
      } catch (error) {
        watches.delete(sourceId);
        throw Error('sources.watch: could not subscribe to ' + sourceId + ': ' + error.message);
      }
    }
    return { subscribed: true, ...state(source), delivery: 'Changes arrive as ADAM_SIGNAL developer notes while a call is active.' };
  }, 'Subscribe to a registered source. Adam then sends you a developer note starting with ADAM_SIGNAL whenever its entries or status change, with the sourceId and what changed. The answer says whether the subscription was made and the source\'s current status; a source that is unavailable can still be watched and will report when it comes back.');
  add('sources.unwatch', { sourceId: str }, ['sourceId'], ({ sourceId }) => {
    const watch = watches.get(sourceId);
    if (!watch) throw Error('sources.unwatch: ' + sourceId + ' is not being watched');
    clearTimeout(watch.timer);
    watch.close?.();
    watches.delete(sourceId);
    return { subscribed: false, sourceId };
  }, 'Stop receiving ADAM_SIGNAL notes for a source.');
  add('sources.watches', {}, [], () => [...watches].map(([sourceId, watch]) => ({
    sourceId, since: watch.since, delivered: watch.delivered, dropped: watch.dropped,
    status: sources.status(sourceId) ?? 'starting', registered: known().some((item) => item.id === sourceId),
  })), 'List the sources you are subscribed to, how many changes were delivered, and how many were dropped because no call was active.');
  return {
    close() { for (const watch of watches.values()) { clearTimeout(watch.timer); watch.close?.(); } watches.clear(); },
  };
}

module.exports = { registerSourceWatch, LIMITS };
