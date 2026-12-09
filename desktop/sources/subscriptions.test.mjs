// Ports that arrive before their subscription is registered are kept, but never without bound.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_LIMIT, holdPort } from './subscriptions.mjs';

const port = () => ({ closed: false, close() { this.closed = true; } });

test('a waiting port is kept under its id; a second one for the id takes its place', () => {
  const pending = new Map();
  const first = port();
  const second = port();
  holdPort(pending, 'a', first);
  holdPort(pending, 'a', second);
  assert.equal(pending.get('a'), second);
  assert.equal(first.closed, true);
  assert.equal(pending.size, 1);
});

test('past the limit the port that waited longest is closed and let go', () => {
  const pending = new Map();
  const ports = Array.from({ length: PENDING_LIMIT + 3 }, port);
  ports.forEach((item, index) => holdPort(pending, 'id' + index, item));
  assert.equal(pending.size, PENDING_LIMIT);
  assert.deepEqual(ports.slice(0, 3).map(item => item.closed), [true, true, true]);
  assert.equal(ports[3].closed, false);
  assert.equal(pending.has('id0'), false);
  assert.equal(pending.has('id' + (PENDING_LIMIT + 2)), true);
});
