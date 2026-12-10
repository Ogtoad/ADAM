import test from 'node:test';
import assert from 'node:assert/strict';
import { History, apply, canon, capture, describe, diff, merge, placeOf } from './history.mjs';

const block = (id, text, extra = {}) => ({ id, kind: 'paragraph', align: 'left', runs: text ? [{ text, marks: [] }] : [], ...extra });
const doc = () => ({
  blockId: null,
  blocks: [block('a', 'Alpha'), block('b', 'Beta'), block('c', 'Gamma'), block('d', 'Delta')],
  panels: [{ id: 'w', kind: 'widget', config: { title: 'W' }, placement: { kind: 'page', blockId: 'a', column: 1, top: 0 } }],
});
// Run an operation on a state and give back the change it made, as main.mjs does around queueOperation.
const change = (state, operation) => { const before = capture(state); operation(state); return diff(before, capture(state)); };
const texts = state => state.blocks.map(item => item.runs.map(run => run.text).join(''));
const same = (a, b) => assert.equal(canon(a), canon(b));

test('an edit is undone and redone from what it did to the model', () => {
  const state = doc();
  const original = structuredClone(state);
  const edit = change(state, s => { s.blocks[1] = { ...s.blocks[1], runs: [{ text: 'Be', marks: [] }, { text: 'ta', marks: [], color: 'blue' }] }; });
  assert.equal(describe(edit), 'text colour');
  const edited = structuredClone(state);
  assert.deepEqual(apply(state, edit, 'before'), { ok: true });
  same(state, original);
  assert.deepEqual(apply(state, edit, 'after'), { ok: true });
  same(state, edited);
});

test('a canvas\'s layout is undone and redone, and named so', () => {
  const state = { ...doc(), canvases: { '': { columns: 3 } } };
  const step = change(state, s => { s.canvases = { '': { columns: 2, separate: true }, x: { columns: 1 } }; });
  assert.equal(describe(step), 'canvas layout');
  assert.deepEqual(apply(state, step, 'before'), { ok: true });
  assert.deepEqual(state.canvases, { '': { columns: 3 } });
  assert.deepEqual(apply(state, step, 'after'), { ok: true });
  assert.deepEqual(state.canvases, { '': { columns: 2, separate: true }, x: { columns: 1 } });
  state.canvases[''] = { columns: 4 };
  assert.deepEqual(apply(state, step, 'before'), { ok: false, reason: 'layout' }, 'changed since: refused');
});

test('a kind of change it has never heard of is undone all the same', () => {
  const state = doc();
  const original = structuredClone(state);
  const edit = change(state, s => { s.blocks[0] = { ...s.blocks[0], kind: 'listItem', level: 2, table: { rows: [['x']] } }; });
  apply(state, edit, 'before');
  same(state, original);
});

test('split, join, delete, insert and moves are put back in place', () => {
  const cases = {
    split: s => s.blocks.splice(1, 1, block('b', 'Be'), block('b2', 'ta')),
    join: s => s.blocks.splice(0, 2, block('a', 'AlphaBeta')),
    delete: s => s.blocks.splice(1, 1),
    insert: s => s.blocks.splice(2, 0, block('n', '')),
    move: s => s.blocks.push(...s.blocks.splice(0, 1)),
    'panel move': s => { s.panels[0] = { ...s.panels[0], placement: { ...s.panels[0].placement, column: 3, top: 0.5 } }; },
    'panel resize': s => { s.panels[0] = { ...s.panels[0], placement: { ...s.panels[0].placement, columnSpan: 2 } }; },
    'close panel': s => s.panels.splice(0, 1),
    'add panel': s => s.panels.push({ id: 'x', kind: 'source', config: {}, placement: { kind: 'workspace' } }),
  };
  for (const [name, operation] of Object.entries(cases)) {
    const state = doc();
    const original = structuredClone(state);
    const edit = change(state, operation);
    const after = structuredClone(state);
    assert.equal(describe(edit), name, name);
    assert.deepEqual(apply(state, edit, 'before'), { ok: true }, name);
    same(state, original);
    assert.deepEqual(apply(state, edit, 'after'), { ok: true }, name);
    same(state, after);
  }
});

