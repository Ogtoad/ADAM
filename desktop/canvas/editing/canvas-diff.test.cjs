const test = require('node:test');
const assert = require('node:assert/strict');
const { canvasDiff, authorOf } = require('./canvas-diff.cjs');

const block = (id, text = id) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
const panel = (id, config = {}) => ({ id, kind: 'widget', config, placement: { kind: 'page' } });
const node = (id, more = {}) => ({ id, type: 'text', page: 'p', x: -0.4, y: -0.4, width: 0.4, height: 0.1, ...more });
const doc = (blocks, panels = [], nodes = []) => ({ blocks, panels, nodes });

test('a save that changes nothing has an empty diff', () => {
  const a = doc([block('a')], [panel('w')], [node('n')]);
  assert.deepEqual(canvasDiff(a, structuredClone(a)), {});
});

test('new, rewritten and removed blocks, nodes and panels are named by id', () => {
  const before = doc([block('a'), block('b'), block('gone')], [panel('w', { title: 'One' }), panel('old')], [node('n'), node('turned'), node('dropped')]);
  const after = doc([block('a'), block('b', 'rewritten'), block('new')], [panel('w', { title: 'Two' }), panel('fresh')], [node('n'), node('turned', { turn: 90 }), node('added')]);
  assert.deepEqual(canvasDiff(before, after), {
    added: { blocks: ['new'], panels: ['fresh'], nodes: ['added'] },
    changed: { blocks: ['b'], panels: ['w'], nodes: ['turned'] },
    removed: { blocks: ['gone'], panels: ['old'], nodes: ['dropped'] },
  });
});

test('a node that only moved or was sized is moved, not changed; a block that went to another node is neither', () => {
  const before = doc([{ ...block('a'), node: 'n' }, { ...block('b'), node: 'n' }], [panel('w')], [node('n'), node('w', { type: 'widget' })]);
  const after = doc([{ ...block('b'), node: 'm' }, { ...block('a'), node: 'n' }], [panel('w')], [node('n', { x: 0.1, y: 0.2, width: 0.3 }), node('w', { type: 'widget', page: 'q' }), node('m')]);
  assert.deepEqual(canvasDiff(before, after), { added: { blocks: [], panels: [], nodes: ['m'] }, moved: { nodes: ['n', 'w'] } });
});

test('a long list is cut short and says so', () => {
  const after = doc(Array.from({ length: 60 }, (_, i) => block('b' + i)));
  const diff = canvasDiff(doc([]), after);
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
