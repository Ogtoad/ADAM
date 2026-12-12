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

test('the coordinator is given a turn for a request or a worker\'s end that needs it, and reads the rest with that turn', () => {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  const inbox = require('./orchestrator.cjs').createOrchestrationStore(db).open('call-1');
  inbox.append('voice', 'Mm-hmm.', 'v1');
  inbox.append('session', '{"type":"tool.started"}', 's1');
  inbox.append('heard', 'So, yeah', 'u1');
  inbox.append('done', '{"id":"w1","spoken":true}', 'r1');
  assert.equal(inbox.next(), null, 'nothing asked: no turn');
  // What was heard turns out to be a request: it becomes one where it stands.
  assert.equal(inbox.promote('u1', 'user'), true);
  const batch = inbox.next();
  assert.deepEqual(batch.entries.map((entry) => entry.kind), ['voice', 'session', 'user', 'done']);
  assert.equal(inbox.acknowledge(batch.end, 'started'), true);
  assert.equal(inbox.promote('u1', 'user'), false, 'already given to a turn');
  inbox.append('page', 'ADAM_PAGE {}', 'p1');
  assert.equal(inbox.next(), null, 'what was put on the page starts no turn');
  for (const kind of ['handoff', 'worker', 'promised', 'note']) { inbox.append(kind, 'x', 'k-' + kind); const next = inbox.next(); assert.ok(next, kind + ' starts a turn'); inbox.acknowledge(next.end, 'ok'); }
  db.close();
});

test('a note from Adam starts a session of a Mitosis call; what the voice said and what was put on the page wait for the next', () => {
  const db = new DatabaseSync(':memory:');
  const q = createOrchestrationStore(db).open('a');
  q.append('voice', 'Mm-hmm.');
  q.append('page', 'ADAM_PAGE {}');
  assert.equal(q.claim('turn-1'), null);
  q.append('note', 'ADAM_TRIGGER {}');
  assert.deepEqual(q.claim('turn-1').map(e => e.kind), ['voice', 'page', 'note']);
  db.close();
});