test('undoing what made the reader\'s block goes back to the start; a change shows at its first block', () => {
  const state = doc();
  const edit = change(state, s => { s.blocks.push(block('z', '')); s.blockId = 'z'; });
  apply(state, edit, 'before');
  assert.equal(state.blockId, null);
  assert.equal(placeOf(edit, 'after'), 'z');
  assert.equal(placeOf(edit, 'before'), null);
  // A change to a panel on the text shows at the block the panel is anchored to.
  const moved = change(state, s => { s.panels[0] = { ...s.panels[0], placement: { ...s.panels[0].placement, blockId: 'c' } }; });
  assert.equal(placeOf(moved, 'after'), 'c');
  assert.equal(placeOf(moved, 'before'), 'a');
});

test('a change made since by someone else to what the step touched refuses the step', () => {
  const state = doc();
  const edit = change(state, s => { s.blocks[1] = block('b', 'Beta!'); });
  const outside = structuredClone(state);
  outside.blocks[1] = block('b', 'Beta! said the agent');
  assert.deepEqual(apply(outside, edit, 'before'), { ok: false, reason: 'text' });
  same(outside.blocks[1], block('b', 'Beta! said the agent'));
  // Deleted from outside: refused too.
  const gone = structuredClone(state);
  gone.blocks.splice(1, 1);
  assert.equal(apply(gone, edit, 'before').ok, false);
});

test('changes elsewhere are left alone, and a moved block keeps what it holds now', () => {
  const state = doc();
  const moved = change(state, s => s.blocks.push(...s.blocks.splice(0, 1)));
  // Meanwhile an agent writes a new block at the end and edits the moved one.
  state.blocks.push(block('agent', 'From the agent'));
  state.blocks.find(item => item.id === 'a').runs = [{ text: 'Alpha (edited)', marks: [] }];
  assert.deepEqual(apply(state, moved, 'before'), { ok: true });
  assert.deepEqual(texts(state), ['Alpha (edited)', 'Beta', 'Gamma', 'Delta', 'From the agent']);
});

test('typing in one block is one step until a pause, another block or a seal', () => {
  const history = new History({ pause: 1000 });
  const state = doc();
  const type = (id, text, at) => {
    const edit = change(state, s => { const i = s.blocks.findIndex(b => b.id === id); s.blocks[i] = block(id, s.blocks[i].runs[0].text + text); });
    return history.record(edit, { group: 'typing:' + id, at });
  };
  type('a', '1', 0); type('a', '2', 300); type('a', '3', 600);
  assert.equal(history.done.length, 1);
  type('a', '4', 2000);   // after a pause
  assert.equal(history.done.length, 2);
  type('b', 'x', 2100);   // another block
  assert.equal(history.done.length, 3);
  history.seal();
  type('b', 'y', 2200);
  assert.equal(history.done.length, 4);
  assert.equal(history.undoLabel(), 'typing');
  // The first step holds all three letters.
  const first = history.done[0].change.blocks.get('a');
  assert.equal(JSON.parse(first.before.json).runs[0].text, 'Alpha');
  assert.equal(JSON.parse(first.after.json).runs[0].text, 'Alpha123');
});

test('one batch is one step; a consequence joins the step that caused it', () => {
  const history = new History();
  const state = doc();
  history.record(change(state, s => { s.blocks[0] = { ...s.blocks[0], align: 'center' }; }), { batch: 7 });
  history.record(change(state, s => { s.blocks[1] = { ...s.blocks[1], align: 'center' }; }), { batch: 7 });
  assert.equal(history.done.length, 1);
  assert.equal(history.undoLabel(), 'alignment');
  history.record(change(state, s => { s.panels[0] = { ...s.panels[0], placement: { ...s.panels[0].placement, top: 0.25 } }; }), { consequence: true });
  assert.equal(history.done.length, 1);
  const original = doc();
  apply(state, history.peek().change, 'before');
  same(state, original);
  // A consequence with no step of the user's just before it is not the user's to undo.
  history.applied(history.peek());
  assert.equal(history.record(change(state, s => s.blocks.push(block('e', ''))), { consequence: true }), null);
});

