const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { LiveSources } = require('../../sources/store.js');
const { createTriggers } = require('./triggers.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };
const shape = { fields: { message: { required: ['subject'], optional: ['sender'] } }, validateEntry: (entry) => typeof entry.subject === 'string' };

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-triggers-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  sources.registerSource({ id: 'workspace.inbox', scope, schemaId: 'inbox/v1', ...shape });
  sources.registerSource({ id: 'workspace.files', scope, schemaId: 'files/v1', ...shape });
  const turns = [], notes = [];
  let voiceActive = false;
  let acceptsNote = true;
  let finish = [];
  const startTurn = (prompt, id) => new Promise((resolve, reject) => { turns.push({ prompt, id }); finish.push({ resolve, reject }); });
  const file = path.join(dir, 'triggers.json');
  let replayLast;
  const subscription = Object.create(sources);
  subscription.subscribe = (actor, request, send) => sources.subscribe(actor, request, frame => {
    if (frame.kind === 'event') replayLast = () => send(structuredClone(frame));
    send(frame);
  });
  const make = () => createTriggers({ file, sources: subscription, user, scope, findTurn: id => turns.find(turn => turn.id === id), approved: () => ['workspace.inbox'], startTurn, delayMs: 5,
    voice: { active: () => voiceActive, note: async text => { notes.push(text); return acceptsNote; } } });
  const triggers = make();
  t.after(() => triggers.close());
  const mail = (id, subject, sender = 'ada@example.com') => ({ id, kind: 'message', subject, sender });
  const arrive = (...entries) => sources.apply('workspace.inbox', { batchId: 'b' + Math.random(), changes: entries.map((entry) => ({ op: 'add', entry })) });
  return { triggers, make, sources, replay: () => replayLast(), turns, notes, arrive, mail, file, done: (value = { output: 'Filed.' }) => finish.shift().resolve(value), setVoice: (value, accepts = true) => { voiceActive = value; acceptsNote = accepts; } };
}
const rule = { id: 'urgent-mail', name: 'Urgent mail', sourceId: 'workspace.inbox', where: [{ field: 'subject', contains: 'urgent' }], instruction: 'Summarise the message on the canvas.' };

test('a trigger is off until the user enables it, watches only approved connectors, and wakes the assistant with source, time and context', async (t) => {
  const { triggers, turns, arrive, mail, done } = setup(t);
  assert.throws(() => triggers.save({ ...rule, sourceId: 'workspace.files' }), /workspace\.files is not a workspace-approved connector\. Approved: workspace\.inbox/);
  assert.throws(() => triggers.save({ ...rule, instruction: '' }), /instruction says what/);
  assert.equal(triggers.save(rule).enabled, false);
  arrive(mail('m0', 'URGENT: before it was enabled'));
  await sleep(30);
  assert.equal(turns.length, 0, 'a disabled trigger starts nothing');
  triggers.enable('urgent-mail', true);
  arrive(mail('m1', 'Urgent: server down'), mail('m2', 'Lunch?'), mail('m3', 'urgent follow-up', 'bo@example.com'));
  await sleep(40);
  assert.equal(turns.length, 1, 'one turn for the burst');
  const { prompt, id } = turns[0];
  assert.match(id, /^trigger-/);
  assert.match(prompt, /Trigger: Urgent mail \(urgent-mail\)/);
  assert.match(prompt, /Source: workspace\.inbox/);
  assert.match(prompt, /Time: \d{4}-\d\d-\d\dT/);
  assert.match(prompt, /Events \(2\):/);
  assert(prompt.includes('Urgent: server down') && prompt.includes('bo@example.com') && !prompt.includes('Lunch'));
  assert.match(prompt, /What to do: Summarise the message on the canvas\./);
  assert.equal(triggers.list().active.turnId, id);
  done();
  await sleep(10);
  assert.deepEqual(triggers.list().history.map((h) => h.outcome), ['finished', 'started']);
  assert.equal(triggers.list().active, null);
});

