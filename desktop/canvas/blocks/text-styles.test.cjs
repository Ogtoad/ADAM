const test = require('node:test');
const assert = require('node:assert/strict');
const { RUN_STYLES, TEXT_FONTS, TEXT_SIZES, checkFont, checkSize } = require('./text-styles.mjs');
const { markdownToBlocks, runsMarkdown } = require('../editing/canvas-write.cjs');
const { validate } = require('./canvas.cjs');
const { toHtml, toMarkdown } = require('../export/export.cjs');

test('a run\'s size and font are names, checked, and an unknown one is named with the list', () => {
  assert.deepEqual(RUN_STYLES, { size: Object.keys(TEXT_SIZES), font: Object.keys(TEXT_FONTS) });
  assert.equal(checkSize('large'), 'large');
  assert.equal(checkSize(''), undefined);
  assert.throws(() => checkSize('enormous'), /Unknown text size "enormous"\. Sizes: small, large, larger, huge/);
  assert.throws(() => checkFont('comic'), /Unknown text font "comic"\. Fonts: serif, sans, mono, rounded, slab, hand/);
});

test('size and font are written and read as Markdown, alone, together and with a colour', () => {
  const [block] = markdownToBlocks('Plain [big **bold**]{size=large font=sans} and [red small]{color=red size=small} and <span data-font="hand">hand</span>.');
  assert.deepEqual(block.runs, [
    { text: 'Plain ', marks: [] },
    { text: 'big ', marks: [], size: 'large', font: 'sans' },
    { text: 'bold', marks: ['bold'], size: 'large', font: 'sans' },
    { text: ' and ', marks: [] },
    { text: 'red small', marks: [], color: 'red', size: 'small' },
    { text: ' and ', marks: [] },
    { text: 'hand', marks: [], font: 'hand' },
    { text: '.', marks: [] },
  ]);
  assert.equal(runsMarkdown(block.runs), 'Plain [big **bold**]{size=large font=sans} and [red small]{color=red size=small} and [hand]{font=hand}.');
  assert.deepEqual(markdownToBlocks(runsMarkdown(block.runs))[0].runs, block.runs, 'and back');
  assert.throws(() => markdownToBlocks('[x]{size=enormous}'), /Unknown text size/);
  // (Square brackets that are not a style stay text.)
  assert.deepEqual(markdownToBlocks('An [aside]{note}.')[0].runs, [{ text: 'An [aside]{note}.', marks: [] }]);
});

test('the export keeps a size and a font: inline HTML in Markdown, read back by name; inline CSS in HTML', () => {
  const runs = [{ text: 'A ', marks: [] }, { text: 'headline', marks: [], size: 'huge', font: 'slab' }];
  const doc = { title: 'T', what: 'chapter', chapters: [{ title: 'T', blocks: [{ id: 'a', kind: 'paragraph', align: 'left', runs }] }] };
  const markdown = toMarkdown(doc).toString('utf8');
  assert.match(markdown, /<span data-size="huge" data-font="slab" style="font-size: 2\.2em; font-family: Rockwell[^"]*">headline<\/span>/);
  assert.deepEqual(markdownToBlocks(markdown.split('\n').find((line) => line.includes('headline')))[0].runs, runs, 'what the export wrote reads back');
  assert.match(toHtml(doc).toString('utf8'), /<span style="font-size: 2\.2em; font-family: Rockwell[^"]*">headline<\/span>/);
});

test('the store takes a size and a font by name and refuses another', () => {
  const canvas = (run) => ({ id: 'c', revision: 1, pages: [{ id: 'p' }], nodes: [{ id: 'n', type: 'text', page: 'p', x: -0.4, y: -0.4, width: 0.4, height: 0.1 }], blocks: [{ id: 'a', node: 'n', kind: 'paragraph', align: 'left', runs: [{ text: 'x', marks: [], ...run }] }], panels: [] });
  if (typeof validate !== 'function') return;
  validate(canvas({ size: 'small', font: 'mono' }));
  assert.throws(() => validate(canvas({ size: 'tiny' })), /Unknown text size/);
});
