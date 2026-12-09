const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { createVoiceMemory } = require('./voice-memory.cjs');

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-memory-'));
  // Every database opened here is closed before the folder is removed (an open file cannot be deleted on Windows).
  const opened = [];
  const database = (file) => { const db = new DatabaseSync(file); opened.push(db); return db; };
  t.after(() => { for (const db of opened) try { db.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const file = path.join(dir, 'workspace.sqlite');
  let clock = Date.parse('2026-11-29T10:00:00Z');
  const open = () => createVoiceMemory({ db: database(file), redact: (text) => text.split('sk_live_secret').join('**************'), now: () => new Date(clock += 60_000) });
  return { open };
}

test('conversation and notes outlast a restart and brief the helper at the next call', (t) => {
  const { open } = setup(t);
  const memory = open();
  assert.deepEqual(memory.briefing(), { recap: '', snapshot: '' }, 'nothing to say on the very first call');
  memory.record({ call: 'c1', role: 'user', text: 'Call me Ada. I am writing the release notes.' });
  memory.record({ call: 'c1', role: 'action', text: 'write_canvas {"markdown":"# Release notes"}' });
  memory.record({ call: 'c1', role: 'assistant', text: 'The outline is on the canvas now, key sk_live_secret.' });
  assert.equal(memory.record({ role: 'system', text: 'x' }), false);
  const note = memory.remember({ text: 'The user is Ada and prefers short answers.' });

  const later = open();   // a new process
  const { recap, snapshot } = later.briefing({ snapshot: ['2 pages; showing page 1 "Release notes"'] });
  assert.match(recap, /^Your memory of this workspace from earlier calls \(background, not a new request\)/);
  assert.match(recap, new RegExp('- \\[' + note.id + '\\] The user is Ada'));
  assert.match(recap, /\n2026-11-29\n10:01 User: Call me Ada/, 'one date line, then times');
  assert.match(recap, /\n10:02 You did: write_canvas/);
  assert.match(recap, /You said: The outline is on the canvas now/);
  assert.equal(snapshot, 'The workspace right now:\n- 2 pages; showing page 1 "Release notes"');
  assert(!recap.includes('sk_live_secret'), 'wallet values never enter the memory');
  assert.deepEqual(later.seed(6, 20), [{ role: 'user', text: 'Call me Ada. I am wr' }, { role: 'assistant', text: 'The outline is on th' }], 'the voice gets spoken turns only');
});

test('notes can be replaced, forgotten and searched; the user can clear it all', (t) => {
  const memory = setup(t).open();
  const note = memory.remember({ text: 'Deploys happen on Fridays.' });
  assert.equal(memory.remember({ id: note.id, text: 'Deploys happen on Thursdays.' }).text, 'Deploys happen on Thursdays.');
  assert.throws(() => memory.remember({ id: 'nope', text: 'x' }), /Unknown note nope/);
  assert.throws(() => memory.remember({ text: ' ' }), /say what to remember/);
  assert.throws(() => memory.remember({ text: 'x'.repeat(700) }), /under 600 characters/);
  for (const text of ['We talked about the terminal check.', 'Then about fonts.', 'The terminal still times out.']) memory.record({ role: 'user', text });
  const found = memory.recall({ query: 'TERMINAL' });
  assert.deepEqual(found.conversation.map((turn) => turn.text), ['We talked about the terminal check.', 'The terminal still times out.']);
  assert.deepEqual(memory.recall({ query: 'thursdays' }).notes.map((n) => n.id), [note.id]);
  assert.equal(memory.recall().conversation.length, 3);
  assert.deepEqual(memory.summary().notes.length, 1);
  assert.deepEqual(memory.summary({ includeConversation: true }).conversation.map(turn => turn.text), memory.recall().conversation.map(turn => turn.text));
  assert.equal(memory.summary().turns, 3);
  for (let i = 0; i < 101; i++) memory.record({ role: 'user', text: 'page entry ' + i });
  const latest = memory.summary({ includeConversation: true });
  const older = memory.summary({ includeConversation: true, before: latest.before });
  assert.equal(latest.conversation.length, 100);
  assert.equal(older.conversation.length, 4);
  assert.equal(older.before, undefined);
  assert.equal(new Set([...older.conversation, ...latest.conversation].map(turn => turn.id)).size, 104);
  memory.clear('history');
  assert.equal(memory.summary().turns, 0);
  assert.equal(memory.summary().notes.length, 1);
  assert.deepEqual(memory.forget(note.id), { forgotten: note.id });
  assert.throws(() => memory.forget(note.id), /Unknown note/);
  assert.deepEqual(memory.briefing(), { recap: '', snapshot: '' });
});

test('a long history is cut to the newest turns in the briefing', (t) => {
  const memory = setup(t).open();
  for (let i = 0; i < 80; i++) memory.record({ role: i % 2 ? 'assistant' : 'user', text: 'Turn number ' + i + ' ' + 'word '.repeat(90) });
  const briefing = memory.briefing({ snapshot: ['Time now: x'] }).recap;
  assert(briefing.length <= 6000 - 1500, 'room is left for the snapshot');
  assert.match(briefing, /Turn number 79/);
  assert.doesNotMatch(briefing, /Turn number 40 /);
});

test('the recap is the same text on two starts with nothing new, whatever the workspace looks like', (t) => {
  const { open } = setup(t);
  const memory = open();
  memory.record({ call: 'c1', role: 'user', text: 'Plan the launch.' });
  memory.record({ call: 'c1', role: 'assistant', text: 'Drafted a plan on page 2.' });
  memory.remember({ text: 'The launch is in March.' });
  const first = open().briefing({ snapshot: ['3 pages', 'Time now: 2026-11-29T10:05:00Z'] });
  const second = open().briefing({ snapshot: ['4 pages; showing page 4 "' + 'long title '.repeat(200) + '"', 'Time now: 2026-11-29T11:30:00Z'] });
  assert.equal(second.recap, first.recap, 'no clock and no workspace state in the recap');
  assert.notEqual(second.snapshot, first.snapshot);
  assert(second.snapshot.length <= 1500);
  // New activity changes the recap, and only by what was added at its end.
  memory.record({ call: 'c2', role: 'user', text: 'Move it to April.' });
  const third = open().briefing({ snapshot: ['3 pages'] });
  assert(third.recap.startsWith(first.recap), 'the earlier recap is a prefix of the new one');
  assert.match(third.recap, /User: Move it to April\.$/);
});

test('the helper thread record is kept with the book and clearing the memory discards it', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-memory-'));
  const opened = [];
  const database = (file) => { const db = new DatabaseSync(file); opened.push(db); return db; };
  t.after(() => { for (const db of opened) try { db.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  let stored;
  const helperDoc = { read: () => { if (stored === undefined) throw Object.assign(Error('none'), { code: 'ENOENT' }); return stored; }, write: (value) => { stored = value; } };
  const memory = createVoiceMemory({ db: database(path.join(dir, 'w.sqlite')), helperDoc });
  assert.equal(memory.helperThread(), null);
  memory.saveHelperThread({ threadId: 'th-1', fingerprint: 'f', created: 1, lastActive: 2, ended: 'user' });
  assert.equal(memory.helperThread().threadId, 'th-1');
  memory.clear('history');
  assert.deepEqual(memory.helperThread(), { threadId: 'th-1', fingerprint: 'f', created: 1, lastActive: 2, ended: 'user', discard: true });
  assert.equal(createVoiceMemory({ db: database(path.join(dir, 'w.sqlite')) }).helperThread(), null, 'no document, no record');
});

test('each call is kept with the tools it started with, and the difference to the call before can be told', (t) => {
  const { open } = setup(t);
  const memory = open();
  assert.match(memory.tools().note, /No call has been recorded/);
  memory.recordCall({ call: 'c1', tools: ['recall', 'write_canvas', 'run_command'] });
  const first = memory.tools();
  assert.deepEqual(first.current.tools, ['recall', 'run_command', 'write_canvas']);
  assert.match(first.note, /nothing earlier to compare/);
  memory.recordCall({ call: 'c2', tools: ['recall', 'write_canvas', 'run_command'] });
  assert.deepEqual(memory.tools().sincePreviousCall.added.concat(memory.tools().sincePreviousCall.removed), [], 'the same tools: nothing changed');
  assert.equal(memory.tools().lastChange, null);
  // After a restart, a call with one tool more and one fewer.
  const later = open();
  later.recordCall({ call: 'c3', tools: ['recall', 'write_canvas', 'tool_changes', 'tool_changes'] });
  const report = later.tools();
  assert.equal(report.recorded, 3);
  assert.deepEqual([report.sincePreviousCall.added, report.sincePreviousCall.removed], [['tool_changes'], ['run_command']]);
  assert.deepEqual([report.lastChange.added, report.lastChange.removed], [['tool_changes'], ['run_command']]);
  later.recordCall({ call: 'c4', tools: ['recall', 'write_canvas', 'tool_changes'] });
  assert.deepEqual(later.tools().sincePreviousCall.added, [], 'no change since the previous call');
  assert.deepEqual(later.tools().lastChange.added, ['tool_changes'], 'but the last change is still told');
  assert.equal(later.recordCall({ tools: ['x'] }), false);
  later.clear('history');
  assert.match(later.tools().note, /No call has been recorded/);
});