test('with a turn running the signal is delivered to it; what it never read gets its own turn', async (t) => {
  const { triggers, turns, notes, arrive, mail, done, setVoice } = setup(t);
  triggers.save(rule);
  triggers.enable('urgent-mail', true);
  arrive(mail('m1', 'urgent one'));
  await sleep(30);
  assert.equal(turns.length, 1);
  arrive(mail('m2', 'urgent two'));
  await sleep(30);
  assert.equal(turns.length, 1, 'no second turn while one is active');
  assert.throws(() => triggers.inbox('another-turn'), /active wake turn/);
  const inbox = triggers.inbox(turns[0].id);
  assert.equal(inbox.turnId, turns[0].id);
  assert.equal(inbox.signals[0].events[0].entry.subject, 'urgent two');
  assert.deepEqual(triggers.inbox(turns[0].id).signals, [], 'read once');
  arrive(mail('m3', 'urgent three'));
  await sleep(30);
  done();
  await sleep(20);
  assert.equal(turns.length, 2, 'the unread signal starts the next turn');
  assert(turns[1].prompt.includes('urgent three') && !turns[1].prompt.includes('urgent two'));
  done();
  await sleep(10);

  // During a voice call the helper gets it as a note and no turn starts.
  setVoice(true);
  arrive(mail('m4', 'urgent four'));
  await sleep(30);
  assert.equal(turns.length, 2);
  const signal = JSON.parse(notes[0].replace(/^ADAM_TRIGGER /, ''));
  assert.deepEqual([signal.triggerId, signal.sourceId, signal.events[0].entry.subject], ['urgent-mail', 'workspace.inbox', 'urgent four']);
  assert.match(triggers.list().history[0].detail, /voice call in progress/);
});

test('a distinct failure after recovery delivers again, replaying one journal occurrence does not', async t => {
  const { triggers, sources, replay, turns, arrive, mail, done } = setup(t);
  triggers.save({ ...rule, on: ['update'] });
  triggers.enable(rule.id, true);
  arrive(mail('ci', 'healthy'));
  const update = (batchId, subject) => sources.apply('workspace.inbox', {
    batchId, changes: [{ op: 'update', entry: mail('ci', subject) }],
  });
  update('failure-1', 'urgent failure');
  await sleep(30);
  done();
  await sleep(10);
  replay();
  await sleep(20);
  assert.equal(turns.length, 1, 'replaying the committed event does not dispatch');
  update('failure-1', 'urgent failure');
  update('recovery', 'healthy');
  update('failure-2', 'urgent failure');
  await sleep(30);
  assert.equal(turns.length, 2);
  assert.equal(new Set(triggers.list().history.filter(h => h.outcome === 'started').flatMap(h => h.eventIds)).size, 2);
  done();
  await sleep(10);
});

test('a pending claim survives reopen and an admitted command is reconciled without a second run', async t => {
  const { triggers, make, turns, arrive, mail, sources, done } = setup(t);
  triggers.save(rule);
  triggers.enable(rule.id, true);
  arrive(mail('ci', 'urgent failure'));
  triggers.close();
  assert.equal(turns.length, 0);
  const reopened = make();
  await sleep(30);
  assert.equal(turns.length, 1);
  assert.match(turns[0].prompt, /urgent failure/);
  const stored = sources.db.prepare('SELECT turn FROM trigger_delivery').get();
  assert.equal(stored.turn, turns[0].id);
  reopened.close();
  const recovered = make();
  t.after(() => recovered.close());
  await sleep(30);
  assert.equal(turns.length, 1);
  assert.equal(sources.db.prepare('SELECT payload FROM trigger_delivery').get().payload, null);
  done();
});

test('replays a committed journal change missed before dispatch was claimed', async t => {
  const { triggers, make, turns, arrive, mail, done } = setup(t);
  triggers.save(rule);
  triggers.enable(rule.id, true);
  triggers.close();
  arrive(mail('missed', 'urgent during interruption'));
  const recovered = make();
  t.after(() => recovered.close());
  await sleep(30);
  assert.equal(turns.length, 1);
  assert.match(turns[0].prompt, /urgent during interruption/);
  done();
  await sleep(10);
});

