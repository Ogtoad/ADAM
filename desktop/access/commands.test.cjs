const test = require('node:test');
const assert = require('node:assert/strict');
const { Commands } = require('./commands.cjs');

test('command dispatch checks grants and nested target types before calling a handler', async () => {
  const commands = new Commands();
  let invoked = 0;
  commands.add(
    'show',
    {
      target: {
        type: 'object',
        properties: { kind: { type: 'string', enum: ['block', 'panel'] } },
        required: ['kind'],
      },
    },
    ['target'],
    () => ++invoked,
  );
  const allowed = { grants: new Set(['show']) };
  await assert.rejects(commands.call('show', { target: { kind: 'block' } }, { grants: new Set() }));
  await assert.rejects(commands.call('show', { target: { kind: 'unknown' } }, allowed));
  await assert.rejects(commands.call('show', { target: [] }, allowed));
  assert.equal(await commands.call('show', { target: { kind: 'block' } }, allowed), 1);
});
