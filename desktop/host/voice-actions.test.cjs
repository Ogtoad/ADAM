const test = require('node:test');
const assert = require('node:assert/strict');
const { voiceHandoff } = require('./voice-actions.cjs');
const { Commands } = require('./commands.cjs');

test('voice resolves an explicit target on the current page and delegates written work once', async () => {
  const calls = [];
  async function call(name, args) {
    calls.push({ name, args });
    if (name === 'canvas.read')
      return {
        id: 'workspace',
        pageId: 'current',
        pages: [
          { id: 'old', blocks: [{ id: 'other' }] },
          { id: 'current', blocks: [{ id: 'selected' }] },
        ],
      };
    assert.equal(name, 'ui.effect');
    return { outcome: 'applied' };
  }
  const dispatches = [];
  const coordinate = async (text, id) => {
    dispatches.push({ text, id });
    return { output: 'Returned by the worker' };
  };
  assert.equal(
    await voiceHandoff('Please highlight paragraph 1.', 'first', call, coordinate),
    'Done.',
  );
  assert.deepEqual(calls.at(-1).args.target.element, { kind: 'block', id: 'selected' });
  assert.equal(dispatches.length, 0);
  assert.equal(
    await voiceHandoff('Draft a note', 'second', call, coordinate),
    'Returned by the worker',
  );
  assert.deepEqual(dispatches, [{ text: 'Draft a note', id: 'second' }]);
});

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
