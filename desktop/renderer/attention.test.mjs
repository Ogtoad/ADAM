import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttention, KINDS, rank } from './attention.mjs';

test('what is attended reaches every listener until it stops listening', () => {
  const bus = createAttention({ now: () => 0 });
  const heard = [];
  const stop = bus.on(event => heard.push(event));
  const node = {};
  assert.equal(bus.attend({ node, kind: 'arrived', by: { kind: 'voice' } }), true);
  assert.deepEqual(heard, [{ node, point: null, kind: 'arrived', by: { kind: 'voice' } }]);
  stop();
  bus.attend({ node: {}, kind: 'arrived' });
  assert.equal(heard.length, 1);
});

test('the same kind at the same element again within the quiet time is one thing', () => {
  let t = 0;
  const bus = createAttention({ now: () => t, quiet: 2500 });
  const heard = [];
  bus.on(event => heard.push(event.kind));
  const panel = {}, other = {};
  assert.equal(bus.attend({ node: panel, kind: 'work' }), true);
  t = 1000;
  assert.equal(bus.attend({ node: panel, kind: 'work' }), false, 'a stream of output is one look');
  assert.equal(bus.attend({ node: other, kind: 'work' }), true, 'another element is another thing');
  assert.equal(bus.attend({ node: panel, kind: 'updated' }), true, 'so is another kind');
  t = 2600;
  assert.equal(bus.attend({ node: panel, kind: 'work' }), true, 'and the same again later');
  assert.deepEqual(heard, ['work', 'work', 'updated', 'work']);
});

test('a pointing, a need and a place are never dropped', () => {
  const bus = createAttention({ now: () => 0 });
  let count = 0;
  bus.on(() => count++);
  const node = {};
  for (const kind of ['pointed', 'pointed', 'needs-you', 'needs-you']) assert.equal(bus.attend({ node, kind }), true);
  assert.equal(bus.attend({ point: { x: 1, y: 2 }, kind: 'interacted' }), true);
  assert.equal(bus.attend({ point: { x: 1, y: 2 }, kind: 'interacted' }), true);
  assert.equal(count, 6);
});

test('an unknown kind, or nowhere to look, is refused; a failing listener stops nobody', () => {
  const bus = createAttention({ now: () => 0 });
  const heard = [];
  bus.on(() => { throw Error('listener'); });
  bus.on(event => heard.push(event.kind));
  assert.equal(bus.attend({ node: {}, kind: 'glance' }), false);
  assert.equal(bus.attend({ kind: 'work' }), false);
  assert.equal(bus.attend({ node: {}, kind: 'work' }), true);
  assert.deepEqual(heard, ['work']);
});

test('kinds are ranked, most pressing first', () => {
  assert.deepEqual(KINDS, ['needs-you', 'pointed', 'arrived', 'work', 'updated', 'interacted']);
  assert(rank('needs-you') < rank('pointed') && rank('pointed') < rank('arrived') && rank('arrived') < rank('work'));
  assert(rank('interacted') < rank('nothing'));
});
