const test = require('node:test');
const assert = require('node:assert/strict');
const { canvasDiff, authorOf } = require('./canvas-diff.cjs');

const block = (id, text = id) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
const panel = (id, config = {}, placement = { kind: 'page', pageId: 'p1', column: 1, top: 0 }) => ({ id, kind: 'widget', config, placement });
const doc = (pages, panels = []) => ({ pages: pages.map((blocks, i) => ({ id: 'p' + (i + 1), blocks })), panels });

test('a save that changes nothing has an empty diff', () => {
  const a = doc([[block('a')]], [panel('w')]);
  assert.deepEqual(canvasDiff(a, structuredClone(a)), {});
});

test('new, rewritten and removed blocks and panels are named by id', () => {
  const before = doc([[block('a'), block('b'), block('gone')]], [panel('w', { title: 'One' }), panel('old')]);
  const after = doc([[block('a'), block('b', 'rewritten'), block('new')]], [panel('w', { title: 'Two' }), panel('fresh')]);
  assert.deepEqual(canvasDiff(before, after), {
    added: { blocks: ['new'], panels: ['fresh'] },
    changed: { blocks: ['b'], panels: ['w'] },
    removed: { blocks: ['gone'], panels: ['old'] },
  });
});

test('a block moved to another page and a panel moved on the page are not changes', () => {
  const before = doc([[block('a'), block('b')], []], [panel('w')]);
  const after = doc([[block('a')], [block('b')]], [panel('w', {}, { kind: 'page', pageId: 'p2', column: 2, top: .5 })]);
  assert.deepEqual(canvasDiff(before, after), {});
});

test('a long list is cut short and says so', () => {
  const after = doc([Array.from({ length: 60 }, (_, i) => block('b' + i))]);
  const diff = canvasDiff(doc([[]]), after);
  assert.equal(diff.added.blocks.length, 50);
  assert.equal(diff.truncated, true);
});

test('the author is the window, the voice, a helper run, a client, a widget, or the host', () => {
  assert.deepEqual(authorOf({ id: 'local-owner', window: true }), { kind: 'user' });
  assert.deepEqual(authorOf({ id: 'voice', kind: 'voice' }), { kind: 'voice' });
  assert.deepEqual(authorOf({ id: 'r1', kind: 'worker', runId: 'r1' }), { kind: 'worker', runId: 'r1' });
  assert.deepEqual(authorOf({ id: 'c', kind: 'client' }), { kind: 'client' });
  assert.deepEqual(authorOf({ id: 'local-owner' }), { kind: 'host' });
  assert.deepEqual(authorOf(undefined), { kind: 'host' });
});
