import test from 'node:test';
import assert from 'node:assert/strict';

// voice.mjs touches the DOM only inside voiceView; the level rules are plain functions.
globalThis.window ??= {};
const { lineLevel, SHOW_LEVELS } = await import('./voice.mjs');

test('replies, errors and prompts are essential; progress is status; the rest is debug', () => {
  assert.deepEqual(SHOW_LEVELS.map(([id]) => id), ['none', 'essential', 'status', 'debug']);
  // A helper on the Models route speaks through call.report: what it tells the user is a reply too.
  for (const text of ['Helper answered · The timeline is on the canvas now.', 'Helper tells you · The page is written.', 'Helper failed · timed out', 'Nothing thinks for this call · Codex cannot think here', 'Handed over, and nothing thinks for this call', 'Helper finished without an answer', 'A helper needs your answer'])
    assert.equal(lineLevel(text), 'essential', text);
  assert.equal(lineLevel('Tool failed · write_canvas · Unknown block', 'warn'), 'essential');
  assert.equal(lineLevel('Voice connection timed out', 'warn'), 'essential');
  for (const text of ['Listening', 'Connecting', 'Heard a request', 'Helper is working', 'Helper reads the call · claude sonnet', 'Handed to the helper · claude sonnet', 'Thinking on claude default model · Codex cannot think here', 'Tool · write_canvas', 'Speaking a result', 'Call ended', 'Signed in'])
    assert.equal(lineLevel(text), 'status', text);
  for (const text of ['User transcript final', 'Note to voice · ADAM_RESULT', 'Helper tells the voice · context', 'Helper ended its turn · a record', 'Wire · assistant message', 'workspace_layout · ok'])
    assert.equal(lineLevel(text), 'debug', text);
});
