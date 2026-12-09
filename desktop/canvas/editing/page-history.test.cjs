const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { createPageHistory } = require('./page-history.cjs');
const { markdownBlock } = require('../export/export.cjs');

const block = (id, text, kind = 'paragraph') => ({ id, kind, align: 'left', runs: text ? [{ text, marks: [] }] : [] });
const doc = (...blocks) => ({ chapterId: 'c1', chapters: [{ id: 'c1', title: 'Chapter 1', current: true }, { id: 'c2', title: 'Issues' }], pages: [{ id: 'p1', blocks }] });
const history = (extra = {}) => {
  let at = Date.parse('2026-12-08T17:00:00Z');
  const clock = { tick: (ms) => { at += ms; } };
  return { clock, history: createPageHistory({ db: new DatabaseSync(':memory:'), markdown: markdownBlock, now: () => at, ...extra }) };
};

test('a change that takes text off the page keeps it: what was erased is found by its words and given back whole, as Markdown', () => {
  const { history: h } = history();
  const before = doc(block('h', 'Where the Inquiry Begins', 'heading1'), block('a', 'Every inquiry begins with something it takes as given.'), block('b', 'Set membership and entailment answer different questions.'));
  const id = h.record({ before, after: doc(), by: { kind: 'worker', runId: 'run-7' }, revision: 100 });
  assert.equal(h.count(), 1);
  const [found] = h.search({ text: 'entailment MEMBERSHIP' });
  assert.equal(found.id, 'change-' + id);
  assert.deepEqual([found.by, found.session, found.chapter, found.summary, found.revision], ['worker', 'run-7', 'Chapter 1', 'removed 3 blocks', 100]);
  assert.match(found.was, /Set membership and entailment/);
  assert.equal(found.became, undefined);
  assert.deepEqual(h.search({ text: 'entailment owls' }), []);
  const whole = h.get(found.id);
  assert.equal(whole.was, '# Where the Inquiry Begins\n\nEvery inquiry begins with something it takes as given.\n\nSet membership and entailment answer different questions.');
  assert.equal(whole.became, '');
  assert.equal(h.get('change-99'), null);
  // With no words: the latest changes.
  assert.equal(h.search().length, 1);
});

test('a rewrite keeps both sides; a block that only moved or an empty one is no change; whose change it was is kept', () => {
  const { history: h } = history();
  const a = block('a', 'First.'), b = block('b', 'Second.');
  // Moved to another page, and an empty block added: nothing to keep.
  assert.equal(h.record({ before: doc(a, b), after: { ...doc(), pages: [{ id: 'p1', blocks: [b] }, { id: 'p2', blocks: [a, block('e', '')] }] }, by: { kind: 'user' } }), null);
  assert.equal(h.count(), 0);
  h.record({ before: doc(a, b), after: doc(a, block('b', 'Second, rewritten.'), block('c', 'Third.')), by: { kind: 'voice' }, revision: 3 });
  const [found] = h.search({ text: 'rewritten' });
  assert.deepEqual([found.by, found.session, found.summary], ['voice', undefined, 'changed 1 block, added 1 block']);
  const whole = h.get(found.id);
  assert.equal(whole.was, 'Second.');
  assert.equal(whole.became, 'Third.\n\nSecond, rewritten.');
});

test('typing in one block is one change, from what it said first to what it says last; another block, another hand or a pause starts a new one', () => {
  const { history: h, clock } = history();
  const say = (text, by = { kind: 'user' }, id = 'a') => h.record({ before: doc(block(id, last[id] ?? 'Start.')), after: doc(block(id, (last[id] = text))), by });
  const last = {};
  const first = say('Start. A');
  clock.tick(2000);
  assert.equal(say('Start. A longer'), first);
  clock.tick(2000);
  assert.equal(say('Start. A longer sentence.'), first);
  assert.equal(h.count(), 1);
  assert.deepEqual([h.get(first).was, h.get(first).became], ['Start.', 'Start. A longer sentence.']);
  // Another hand on the same block.
  assert.notEqual(say('Rewritten by a session.', { kind: 'worker', runId: 'r1' }), first);
  // The same hand after a long pause.
  const again = say('Typed again.');
  clock.tick(6 * 60_000);
  assert.notEqual(say('Typed again, later.'), again);
  assert.equal(h.count(), 4);
});

test('the oldest changes go when there are more than are kept', () => {
  const { history: h } = history({ limit: 20 });
  for (let i = 0; i < 100; i++) h.record({ before: doc(block('x' + i, 'Text number' + i + 'end')), after: doc(), by: { kind: 'user' } });
  assert.ok(h.count() <= 70, 'cut back as it grows');
  assert.equal(h.search({ text: 'number99end' }).length, 1);
  assert.equal(h.search({ text: 'number3end' }).length, 0);
});

test('word search finds the oldest retained change after two thousand later edits', () => {
  const { history: h } = history();
  const id = h.record({ before: doc(block('old', 'Erased opening sentence.')), after: doc() });
  for (let i = 0; i < 2000; i++) h.record({ before: doc(block('later', 'Later revision ' + i)), after: doc() });
  const [match] = h.search({ text: 'opening sentence', limit: 1 });
  assert.equal(match.id, 'change-' + id);
  assert.equal(h.get(match.id).was, 'Erased opening sentence.');
});
