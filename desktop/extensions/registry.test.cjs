const test = require('node:test');
const assert = require('node:assert/strict');
const { MountRegistry } = require('./registry.cjs');

const state = { kind: 'state', type: 'example.rows/v1' };
const rows = { id: 'rows', activate(ctx, inputs) {
  ctx.provide('rows', { ...state, value: inputs });
} };

test('mount identity and binding contracts are local to the book and activation', () => {
  const book = new MountRegistry();
  const other = new MountRegistry();
  const first = book.mount('work', rows, ['work']);
  book.mount('home', rows, ['home']);
  other.mount('work', rows, ['other book']);
  const target = { mountId: 'work', name: 'rows' };
  const consumer = book.mount('table', { id: 'table', activate(ctx) {
    ctx.provide('model', { ...state, value: ctx.bind(target, state) });
  } });
  assert.deepEqual(book.resolve({ mountId: 'table', name: 'model' }, state), ['work']);
  assert.deepEqual(other.resolve(target, state), ['other book']);
  assert.throws(() => book.resolve(target, { ...state, kind: 'request' }), /Incompatible/);
  assert.throws(() => first.dispose(), /table still depends/);
  assert.throws(() => book.mount('work', rows), /Duplicate/);
  consumer.dispose();
  first.dispose();
  book.mount('work', rows, ['replacement']);
  first.dispose();
  assert.deepEqual(book.resolve(target, state), ['replacement']);
  book.close();
  assert.deepEqual(other.resolve(target, state), ['other book']);
  other.close();
});

test('projections replay existing ports and roll back partial registration exactly once', () => {
  const book = new MountRegistry();
  const events = [];
  book.mount('a', rows);
  const stop = book.watch(state, { add({ mountId, name }) {
    if (name === 'invalid') throw Error('Unsupported projection');
    events.push('add:' + mountId);
    return () => events.push('remove:' + mountId);
  } });
  assert.throws(() => book.mount('b', { id: 'bad', activate(ctx) {
    ctx.onDispose(() => events.push('dispose:b'));
    ctx.provide('rows', { ...state, value: [] });
    ctx.provide('invalid', { ...state, value: [] });
  } }), /Unsupported projection/);
  assert.deepEqual(events, ['add:a', 'add:b', 'remove:b', 'dispose:b']);
  assert.deepEqual(book.ports({ mountId: 'b' }), []);
  stop();
  stop();
  book.close();
  assert.equal(events.at(-1), 'remove:a');
});

test('book close releases consumers first and finishes cleanup even after a failure', () => {
  const events = [];
  const book = new MountRegistry();
  book.mount('producer', { id: 'producer', activate(ctx) {
    ctx.provide('rows', { ...state, value: [] });
    ctx.onDispose(() => events.push('producer'));
  } });
  book.mount('consumer', { id: 'consumer', activate(ctx) {
    ctx.bind({ mountId: 'producer', name: 'rows' }, state);
    ctx.onDispose(() => events.push('consumer'));
    ctx.onDispose(() => { throw Error('cleanup failure'); });
  } });
  assert.throws(() => book.close(), /cleanup failure/);
  assert.deepEqual(events, ['consumer', 'producer']);
  assert.deepEqual(book.ports(), []);
  assert.throws(() => book.mount('new', rows), /closed/);
  book.close();
});

test('mount lifetime and consumer attachment cancel independently', () => {
  const book = new MountRegistry();
  let mountSignal, projectionSignal;
  const mount = book.mount('usage', { id: 'usage', activate(ctx) {
    mountSignal = ctx.signal;
    ctx.provide('rows', { ...state, value: [] });
  } });
  const stop = book.watch(state, { add(_ref, _value, signal) {
    projectionSignal = signal;
    return () => assert.equal(signal.aborted, true);
  } });
  stop();
  assert.equal(projectionSignal.aborted, true);
  assert.equal(mountSignal.aborted, false);
  mount.dispose();
  assert.equal(mountSignal.aborted, true);
  book.close();
});
