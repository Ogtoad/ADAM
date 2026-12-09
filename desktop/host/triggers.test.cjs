const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { LiveSources } = require('../sources/index.js');
const { createTriggers } = require('./triggers.cjs');

const scope = { workspaceId: 'workspace' };
const user = { id: 'local-owner', kind: 'user' };
const shape = { fields: { message: { required: ['subject'], optional: ['sender'] } }, validateEntry: (entry) => typeof entry.subject === 'string' };

function setup(t, note) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-triggers-'));
  const sources = new LiveSources(path.join(dir, 'live.sqlite'), { authorize: () => true });
  t.after(() => { sources.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  sources.registerSource({ id: 'workspace.inbox', scope, schemaId: 'inbox/v1', ...shape });
  sources.registerSource({ id: 'workspace.files', scope, schemaId: 'files/v1', ...shape });
  const turns = [], notes = [];
  let voiceActive = false;
  let finish = [];
  const startTurn = (prompt, id) => new Promise((resolve, reject) => { turns.push({ prompt, id }); finish.push({ resolve, reject }); });
  const file = path.join(dir, 'triggers.json');
  const make = () => createTriggers({ file, sources, user, scope, approved: () => ['workspace.inbox'], startTurn, delayMs: 5,
    voice: { active: () => voiceActive, note: note ?? ((text) => notes.push(text)) } });
  const triggers = make();
  t.after(() => triggers.close());
  const mail = (id, subject, sender = 'ada@example.com') => ({ id, kind: 'message', subject, sender });
  const arrive = (...entries) => sources.apply('workspace.inbox', { batchId: 'b' + Math.random(), changes: entries.map((entry) => ({ op: 'add', entry })) });
  return { triggers, make, sources, turns, notes, arrive, mail, file, done: (value = { output: 'Filed.' }) => finish.shift().resolve(value), setVoice: (value) => { voiceActive = value; } };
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

test('a repeated event has the same id and never starts a second turn, even after a restart', async (t) => {
  const { triggers, make, sources, turns, arrive, mail, done } = setup(t);
  triggers.save({ ...rule, on: ['add', 'update'] });
  triggers.enable('urgent-mail', true);
  arrive(mail('m1', 'urgent report'));
  await sleep(30);
  done();
  await sleep(10);
  assert.equal(turns.length, 1);
  // The connector retries: the entry goes away and comes back unchanged.
  sources.apply('workspace.inbox', { batchId: 'r1', changes: [{ op: 'remove', entryId: 'm1' }] });
  arrive(mail('m1', 'urgent report'));
  await sleep(30);
  assert.equal(turns.length, 1, 'same event id, no duplicate turn');
  triggers.close();
  const again = make();
  t.after(() => again.close());
  assert.equal(again.list().triggers[0].enabled, true, 'the switch is remembered');
  sources.apply('workspace.inbox', { batchId: 'r2', changes: [{ op: 'remove', entryId: 'm1' }] });
  arrive(mail('m1', 'urgent report'));
  await sleep(30);
  assert.equal(turns.length, 1, 'still deduplicated after a restart');
  // A real change to the entry is a new event.
  sources.apply('workspace.inbox', { batchId: 'r3', changes: [{ op: 'update', entry: mail('m1', 'urgent report, revised') }] });
  await sleep(30);
  assert.equal(turns.length, 2);
  again.enable('urgent-mail', false);
  arrive(mail('m9', 'urgent but switched off'));
  await sleep(30);
  assert.equal(turns.length, 2, 'disabled again: nothing fires');
});

test('unread triggers keep their own instructions, and refused voice delivery wakes once', async t => {
  const { triggers, turns, done, setVoice } = setup(t, async () => false);
  const send = id => triggers.signal({ id, name: id, from: id, instruction: 'act on ' + id, events: [{ eventId: id }] });
  setVoice(true);
  send('first');
  await sleep(10);
  assert.equal(turns.length, 1);
  assert.deepEqual(triggers.list().history.map(entry => entry.outcome), ['started']);
  assert.equal(send('first').delivered, false);
  setVoice(false);
  send('mail');
  send('build');
  done();
  await sleep(10);
  assert.equal(turns.length, 2);
  assert.match(turns[1].prompt, /Source: mail[\s\S]*What to do: act on mail[\s\S]*Source: build[\s\S]*What to do: act on build/);
  done();
  await sleep(10);
});
