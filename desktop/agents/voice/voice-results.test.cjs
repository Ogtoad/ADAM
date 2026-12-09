const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoiceResults } = require('./voice-results.cjs');
const { Commands } = require('../../access/commands.cjs');

function setup() {
  const said = [], notes = [], events = [];
  let active = true, broken = false;
  const voice = { active: () => active, say: async (text) => { if (broken) throw Error('speech failed'); said.push(text); }, note: async (text) => { if (broken) throw Error('note failed'); notes.push(text); } };
  return { results: createVoiceResults({ voice, notify: (event) => events.push(event) }), said, notes, events, setActive: (v) => { active = v; }, setBroken: (v) => { broken = v; } };
}

test('every dispatch ends in one report: spoken, noted, or kept for the next call', async () => {
  const { results, said, notes, events, setActive, setBroken } = setup();
  assert.deepEqual(await results.deliver({ dispatchId: 'd1', assignment: 'Summarise', output: 'Here is the summary.', speak: true }), { delivered: true });
  assert.deepEqual(said, ['Here is the summary.']);
  await results.deliver({ dispatchId: 'd2', assignment: 'Draft', error: 'Invalid worker operation grant "x"', speak: true });
  assert.deepEqual(JSON.parse(notes[0].replace(/^ADAM_RESULT /, '')), { dispatchId: 'd2', error: 'Invalid worker operation grant "x"' }, 'a failure is always told, as a note');
  await results.deliver({ dispatchId: 'd3', assignment: 'Quiet', output: '', speak: false });
  assert.match(notes[1], /finished without output/);

  // Nobody is on a call when the work ends.
  setActive(false);
  assert.deepEqual(await results.deliver({ dispatchId: 'd4', assignment: 'Research the feed', output: 'Found three items.', speak: true }), { delivered: false });
  assert.equal(results.waiting(), 1);
  assert.deepEqual(events.at(-1).payload, { dispatchId: 'd4', ok: true, delivered: false, summary: 'Found three items.' });
  // The call is there but the hand-over fails: also kept.
  setActive(true);
  setBroken(true);
  await results.deliver({ dispatchId: 'd5', assignment: 'Other', error: 'Cancelled by the user.', speak: true });
  assert.equal(results.waiting(), 2);
  assert.equal(await results.flush(), 0, 'still failing, still kept');
  setBroken(false);
  assert.equal(await results.flush(), 2);
  assert.equal(results.waiting(), 0);
  const late = notes.slice(-2).map((text) => JSON.parse(text.replace(/^ADAM_RESULT /, '')));
  assert.deepEqual(late[0], { dispatchId: 'd4', output: 'Found three items.', late: true, assignment: 'Research the feed' });
  assert.equal(late[1].error, 'Cancelled by the user.');
  assert.equal(said.length, 1, 'a late result is noted, not spoken out of the blue');
  assert.equal(events.length, 5, 'one finished event per dispatch');
});

test('a command that takes too long is cancelled, answered by name, and its real outcome can be checked', async () => {
  const commands = new Commands({ timeoutMs: 40 });
  let obeyed = false;
  // Waits on something and stops when told to.
  commands.add('wait.obedient', {}, [], (_args, _principal, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { obeyed = true; reject(signal.reason); }, { once: true });
  }));
  // Cannot be interrupted, and completes after the caller has given up.
  commands.add('write.stubborn', {}, [], () => new Promise((resolve) => setTimeout(() => resolve({ panelId: 'p1' }), 90)));
  commands.add('slow.allowed', {}, [], () => new Promise((resolve) => setTimeout(() => resolve('done'), 80)), 'slow.allowed', { timeoutMs: 500 });
  commands.add('quick.fail', {}, [], async () => { throw Error('Unknown block b9'); });
  commands.add('quick.sync', {}, [], () => 7);
  const principal = { id: 'voice', grants: new Set(commands.handlers.keys()) };
  const idOf = (error) => /operation (op-[0-9a-f]+)/.exec(error.message)[1];

  const stopped = await commands.call('wait.obedient', {}, principal).catch((error) => error);
  assert.match(stopped.message, /wait\.obedient did not finish within 0\.04 s and was asked to stop \(operation op-/);
  assert.equal(obeyed, true, 'the handler received the cancel signal');
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(commands.status(idOf(stopped), principal).state, 'cancelled');
  assert.match(commands.status(idOf(stopped), principal).note, /retrying is safe/);

  const unknown = await commands.call('write.stubborn', {}, principal).catch((error) => error);
  assert.equal(commands.status(idOf(unknown), principal).state, 'running', 'not finished yet: do not retry');
  await new Promise((resolve) => setTimeout(resolve, 90));
  const settled = commands.status(idOf(unknown), principal);
  assert.deepEqual([settled.state, settled.result], ['succeeded', '{"panelId":"p1"}'], 'it did complete, and the caller can see with what');
  assert.match(settled.note, /do not run it again/);
  assert.throws(() => commands.status(idOf(unknown), { id: 'someone-else' }), /Unknown operation/);
  assert.throws(() => commands.status('op-nope', principal), /Unknown operation op-nope/);

  assert.equal(await commands.call('slow.allowed', {}, principal), 'done', 'a command may have a longer limit of its own');
  await assert.rejects(commands.call('quick.fail', {}, principal), /Unknown block b9/);
  assert.equal(await commands.call('quick.sync', {}, principal), 7);
});

test('an argument over its limit is refused by name, with both sizes', async () => {
  const commands = new Commands();
  commands.add('model.complete', { system: { type: 'string', maxLength: 10 }, prompt: { type: 'string' } }, ['prompt'], () => 'ok');
  const principal = { id: 'run-1', grants: new Set(['model.complete']) };
  await assert.rejects(commands.call('model.complete', { system: 'x'.repeat(12345), prompt: 'hi' }, principal), /model\.complete\.system is 12,345 characters; at most 10 are accepted/);
  assert.equal(await commands.call('model.complete', { system: 'short', prompt: 'hi' }, principal), 'ok');
});
