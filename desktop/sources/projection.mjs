// A source projection kept current from subscription frames (snapshot, event, checkpoint,
// reset, revoked), as the host delivers them. Pure: no DOM, no transport.
const ENTRY_CHANGED = 'source.entry.changed';
const STATUS_CHANGED = 'source.status.changed';

export function createProjection(sourceId) {
  const byId = new Map();
  const projection = {
    sourceId,
    entries: [],
    status: undefined,
    cursor: null,
    error: null,
    revoked: false,
    // Returns true when the visible entries or status changed.
    apply(frame) {
      if (!frame || typeof frame !== 'object') return false;
      if (frame.kind === 'snapshot' || frame.kind === 'reset') {
        byId.clear();
        for (const entry of frame.projections?.[sourceId] ?? []) byId.set(entry.id, entry);
        projection.status = frame.statuses?.[sourceId];
        projection.cursor = frame.cursor ?? projection.cursor;
        projection.error = null;
        rebuild();
        return true;
      }
      if (frame.kind === 'checkpoint') {
        projection.cursor = frame.cursor ?? projection.cursor;
        return false;
      }
      if (frame.kind === 'revoked') {
        projection.revoked = true;
        projection.error = Error('Subscription revoked');
        return true;
      }
      if (frame.kind !== 'event' || !frame.event) return false;
      const { type, subject, payload } = frame.event;
      if (subject?.sourceId !== sourceId) return false;
      if (frame.event.cursor) projection.cursor = frame.event.cursor;
      if (type === ENTRY_CHANGED) {
        if (payload.op === 'remove') byId.delete(payload.entryId);
        else byId.set(payload.entry.id, payload.entry);
        rebuild();
        return true;
      }
      if (type === STATUS_CHANGED) {
        projection.status = payload.status;
        return true;
      }
      return false;
    },
  };
  function rebuild() {
    projection.entries = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return projection;
}

// The subscription request for one source's projection plus its changes.
export function projectionRequest(sourceId, after) {
  return {
    selector: { scope: { workspaceId: 'workspace' }, sourceIds: [sourceId], types: [ENTRY_CHANGED, STATUS_CHANGED] },
    projectionSourceIds: [sourceId],
    start: after ? { mode: 'resume', after } : { mode: 'snapshot' },
  };
}