test('undo and redo move steps between the stacks; a refused step is dropped; a new change clears redo', () => {
  const history = new History();
  const state = doc();
  const one = history.record(change(state, s => { s.blocks[0] = block('a', 'One'); }));
  const two = history.record(change(state, s => { s.blocks[1] = block('b', 'Two'); }));
  assert.equal(history.peek(), two);
  history.applied(two);
  assert.equal(history.peek(true), two);
  assert.equal(history.redoLabel(), 'typing');
  history.refused(one);
  assert.equal(history.peek(), null);
  assert.equal(history.undoLabel(), null);
  history.record(change(state, s => { s.blocks[2] = block('c', 'Three'); }));
  assert.equal(history.peek(true), null, 'a new change clears what could be redone');
});

test('the stack is bounded and belongs to one book and chapter', () => {
  const history = new History({ limit: 3 });
  const state = doc();
  for (let n = 0; n < 5; n++) history.record(change(state, s => { s.blocks[0] = block('a', 'n' + n); }));
  assert.equal(history.done.length, 3);
  history.scope('book/1');
  assert.equal(history.done.length, 0);
  history.record(change(state, s => { s.blocks[0] = block('a', 'again'); }));
  history.scope('book/1');
  assert.equal(history.done.length, 1);
  history.scope(null);   // locked
  assert.equal(history.done.length, 0);
});

test('merging steps that cancel out leaves nothing, and key order does not matter', () => {
  const a = capture(doc());
  const reordered = doc();
  reordered.blocks[0] = { runs: [{ marks: [], text: 'Alpha' }], align: 'left', kind: 'paragraph', id: 'a' };
  assert.equal(diff(a, capture(reordered)).blocks.size, 0);
  const state = doc();
  const there = change(state, s => { s.blocks[0] = block('a', 'X'); });
  const back = change(state, s => { s.blocks[0] = block('a', 'Alpha'); });
  assert.equal(merge(there, back).blocks.size, 0);
});

test('what the app changes by itself in a panel does not stop the steps that touched it', () => {
  const state = doc();
  const history = new History();
  const step = (change) => { const before = capture(state); change(); return history.record(diff(before, capture(state)), { at: 0 }); };
  const own = (change) => { const before = capture(state); change(); history.absorb(diff(before, capture(state))); };
  step(() => state.panels.push({ id: 'web', kind: 'browser', config: { url: 'https://a' }, placement: { kind: 'page', blockId: 'a', column: 1, top: 0 } }));
  history.seal();
  step(() => { state.panels.at(-1).placement.column = 3; });
  // The browser notes its session on the panel: not a step, not an outside change.
  own(() => { const panel = state.panels.at(-1); panel.config = { ...panel.config, sessionId: 's1', url: 'https://a/' }; });
  const move = history.peek();
  assert.deepEqual(apply(state, move.change, 'before'), { ok: true });
  history.applied(move);
  assert.deepEqual(state.panels.at(-1), { id: 'web', kind: 'browser', config: { url: 'https://a/', sessionId: 's1' }, placement: { kind: 'page', blockId: 'a', column: 1, top: 0 } }, 'the move is undone and the session kept');
  const add = history.peek();
  assert.deepEqual(apply(state, add.change, 'before'), { ok: true });
  assert.equal(state.panels.some(panel => panel.id === 'web'), false);
  history.applied(add);
  assert.deepEqual(apply(state, history.peek(true).change, 'after'), { ok: true }, 'and both can be redone');
  history.applied(history.peek(true), true);
  assert.deepEqual(apply(state, history.peek(true).change, 'after'), { ok: true });
  assert.equal(state.panels.at(-1).placement.column, 3);
  assert.equal(state.panels.at(-1).config.sessionId, 's1');
});

test('a change from outside still stops a step, absorbed changes or not', () => {
  const state = doc();
  const history = new History();
  const before = capture(state);
  state.panels.push({ id: 'web', kind: 'browser', config: { url: 'https://a' }, placement: { kind: 'page', blockId: 'a', column: 1, top: 0 } });
  const step = history.record(diff(before, capture(state)), { at: 0 });
  state.panels.at(-1).config = { url: 'https://elsewhere' };   // an agent, not absorbed
  assert.equal(apply(state, step.change, 'before').ok, false);
});
