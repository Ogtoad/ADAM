// The list a whole run of the real-app check takes names parts that exist, each once.
const test = require('node:test');
const assert = require('node:assert/strict');

test('every part a whole check runs is a part of the check, named once', () => {
  const listed = require('../packaging/regression-groups.cjs');
  const { parts } = require('./electron-check.cjs');
  assert.deepEqual(listed.filter((name) => !parts.includes(name)), []);
  assert.equal(new Set(listed).size, listed.length);
});
