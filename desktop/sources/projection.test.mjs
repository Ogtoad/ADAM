import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjection, projectionRequest } from './projection.mjs';

const change = (op, entryOrId, cursor) => ({ kind: 'event', event: { type: 'source.entry.changed', cursor,
  subject: { kind: 'entry', sourceId: 'workspace.widgets', entryId: op === 'remove' ? entryOrId : entryOrId.id },
  payload: op === 'remove' ? { op, entryId: entryOrId } : { op, entry: entryOrId } } });

test('a projection applies snapshot, changes, status, checkpoint, reset and revoked', () => {
  const p = createProjection('workspace.widgets');
  assert.equal(p.apply({ kind: 'snapshot', cursor: 'c1', projections: { 'workspace.widgets': [{ id: 'b', v: 1 }, { id: 'a', v: 1 }], other: [{ id: 'x' }] }, statuses: { 'workspace.widgets': 'ready' } }), true);
  assert.deepEqual(p.entries.map((e) => e.id), ['a', 'b']);
  assert.equal(p.status, 'ready');
  assert.equal(p.cursor, 'c1');
  assert.equal(p.apply(change('update', { id: 'a', v: 2 }, 'c2')), true);
  assert.equal(p.entries[0].v, 2);
  assert.equal(p.cursor, 'c2');
  assert.equal(p.apply(change('add', { id: 'c', v: 1 }, 'c3')), true);
  assert.equal(p.apply(change('remove', 'b', 'c4')), true);
  assert.deepEqual(p.entries.map((e) => e.id), ['a', 'c']);
  assert.equal(p.apply({ kind: 'checkpoint', cursor: 'c5' }), false);
  assert.equal(p.cursor, 'c5');
  // changes for other sources and unknown frames are ignored
  assert.equal(p.apply({ kind: 'event', event: { type: 'source.entry.changed', subject: { sourceId: 'other' }, payload: { op: 'add', entry: { id: 'z' } } } }), false);
  assert.equal(p.apply({ kind: 'event', event: { type: 'source.status.changed', subject: { kind: 'source', sourceId: 'workspace.widgets' }, payload: { status: 'stale' } } }), true);
  assert.equal(p.status, 'stale');
  assert.equal(p.apply({ kind: 'reset', cursor: 'c9', projections: { 'workspace.widgets': [{ id: 'q' }] }, statuses: {} }), true);
  assert.deepEqual(p.entries.map((e) => e.id), ['q']);
  assert.equal(p.apply({ kind: 'revoked' }), true);
  assert.equal(p.revoked, true);
  assert.match(p.error.message, /revoked/);
});

test('projectionRequest asks for a snapshot or a resume', () => {
  assert.deepEqual(projectionRequest('workspace.widgets').start, { mode: 'snapshot' });
  assert.deepEqual(projectionRequest('workspace.widgets', 'cur').start, { mode: 'resume', after: 'cur' });
  assert.deepEqual(projectionRequest('x').selector.types, ['source.entry.changed', 'source.status.changed']);
});
