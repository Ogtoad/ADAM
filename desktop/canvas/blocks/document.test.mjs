// The run model of the page (document.mjs): text colour applied, removed and merged over runs the
// way marks and links are. These parts need no DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendRun, colourOf, colourRuns, inputEffect, isBlank, pasteLines, sameMarks, splitRuns } from './document.mjs';

const run = (text, marks = [], extra = {}) => ({ text, marks, ...extra });

test('colouring a range splits the runs at its edges and leaves the rest alone', () => {
  const runs = [run('Hello wonderful world')];
  assert.deepEqual(colourRuns(runs, 6, 15, 'red'), [run('Hello '), run('wonderful', [], { color: 'red' }), run(' world')]);
  assert.deepEqual(runs, [run('Hello wonderful world')], 'the input is not changed');
});

test('colour crosses marks and links without losing them, and equal neighbours merge', () => {
  const runs = [run('plain '), run('bold', ['bold']), run(' and '), run('link', [], { link: 'https://example.com/' }), run(' end')];
  const coloured = colourRuns(runs, 2, 19, "blue");
  assert.deepEqual(coloured, [
    run('pl'), run('ain ', [], { color: 'blue' }), run('bold', ['bold'], { color: 'blue' }), run(' and ', [], { color: 'blue' }),
    run('link', [], { link: 'https://example.com/', color: 'blue' }), run(' end'),
  ]);
  assert.equal(colourOf(coloured, 2, 19), "blue");
  assert.equal(colourOf(coloured, 0, 19), null, 'part default, part blue is mixed');
  assert.equal(colourOf(coloured, 19, 23), '', 'uncoloured text has the default');
  // Colouring next to a run of the same colour joins them.
  assert.deepEqual(colourRuns([run('ab', [], { color: 'red' }), run('cd')], 2, 4, 'red'), [run('abcd', [], { color: 'red' })]);
});

test('Default removes the colour and merges the text back into its neighbours', () => {
  const coloured = colourRuns([run('one two three')], 4, 7, 'green');
  assert.deepEqual(colourRuns(coloured, 0, 13, ''), [run('one two three')]);
  assert.deepEqual(colourRuns(coloured, 4, 7, null), [run('one two three')]);
  // Recolouring part of a coloured stretch splits it into the two colours.
  assert.deepEqual(colourRuns(coloured, 5, 7, 'purple'), [run('one '), run('t', [], { color: 'green' }), run('wo', [], { color: 'purple' }), run(' three')]);
});

test('a formula keeps its colour and stays one unit; colour takes part in merging and splitting', () => {
  const runs = colourRuns([run('a '), run('x^2', ['math']), run(' b')], 0, 7, 'orange');
  assert.deepEqual(runs, [run('a ', [], { color: 'orange' }), run('x^2', ['math'], { color: 'orange' }), run(' b', [], { color: 'orange' })]);
  assert.equal(sameMarks(run('a', [], { color: 'red' }), run('b', [], { color: 'red' })), true);
  assert.equal(sameMarks(run('a', [], { color: 'red' }), run('b')), false);
  const merged = [];
  appendRun(merged, run('a', [], { color: undefined }));
  appendRun(merged, run('b'));
  assert.deepEqual(merged, [run('ab')], 'an empty colour is no colour');
  // Splitting a block (Enter, or a page break) keeps the colour on both halves.
  assert.deepEqual(splitRuns([run('abcd', ['italic'], { color: 'grey' })], 2), [[run('ab', ['italic'], { color: 'grey' })], [run('cd', ['italic'], { color: 'grey' })]]);
});

test('a block is blank when it has no text and is not drawn', () => {
  assert.equal(isBlank({ kind: 'paragraph', runs: [] }), true);
  assert.equal(isBlank({ kind: 'paragraph', runs: [run('')] }), true);
  assert.equal(isBlank({ kind: 'paragraph', runs: [run('x')] }), false);
  assert.equal(isBlank({ kind: 'image', runs: [] }), false);
  assert.equal(isBlank({ kind: 'table', runs: [], rows: [[[]]] }), false, 'a table is content, though its runs are empty');
});

test('over a selection that spans blocks, only text and deletions take the selection away', () => {
  const marks = ['bold', 'italic', 'underline'];
  const across = type => inputEffect(type, marks).across;
  assert.equal(across('insertText'), 'replace');
  assert.equal(across('insertFromPaste'), 'replace');
  assert.equal(across('insertReplacementText'), 'replace');
  assert.equal(across('insertParagraph'), 'split');
  assert.equal(across('deleteContentBackward'), 'delete');
  assert.equal(across('deleteByCut'), 'delete');
  assert.deepEqual(across('formatBold'), { mark: 'bold' });
  assert.deepEqual(across('formatItalic'), { mark: 'italic' });
  assert.deepEqual(across('formatUnderline'), { mark: 'underline' });
  assert.equal(across('formatStrikeThrough'), null, 'a format the document has no mark for changes nothing');
  assert.equal(across('formatIndent'), null);
  assert.equal(across('insertCompositionText'), 'compose');
  assert.equal(across('somethingNew'), null);
});

test('a deletion at the edge of a block, by a letter, a word or a line, joins blocks', () => {
  const edge = type => inputEffect(type).edge;
  for (const type of ['deleteContentBackward', 'deleteWordBackward', 'deleteSoftLineBackward', 'deleteHardLineBackward']) assert.equal(edge(type), 'backward', type);
  for (const type of ['deleteContentForward', 'deleteWordForward', 'deleteSoftLineForward', 'deleteHardLineForward']) assert.equal(edge(type), 'forward', type);
  for (const type of ['deleteByCut', 'deleteContent', 'insertText', 'deleteCompositionText']) assert.equal(edge(type), null, type);
});

test('pasted lines: the first joins the text before, the last the text after, each between is a block', () => {
  let made = 0;
  const make = before => ({ id: 'new' + (++made), kind: 'paragraph', align: before.align, runs: [] });
  const block = { id: 'a', kind: 'heading2', align: 'center', runs: [run('Hello ', ['bold']), run('world')] };
  const { blocks, caret } = pasteLines(block, 6, 6, 'one\r\ntwo\nthree', make);
  assert.deepEqual(blocks, [
    { id: 'a', kind: 'heading2', align: 'center', runs: [run('Hello ', ['bold']), run('one')] },
    { id: 'new1', kind: 'paragraph', align: 'center', runs: [run('two')] },
    { id: 'new2', kind: 'paragraph', align: 'center', runs: [run('threeworld')] },
  ]);
  assert.equal(caret, 5, 'the caret goes after the last pasted line');
  assert.deepEqual(block.runs, [run('Hello ', ['bold']), run('world')], 'the input is not changed');
});

test('pasted lines replace what was selected, and an empty line is an empty block', () => {
  const make = () => ({ id: 'n', kind: 'paragraph', align: 'left', runs: [] });
  const { blocks, caret } = pasteLines({ id: 'a', kind: 'paragraph', align: 'left', runs: [run('abcdef')] }, 2, 4, 'X\n', make);
  assert.deepEqual(blocks.map(item => item.runs), [[run('abX')], [run('ef')]]);
  assert.equal(caret, 0);
});

test('a code block keeps pasted lines as its own text', () => {
  const { blocks, caret } = pasteLines({ id: 'c', kind: 'code', align: 'left', runs: [run('a();')] }, 4, 4, '\nb();\nc();', () => { throw Error('no new block'); });
  assert.deepEqual(blocks, [{ id: 'c', kind: 'code', align: 'left', runs: [run('a();\nb();\nc();')] }]);
  assert.equal(caret, 14);
});