test('a closing voice call hands an unacknowledged trigger back to a managed turn', async t => {
  const { triggers, turns, notes, arrive, mail, done, setVoice } = setup(t);
  triggers.save(rule);
  triggers.enable(rule.id, true);
  setVoice(true, false);
  arrive(mail('m1', 'urgent during hangup'));
  await sleep(30);
  assert.equal(notes.length, 1);
  assert.equal(turns.length, 1);
  assert.match(turns[0].prompt, /urgent during hangup/);
  done();
  await sleep(10);
});

test('reopening the book reconciles an unacknowledged wake against the persisted managed run', async t => {
  const { ManagedAgents } = require('../helpers/agents.cjs');
  const books = require('../../books/librorum-file.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-wake-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'saved.librorum');
  let completions = 0;
  let admitted;
  const admission = new Promise(resolve => { admitted = resolve; });

  function open() {
    const db = books.openBook(file, { create: true });
    const sources = new LiveSources(db, { authorize: () => true });
    sources.registerSource({ id: rule.sourceId, scope, schemaId: 'inbox/v1', ...shape });
    const agents = new ManagedAgents({ db, modelEnabled: true });
    agents.workerTools = { grants: () => [], route: () => 'fixture', complete: async () => {
      completions++;
      return { text: 'Read the signal.' };
    } };
    const triggers = createTriggers({ sources, scope, user, doc: books.documents(db).of('triggers'),
      approved: () => [rule.sourceId], voice: { active: () => false }, delayMs: 1,
      findTurn: id => agents.byCommand('work-' + id),
      async startTurn(prompt, id) {
        const run = await agents.dispatch({ prompt, commandId: 'work-' + id, origin: id, route: 'wake' });
        await agents.launches.get(run.runId);
        admitted(run);
        // Model the process stopping before the delivery acknowledgement arrives.
        return new Promise(() => {});
      },
    });
    return { db, sources, triggers, agents, async close() {
      triggers.close();
      await agents.close();
      sources.close();
      books.closeBook(db);
    } };
  }

  const first = open();
  first.triggers.save(rule);
  first.triggers.enable(rule.id, true);
  first.sources.apply(rule.sourceId, { batchId: 'incident', changes: [{ op: 'add',
    entry: { id: 'm1', kind: 'message', subject: 'urgent final check' } }] });
  let deadline;
  const run = await Promise.race([admission, new Promise((_, reject) => {
    deadline = setTimeout(() => reject(Error('Wake never reached managed admission')), 4000);
  })]).finally(() => clearTimeout(deadline));
  assert.equal(first.agents.byCommand(run.commandId).state, 'complete');
  assert(first.db.prepare('SELECT payload FROM trigger_delivery').get().payload);
  await first.close();

  const reopened = open();
  try {
    assert.equal(reopened.db.prepare('SELECT payload FROM trigger_delivery').get().payload, null);
    await sleep(20);
    assert.equal(reopened.agents.byCommand(run.commandId).runId, run.runId);
    assert.equal(reopened.db.prepare('SELECT count(*) AS n FROM runs').get().n, 1);
    assert.equal(completions, 1);
  } finally { await reopened.close(); }
});

test('a voice handoff awaiting acknowledgement at close is reported once and never retried', async t => {
  const { triggers, make, setVoice, arrive, mail, turns, notes } = setup(t);
  triggers.save(rule);
  triggers.enable(rule.id, true);
  setVoice(true, new Promise(() => {}));
  arrive(mail('voice-pending', 'urgent voice signal'));
  await sleep(30);
  assert.equal(notes.length, 1);
  triggers.close();
  const recovered = make();
  t.after(() => recovered.close());
  await sleep(30);
  assert.equal(notes.length, 1);
  assert.equal(turns.length, 0);
  assert.equal(recovered.list().history[0].outcome, 'unconfirmed');
});
