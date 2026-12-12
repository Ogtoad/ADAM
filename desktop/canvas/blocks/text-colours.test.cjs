// Text colour through the host: the palette from the design tokens, the Markdown spelling agents
// read and write ([text]{color=name}), the canvas store, page.read, the overview, search and export.
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { palette, names, checkColour } = require('./text-colours.cjs');
const { registerCanvasWrite, markdownToBlocks, inlineRuns, runsMarkdown } = require('../editing/canvas-write.cjs');
const { registerBlockEdit } = require('../editing/logical-edit.cjs');
const { overviewOf } = require('../layout/canvas-view.cjs');
const { Canvas } = require('./canvas.cjs');
const { build } = require('../export/export.cjs');

const run = (text, marks = [], extra = {}) => ({ text, marks, ...extra });
const luminance = (hex) => {
  const [r, g, b] = hex.match(/\w\w/g).map((pair) => parseInt(pair, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the palette is read from tokens.css and every colour is readable on black and on the white export', () => {
  assert.ok(names().length >= 5 && names().includes('grey'), names().join());
  for (const entry of palette()) {
    assert.ok(contrast(entry.screen, '#000000') >= 4.5, entry.name + ' on the page');
    assert.ok(contrast(entry.screen, '#141413') >= 4.5, entry.name + ' on a menu');
    assert.ok(contrast(entry.print, '#ffffff') >= 4.5, entry.name + ' printed');
    assert.notEqual(entry.screen, entry.print);
  }
  assert.throws(() => checkColour('pink'), new RegExp('Unknown text colour "pink". Colours: ' + names().join(', ')));
  assert.equal(checkColour(''), undefined);
});

test('[text]{color=name} is read into runs, nests with marks and links, and an unknown name is a named error', () => {
  assert.deepEqual(inlineRuns('a [warm]{color=red} b'), [run('a '), run('warm', [], { color: 'red' }), run(' b')]);
  assert.deepEqual(inlineRuns('[**Note:** see [the log](https://example.com/log)]{color=blue}.'), [
    run('Note:', ['bold'], { color: 'blue' }), run(' see ', [], { color: 'blue' }), run('the log', [], { link: 'https://example.com/log', color: 'blue' }), run('.'),
  ]);
  assert.deepEqual(inlineRuns('**[x]{color=green}** and <u>under</u>'), [run('x', ['bold'], { color: 'green' }), run(' and '), run('under', ['underline'])]);
  assert.deepEqual(inlineRuns('<span data-color="purple" style="color: #6b3fc4">p</span>'), [run('p', [], { color: 'purple' })], 'the Markdown export\'s spelling reads back');
  assert.deepEqual(inlineRuns('[not a colour] {color=red} [link](https://example.com/)'), [run('[not a colour] {color=red} '), run('link', [], { link: 'https://example.com/' })]);
  assert.throws(() => markdownToBlocks('[x]{color=chartreuse}'), /Unknown text colour "chartreuse". Colours: red, /);
});

test('runs go to Markdown and back unchanged', () => {
  const runs = [run('Plain '), run('bold', ['bold'], { color: 'red' }), run(' and ', [], { color: 'red' }), run('both', ['bold', 'italic'], { color: 'red' }),
    run(' then '), run('a link', ['underline'], { link: 'https://example.com/', color: 'orange' }), run(' '), run('x^2', ['math'], { color: 'grey' }), run(' and '), run('code', ['code'], { color: 'green' })];
  const markdown = runsMarkdown(runs);
  assert.equal(markdown, 'Plain [**bold** and **_both_**]{color=red} then [[<u>a link</u>](https://example.com/)]{color=orange} [$x^2$]{color=grey} and [`code`]{color=green}');
  assert.deepEqual(inlineRuns(markdown), runs);
});

function fixture() {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const commands = new Map();
  const add = (name, schema, required, fn, description) => commands.set(name, { fn, description });
  const save = async ({ baseRevision, canvas: doc }) => canvas.save({ baseRevision, canvas: doc });
  registerCanvasWrite({ add, canvas, save });
  registerBlockEdit({ add, change(baseRevision, edit) {
    const doc = canvas.read();
    edit(doc);
    return canvas.save({ baseRevision, canvas: doc });
  } });
  return { canvas, call: (name, args) => commands.get(name).fn(args), describe: (name) => commands.get(name).description };
}

test('agents write colour with canvas.write and canvas.edit, read it back from page.read and the overview, and search ignores it', async () => {
  const { canvas, call, describe } = fixture();
  assert.match(describe('canvas.write'), /\[text\]\{color=red\}.*Text colours: red, orange, green, blue, purple, grey/);
  assert.match(describe('canvas.edit'), /color is a palette name: red, orange/);
  assert.match(describe('page.read'), /\[text\]\{color=name\}/);
  const { blockIds: [id] } = await call('canvas.write', { markdown: 'The [quick brown]{color=orange} fox' });
  const stored = canvas.read().blocks.find((block) => block.id === id);
  assert.deepEqual(stored.runs, [run('The '), run('quick brown', [], { color: 'orange' }), run(' fox')]);
  await assert.rejects(call('canvas.write', { markdown: 'a [b]{color=teal}' }), /Unknown text colour "teal". Colours: red, orange, green, blue, purple, grey/);

  const page = await call('page.read', {});
  page.blocks = page.nodes.flatMap((node) => node.blocks ?? []);
  const read = page.blocks.find((block) => block.id === id);
  assert.equal(read.text, 'The quick brown fox', 'text stays plain');
  assert.equal(read.markdown, 'The [quick brown]{color=orange} fox');
  assert.equal(page.blocks.some((block) => block.id !== id && block.markdown), false, 'unformatted blocks carry no markdown');

  const found = await call('canvas.search', { text: 'quick brown fox' });
  assert.deepEqual(found.results.map((result) => result.blockId), [id], 'search matches across a colour edge');

  const doc = canvas.read();
  const overview = overviewOf(doc, null, null, 'view', {});
  assert.equal(overview.pages[0].nodes.flatMap((node) => node.blocks ?? []).find((block) => block.id === id).markdown, 'The [quick brown]{color=orange} fox');
  assert.equal(overviewOf(doc, null, null, 'view', { preview: 8 }).pages[0].nodes.flatMap((node) => node.blocks ?? []).find((block) => block.id === id).markdown, 'The [qui]{color=orange}…', 'cut to the preview, still valid');

  const edited = await call('canvas.edit', { baseRevision: doc.revision, block: { id, kind: 'paragraph', align: 'left', markdown: '[all blue]{color=blue}' } });
  assert.ok(edited.revision > doc.revision);
  assert.deepEqual(canvas.read().blocks.find((block) => block.id === id).runs, [run('all blue', [], { color: 'blue' })]);
  const now = canvas.read();
  assert.throws(() => call('canvas.edit', { baseRevision: now.revision, block: { id, kind: 'paragraph', align: 'left', runs: [{ text: 'x', marks: [], color: '#ff0000' }] } }), /Unknown text colour "#ff0000"/);
});

test('the canvas store keeps a colour across a reload and refuses one that is not in the palette', () => {
  const db = new DatabaseSync(':memory:');
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.pages = [{ id: 'p' }]; doc.pageId = 'p';
  doc.nodes = [{ id: 'n', type: 'text', page: 'p', x: -0.4, y: -0.4, width: 0.4, height: 0.1 }];
  doc.blocks = [{ id: 'b', node: 'n', kind: 'paragraph', align: 'left', runs: [run('red', ['italic'], { color: 'red' }), run(' plain')] }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  assert.deepEqual(new Canvas(db).read().blocks[0].runs, [run('red', ['italic'], { color: 'red' }), run(' plain')]);
  const bad = canvas.read();
  bad.blocks[0].runs[0].color = 'magenta';
  assert.throws(() => canvas.save({ baseRevision: bad.revision, canvas: bad }), /Unknown text colour "magenta"/);
});

test('exports keep the colour: inline HTML in Markdown, a class per colour in HTML with print and dark values', async () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const doc = canvas.read();
  doc.pages = [{ id: 'p' }]; doc.pageId = 'p';
  doc.nodes = [{ id: 'n', type: 'text', page: 'p', x: -0.4, y: -0.4, width: 0.4, height: 0.1 }];
  doc.blocks = [{ id: 'b', node: 'n', kind: 'paragraph', align: 'left', runs: [run('Say '), run('stop', ['bold'], { color: 'red' }), run(' now', [], { color: 'red' }), run(' and '), run('go', [], { color: 'green', link: 'https://example.com/' })] }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  const red = palette().find((entry) => entry.name === 'red');
  const green = palette().find((entry) => entry.name === 'green');
  const md = (await build(canvas, { format: 'markdown', what: 'page', page: 1 })).bytes.toString('utf8');
  assert.equal(md, 'Say <span data-color="red" style="color: ' + red.print + '">**stop** now</span> and <span data-color="green" style="color: ' + green.print + '">[go](https://example.com/)</span>\n');
  assert.deepEqual(markdownToBlocks(md)[0].runs, doc.blocks[0].runs, 'the Markdown export writes back as the same runs');
  const html = (await build(canvas, { format: 'html', what: 'page', page: 1 })).bytes.toString('utf8');
  assert.ok(html.includes('<p>Say <span class="color-red"><strong>stop</strong> now</span> and <span class="color-green"><a href="https://example.com/">go</a></span></p>'), html);
  assert.ok(html.includes('.color-red { color: ' + red.print + '; }'), 'the print value on the white page');
  assert.ok(html.includes('@media (prefers-color-scheme: dark) { .color-red { color: ' + red.screen + '; }'), 'the screen value on the dark page');
  assert.ok(html.includes('@media print { .color-red { color: ' + red.print + '; }'));
});
