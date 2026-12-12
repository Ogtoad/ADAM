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

test('the argument names models give in place of a command\'s own are taken as meant', async () => {
  const commands = new Commands();
  commands.add('sessions.history', { text: { type: 'string' } }, [], (a) => a);
  commands.add('call.report', { text: { type: 'string' }, speak: { type: 'boolean' } }, ['text'], (a) => a);
  commands.add('other', { text: { type: 'string' } }, [], (a) => a);
  const who = { grants: new Set(['sessions.history', 'call.report', 'other']) };
  assert.deepEqual(await commands.call('sessions.history', { query: 'set theory' }, who), { text: 'set theory' });
  assert.deepEqual(await commands.call('call.report', { speak: 'Done.' }, who), { text: 'Done.', speak: true });
  assert.deepEqual(await commands.call('call.report', { text: 'Hi', speak: false }, who), { text: 'Hi', speak: false });
  await assert.rejects(commands.call('other', { query: 'x' }, who), /Unknown argument query/);
});
