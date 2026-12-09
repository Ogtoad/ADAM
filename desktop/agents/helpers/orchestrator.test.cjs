const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createOrchestrationStore } = require('./orchestrator.cjs');

test('pending batches survive coordinator restarts, preserve long speech and ignore repeated source events', () => {
  const db = new DatabaseSync(':memory:');
  const open = () => createOrchestrationStore(db, text => text.replaceAll('secret', '[redacted]')).open('a');
  const inbox = open();
  const text = '🙂'.repeat(5100) + '\nlast word';
  inbox.append('user', text, 'turn-1');
  inbox.append('user', text, 'turn-1');
  const batch = inbox.next();
  assert.equal(batch.entries.map(e => e.text).join(''), text);
  inbox.append('user', 'Correction: secret', 'turn-2');
  const restarted = open();
  assert.deepEqual(restarted.next(), batch);
  assert.equal(restarted.acknowledge(batch.end + 1, 'wrong batch'), false);
  assert.equal(restarted.acknowledge(batch.end, 'worker A started'), true);
  const correction = restarted.next();
  assert.equal(correction.previous, 'worker A started');
  assert.equal(correction.entries[0].text, 'Correction: [redacted]');
  db.close();
});

test('unremembered call data is cleared on close or next book open', () => {
  const db = new DatabaseSync(':memory:');
  const store = createOrchestrationStore(db);
  const a = store.open('old', true), b = store.open('closing', true);
  a.append('user', 'not for a later call');
  b.append('user', 'not for a later call');
  b.forget();
  b.append('worker', 'late');
  assert.deepEqual(b.read(), []);
  store.open('kept').append('user', 'remembered');
  const reopened = createOrchestrationStore(db);
  assert.deepEqual(reopened.open('old').read(), []);
  assert.equal(reopened.open('kept').read()[0].text, 'remembered');
  db.close();
});

test('parallel turns claim ordered batches once and finish independently', () => {
  const db = new DatabaseSync(':memory:');
  const q = createOrchestrationStore(db).open('a');
  q.append('voice', 'Background context');
  assert.equal(q.claim('turn-1'), null);
  q.append('session', 'Worker started');
  q.append('user', 'Correction');
  const first = q.claim('turn-1');
  assert.deepEqual(first.map(e => e.kind), ['voice', 'session', 'user']);
  q.append('worker', 'Result');
  const second = q.claim('turn-2');
  assert.ok(first.at(-1).seq < second[0].seq);
  q.updateClaim(second[0].seq, 'turn-2', 'run-b', 'ended', 'B result');
  assert.equal(q.claim('turn-3'), null);
  q.updateClaim(first.at(-1).seq, 'turn-1', 'run-a', 'ended', 'A result');
  assert.deepEqual(db.prepare('SELECT outcome FROM orchestration_claims ORDER BY first').all().map(row => row.outcome), ['A result', 'B result']);
  q.forget();
  assert.equal(db.prepare('SELECT count(*) AS n FROM orchestration_claims').get().n, 0);
  db.close();
});
