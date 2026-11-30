const test = require('node:test');
const assert = require('node:assert/strict');
const { classify } = require('../voice/intent.cjs');

test('authorizes a concrete spoken deliverable and explicit delegation', () => {
  const work = [
    'Please delegate this task to the text orchestrator now. Have a worker write a short sentence about why the sky is blue.',
    'Could you draft a two sentence project update?',
    'Please prepare a list of three proposed names.',
    'I’d like you to implement the filter for open items.',
    'Assign the task of reviewing the release notes to a worker.',
    'Delegate to a worker: write a note about the release.',
    'Please have a worker draft a note.',
    'Please have the worker explain why the sky is blue.',
    'Write a note about why we are using buses instead of trains.',
    'Write a note about how to cancel the job.',
    'Write a note using the phrase never mind.',
    'Write a note titled: Actually, write a different note.',
    'Write a message containing "cancel that" as an example.',
  ];
  for (const text of work) assert.equal(classify(text).kind, 'work', text);
});

test('keeps ordinary questions, indirect requests, examples, and unbound references conversational', () => {
  const conversation = [
    'Why is the sky blue?',
    'Could you explain why the sky is blue?',
    'How do you actually write a memo?',
    'Why do people say never mind?',
    'What can I do instead, write a note?',
    'What can I do, instead write a note?',
    'How might a user rephrase that, actually write a note?',
    'Can I say: actually, write a note?',
    'Actually, how would I ask, instead write a note?',
    'What is the origin of the phrase, never mind?',
    'Please write a note if I approve.',
    'What would a worker say about this?',
    'Can you tell me about the project?',
    'I was told to draft a project update.',
    'How would you delegate this?',
    'If I asked you to write a note, what would happen?',
    'Draft that again.',
    'Draft a note if I say go.',
    'If I said, actually write a note, how would you respond?',
    'Please delegate this task.',
    'Actually, what makes the sky blue?',
    '"Write a note," she said.',
    '“Draft a note.”',
  ];
  for (const text of conversation) assert.equal(classify(text).kind, 'conversation', text);
});

test('recognizes presentation requests separately from worker assignments', () => {
  for (const text of [
    'Please open the Processes panel.',
    'Could you show paragraph 3?',
    'Search recent changes for README.',
    'What is the worker status?',
  ])
    assert.equal(classify(text).kind, 'presentation', text);
});

test('retracts work before dispatch and extracts a standalone replacement', () => {
  for (const text of [
    'Never mind.',
    'Cancel that.',
    'Please don’t write a note.',
    'Write a note. Never mind.',
    'Draft a note, actually, don’t write it.',
    'Write the old note. Scratch that.',
    'Write the old note. Never mind. How are you?',
    'Write a note about Saturn never mind',
  ])
    assert.equal(classify(text).kind, 'cancel', text);
  for (const text of [
    'Actually, make it about tomorrow.',
    'Write a note about today. No, the other one.',
    'Wait, which task did you hear?',
  ])
    assert.equal(classify(text).kind, 'hold', text);
  for (const text of [
    'Actually, instead write a note about the new release.',
    'Write a note about the old release. Actually, write a note about the new release.',
    'No, write a note about the new release.',
  ])
    assert.deepEqual(classify(text), {
      kind: 'replace',
      text: 'write a note about the new release.',
    });
});
