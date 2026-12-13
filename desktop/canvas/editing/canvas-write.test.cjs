const test = require('node:test');
const assert = require('node:assert/strict');
const { registerCanvasWrite, markdownToBlocks, inlineRuns } = require('./canvas-write.cjs');

test('markdown becomes canvas blocks with marks and links', () => {
  const blocks = markdownToBlocks('# Title\n\nFirst line\ncontinues here.\n\n## Section\n- one **bold**\n- two `code` and *it*\n1. three [link](https://example.com/x) and [bad](javascript:alert(1))');
  assert.deepEqual(blocks.map((b) => b.kind), ['heading1', 'paragraph', 'heading2', 'listItem', 'listItem', 'listItem']);
  assert.equal(blocks[1].runs[0].text, 'First line continues here.');
  assert.deepEqual(blocks[3].runs, [{ text: 'one ', marks: [] }, { text: 'bold', marks: ['bold'] }]);
  assert.deepEqual(blocks[4].runs.map((r) => r.marks.join()), ['', 'code', '', 'italic']);
  assert.equal(blocks[5].runs.find((r) => r.link)?.link, 'https://example.com/x');
  assert.equal(blocks[5].runs.some((r) => /javascript/.test(r.link ?? '')), false, 'unsafe links are dropped');
  assert.ok(blocks.every((b) => b.id && b.align === 'left'));
  assert.deepEqual(inlineRuns('plain'), [{ text: 'plain', marks: [] }]);
  assert.deepEqual(markdownToBlocks('  \n\n'), []);
});

test('images are written as image blocks: a data URI line or raw SVG, normalized to render and scale', async () => {
  const svg = '<svg width="160" height="105"><title>Mountain sunrise</title><circle cx="80" cy="60" r="20"/></svg>';
  const uri = 'data:image/svg+xml,' + encodeURIComponent(svg);
  const blocks = markdownToBlocks('Before\n\n![Mountain sunrise](' + uri + ')\n\nBetween\n<svg viewBox="0 0 10 10">\n<rect width="10" height="10"/>\n</svg>\nAfter');
  assert.deepEqual(blocks.map((b) => b.kind), ['paragraph', 'image', 'paragraph', 'image', 'paragraph']);
  assert.equal(blocks[1].alt, 'Mountain sunrise');
  assert.deepEqual(blocks[1].runs, []);
  const first = decodeURIComponent(blocks[1].src.slice('data:image/svg+xml,'.length));
  assert.match(first, /xmlns="http:\/\/www.w3.org\/2000\/svg"/, 'an <img> needs the namespace');
  assert.match(first, /viewBox="0 0 160 105"/, 'a viewBox lets it scale with the column');
  const second = decodeURIComponent(blocks[3].src.slice('data:image/svg+xml,'.length));
  assert.match(second, /^<svg xmlns=/);
  assert.equal(second.match(/viewBox/g).length, 1);
  const base64 = markdownToBlocks('![b](data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') + ')');
  assert.match(decodeURIComponent(base64[0].src.split(',')[1]), /viewBox="0 0 160 105"/);
  assert.equal(markdownToBlocks('![p](data:image/png;base64,iVBORw0KGgo=)')[0].src, 'data:image/png;base64,iVBORw0KGgo=');
  assert.throws(() => markdownToBlocks('![x](data:text/html,<script>1</script>)'), /data URIs of type/);
  assert.equal(markdownToBlocks('![remote](https://example.com/a.png)')[0].kind, 'paragraph', 'remote images are not fetched');
});

test('maths and code blocks are parsed from Markdown and accepted by the canvas store', () => {
  const blocks = markdownToBlocks([
    'Euler wrote $e^{i\\pi} + 1 = 0$ and \\(a^2+b^2=c^2\\), which cost $5 and $10, not `$x$`.',
    '',
    '$$\\int_0^1 x^2\\,dx = \\tfrac13$$',
    '$$',
    '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}',
    '$$',
    '\\[ E = mc^2 \\]',
    '```js',
    'const cost = "$5"; // # not a heading',
    '',
    '  <svg>not an image</svg> **not bold**',
    '```',
    'After.',
  ].join('\n'));
  assert.deepEqual(blocks.map((b) => b.kind), ['paragraph', 'math', 'math', 'math', 'code', 'paragraph']);
  const maths = blocks[0].runs.filter((run) => run.marks.includes('math')).map((run) => run.text);
  assert.deepEqual(maths, ['e^{i\\pi} + 1 = 0', 'a^2+b^2=c^2']);
  assert(blocks[0].runs.some((run) => run.text.includes('cost $5 and $10')), 'prices stay text');
  assert.deepEqual(blocks[0].runs.at(-2), { text: '$x$', marks: ['code'] });
  assert.equal(blocks[1].runs[0].text, '\\int_0^1 x^2\\,dx = \\tfrac13');
  assert.equal(blocks[2].runs[0].text, '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}');
  assert.equal(blocks[3].runs[0].text, 'E = mc^2');
  assert.equal(blocks[4].lang, 'js');
  assert.equal(blocks[4].runs[0].text, 'const cost = "$5"; // # not a heading\n\n  <svg>not an image</svg> **not bold**');
  assert.deepEqual(markdownToBlocks('$a$$b$')[0].runs.map((run) => run.text), ['a', 'b'], 'adjacent formulas stay separate');
});

test('nested lists: indented items become levels, and come back out of the export the same', () => {
  const { toMarkdown } = require('../export/export.cjs');
  const source = '- top\n  - child\n    - grandchild\n  - second child\n- next top\n\t- tab-indented child';
  const blocks = markdownToBlocks(source);
  assert.deepEqual(blocks.map((b) => [b.runs[0].text, b.level ?? 0]), [['top', 0], ['child', 1], ['grandchild', 2], ['second child', 1], ['next top', 0], ['tab-indented child', 1]]);
  // An item indented far past its parent is still only one below it; four levels is the deepest.
  assert.deepEqual(markdownToBlocks('- a\n        - b').map((b) => b.level ?? 0), [0, 1]);
  assert.deepEqual(markdownToBlocks('- 0\n  - 1\n    - 2\n      - 3\n        - 4\n          - 5').map((b) => b.level ?? 0), [0, 1, 2, 3, 4, 4]);
  // A paragraph ends the list: the next one starts at the top.
  assert.deepEqual(markdownToBlocks('- a\n  - b\n\ntext\n\n  - c').map((b) => b.level ?? 0), [0, 1, 0, 0]);
  const exported = toMarkdown({ what: 'page', chapters: [{ blocks }] }).toString().trim();
  assert.equal(exported, '- top\n  - child\n    - grandchild\n  - second child\n- next top\n  - tab-indented child');
  assert.deepEqual(markdownToBlocks(exported).map((b) => b.level ?? 0), blocks.map((b) => b.level ?? 0));
});

test('tables: a pipe table becomes a table block with formatted cells, and round-trips', () => {
  const { toMarkdown, toHtml } = require('../export/export.cjs');
  const { tableMarkdown, tablePlain } = require('../blocks/tables.cjs');
  const { runsMarkdown } = require('./canvas-write.cjs');
  const [before, table, after] = markdownToBlocks('Before\n\n| Name | Count | Note |\n| :--- | ---: | :---: |\n| **alpha** | 1 | a \\| b |\n| `x|y` | 22 |\n\nAfter');
  assert.equal(before.kind, 'paragraph');
  assert.equal(after.kind, 'paragraph');
  assert.equal(table.kind, 'table');
  assert.deepEqual(table.runs, []);
  assert.deepEqual(table.aligns, ['left', 'right', 'center']);
  assert.equal(table.rows.length, 3);
  assert.deepEqual(table.rows[1][0], [{ text: 'alpha', marks: ['bold'] }]);
  assert.equal(table.rows[1][2][0].text, 'a | b', 'an escaped pipe is text');
  assert.deepEqual(table.rows[2][0], [{ text: 'x|y', marks: ['code'] }], 'a pipe in code is text');
  assert.deepEqual(table.rows[2][2], [], 'a short row is filled out');
  assert.equal(tablePlain(table).split('\n')[1], 'alpha | 1 | a | b');
  // Out again (page.read's markdown, the export) and back in: the same table.
  const again = markdownToBlocks(tableMarkdown(table, runsMarkdown))[0];
  assert.deepEqual(again.rows, table.rows);
  assert.deepEqual(again.aligns, table.aligns);
  const exported = toMarkdown({ what: 'page', chapters: [{ blocks: [table] }] }).toString();
  assert.deepEqual(markdownToBlocks(exported)[0].rows, table.rows);
  const html = toHtml({ what: 'page', title: 't', chapters: [{ blocks: [table] }] }).toString();
  assert(html.includes('<th>Name</th><th style="text-align:right">Count</th>'));
  assert(html.includes('<td><strong>alpha</strong></td>'));
  // Not a table: pipes without the separator line stay text.
  assert.equal(markdownToBlocks('a | b\nc | d')[0].kind, 'paragraph');
});
// ---------- the tools, on a real book (an in-memory one) ----------
const { DatabaseSync } = require('node:sqlite');
const { Canvas } = require('../blocks/canvas.cjs');
const N = require('../blocks/nodes.mjs');
const LONG = (n, words = 50) => Array.from({ length: n }, (_, i) => Array.from({ length: words }, (_, j) => 'w' + i + 'x' + j).join(' ') + '.').join('\n\n');

function fixture({ config = {}, templates = { default: 'Blank' } } = {}) {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const commands = new Map();
  const effects = [];
  let conflicts = 0;
  const add = (name, f, r, fn) => commands.set(name, fn);
  registerCanvasWrite({
    add, canvas,
    save: async (args) => { if (conflicts > 0) { conflicts--; throw Error('Revision conflict. Reload current canvas.'); } return canvas.save(args); },
    effect: (element, action) => effects.push({ element, action }),
    config: () => config,
    catalog: () => [{ id: 'workspace.processes', fields: { process: { required: ['label', 'runState', 'cleanup'], optional: [] } } }],
    templates: (() => { let kept = structuredClone(templates); return { read: () => { if (!kept) throw Object.assign(Error('none'), { code: 'ENOENT' }); return kept; }, write: (value) => { kept = structuredClone(value); } }; })(),
  });
  require('../../books/books-commands.cjs').registerBookCommands({ add, canvas });
  const call = async (name, args = {}, principal) => commands.get(name)(args, principal);
  const doc = () => canvas.read();
  const text = (block) => (block.runs ?? []).map((run) => run.text).join('');
  const textOf = (id) => text(doc().blocks.find((block) => block.id === id));
  const nodeOf = (blockId) => N.nodeOfBlock(doc(), blockId);
  return { canvas, call, doc, text, textOf, nodeOf, effects, conflict: (n) => { conflicts = n; } };
}

test('canvas.write puts what it writes where there is room: a block of its own, under what was written last, and replaces in place', async () => {
  const f = fixture();
  assert.deepEqual([f.doc().pages, f.doc().pageId], [[], null], 'a fresh chapter has no page yet');
  const first = await f.call('canvas.write', { markdown: '# Notes\n\nAlpha\n\nBeta' });
  const doc = f.doc();
  assert.equal(doc.pages.length, 1, 'its first page is made');
  assert.equal(first.blockIds.length, 3);
  assert.deepEqual(first.nodes.map((node) => [node.type, node.page, node.x, node.y, node.width]), [['text', 1, -0.488, -0.488, N.readingWidth(N.typeAt())]], 'one text block at the top left, a reading measure wide (a third of the page at the usual type)');
  assert.ok(N.readingWidth(N.typeAt()) * N.typeAt().lettersPerWidth <= N.MEASURE, 'its lines hold at most MEASURE letters');
  assert.deepEqual(N.blocksOf(doc, first.nodes[0].id).map((block) => block.id), first.blockIds);
  assert.deepEqual(f.effects.at(-1), { element: { kind: 'block', id: first.blockIds[0] }, action: 'highlight' });
  // The next goes under the last one written, with the gap between.
  const second = await f.call('canvas.write', { markdown: 'Gamma' });
  const above = first.nodes[0];
  assert.deepEqual([second.nodes[0].x, second.nodes[0].y], [-0.488, N.round(above.y + above.height + N.GAP)]);
  // A formula or a table in what is written is text: it stays in the text block, in its place.
  const mixed = await f.call('canvas.write', { markdown: 'Before\n\n$$x^2$$\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nAfter' });
  assert.deepEqual(mixed.nodes.map((node) => node.type), ['text']);
  assert.deepEqual(N.blocksOf(f.doc(), mixed.nodes[0].id).map((block) => block.kind), ['paragraph', 'math', 'table', 'paragraph']);
  // replace writes over a block where it stands, in its block of the page, keeping its id.
  f.conflict(2);
  const beta = first.blockIds[2];
  await f.call('canvas.write', { markdown: '## Beta heading', replace: beta });
  assert.equal(f.doc().blocks.find((block) => block.id === beta).kind, 'heading2');
  assert.equal(f.nodeOf(beta).id, above.id, 'the same block of the page');
  await assert.rejects(f.call('canvas.write', { markdown: '![i](data:image/png;base64,iVBORw0KGgo=)', replace: beta }), /holds text, tables and formulas/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', replace: beta, x: 0, y: 0 }), /leave out x, y, width/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', replace: 'nope' }), /Unknown block nope/);
  await assert.rejects(f.call('canvas.write', { markdown: '   ' }), /Nothing to write/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', after: beta }), /after is not taken/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', x: 0 }), /give x and y together/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', x: 0.4, y: 0, width: 0.3 }), /reach past the right edge/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', x: 0, y: 0, width: 0.3, height: 0.2 }), /height is not set/);
});

test('a write puts in as much as fits, cut at a word end, and gives back the rest as notWritten', async () => {
  const f = fixture();
  const source = LONG(80);
  const one = await f.call('canvas.write', { markdown: source });
  assert.equal(one.nodes.length, 1);
  assert.ok(one.notWritten, 'not all of it fits');
  assert.equal(typeof one.notWritten.markdown, 'string');
  assert.ok(one.notWritten.chars > 0 && one.notWritten.room.page === 1 && Array.isArray(one.notWritten.room.freeRoom));
  const node = f.doc().nodes[0];
  assert.ok(node.y + node.height <= 0.5 + N.EPS, 'it stays on the page');
  // The cut is at a word end: what was written and what was not are the text, whole.
  const written = N.blocksOf(f.doc(), node.id).map(f.text);
  assert.match(written.at(-1), /(w\d+x\d+|\.)$/);
  const words = (text) => text.split(/\s+/).filter(Boolean);
  const rest = markdownToBlocks(one.notWritten.markdown).map(f.text);
  assert.deepEqual(words([...written, ...rest].join(' ')), words(source.replace(/\n\n/g, ' ')));
  // The rest, written again, goes where there is room: beside it (thirds of the page), then on to a new page.
  const two = await f.call('canvas.write', { markdown: one.notWritten.markdown });
  assert.deepEqual([two.nodes[0].page, two.nodes[0].x, two.nodes[0].y], [1, N.round(-0.488 + N.readingWidth(N.typeAt()) + N.GAP), -0.488]);
  const three = await f.call('canvas.write', { markdown: two.notWritten.markdown });
  assert.deepEqual([three.nodes[0].page, three.nodes[0].y], [1, -0.488], 'a third beside them');
  const four = await f.call('canvas.write', { markdown: three.notWritten.markdown });
  assert.equal(four.nodes[0].page, 2, 'a page with no room: the next, made');
  assert.equal(f.doc().pages.length, 2);
  assert.equal(f.doc().pageId, f.doc().pages[1].id, 'the window turns to where it went');
});

test('a text block can have a size of its own: written with it, changed and taken back by canvas.place', async () => {
  const f = fixture();
  const plain = await f.call('canvas.write', { markdown: LONG(3) });
  const big = await f.call('canvas.write', { markdown: LONG(3), fontSize: 32, x: 0, y: -0.488 });
  const node = (id) => f.doc().nodes.find((item) => item.id === id);
  assert.equal(node(big.nodes[0].id).fontSize, 32);
  assert.equal(big.nodes[0].fontSize, 32, 'tools see it');
  assert.ok(big.nodes[0].width > plain.nodes[0].width || big.nodes[0].height > plain.nodes[0].height, 'larger type: wider or taller');
  await assert.rejects(f.call('canvas.write', { markdown: 'x', fontSize: 200 }), /fontSize/);
  const was = node(plain.nodes[0].id).height;
  await f.call('canvas.place', { nodeId: plain.nodes[0].id, fontSize: 24 });
  assert.equal(node(plain.nodes[0].id).fontSize, 24);
  assert.ok(node(plain.nodes[0].id).height > was, 'taller at a larger size');
  await f.call('canvas.place', { nodeId: plain.nodes[0].id, fontSize: 0 });
  assert.equal(node(plain.nodes[0].id).fontSize, undefined, '0: the book\'s again');
});

test('a write given a place goes there, and what is in its way makes way; off the page or over a pinned widget it is refused', async () => {
  const f = fixture();
  const placed = await f.call('canvas.write', { markdown: 'A note', x: 0, y: -0.2, width: 0.3 });
  assert.deepEqual([placed.nodes[0].x, placed.nodes[0].y, placed.nodes[0].width], [0, -0.2, 0.3]);
  const over = await f.call('canvas.write', { markdown: 'Over it', x: 0.1, y: -0.21, width: 0.3 });
  assert.deepEqual([over.nodes[0].x, over.nodes[0].y], [0.1, -0.21], 'it keeps the place it was given');
  assert.deepEqual(over.madeWay.map((item) => item.id), [placed.nodes[0].id], 'the note made way');
  const doc = f.doc();
  assert.equal(N.pageRefusal(doc.nodes), '', 'nothing overlaps');
  // A widget pinned over every page does not make way: a place over it is refused, with the free room.
  const pin = await f.call('panel.open', { url: 'https://example.com', x: -0.45, y: 0.2, width: 0.3, pinned: true });
  assert.ok(pin.pinned);
  const revision = f.doc().revision;
  await assert.rejects(f.call('canvas.write', { markdown: 'Under the pin', x: -0.4, y: 0.25, width: 0.2 }), (error) => {
    assert.equal(error.code, 'DOES_NOT_FIT');
    assert.match(error.message, /pinned widget/);
    assert.match(error.message, /Free room on this page/);
    return true;
  });
  assert.equal(f.doc().revision, revision, 'nothing was written');
  // A place with room to the foot for only part of the text: what fits, and the rest back.
  const under = await f.call('canvas.write', { markdown: LONG(6), x: 0.2, y: 0.3, width: 0.25 });
  assert.ok(under.notWritten && under.nodes[0].y + under.nodes[0].height <= 0.5 + N.EPS);
});

test('pinning a widget over the page makes the blocks under it make way, on every page', async () => {
  const f = fixture();
  const a = await f.call('canvas.write', { markdown: 'First page', x: -0.4, y: -0.4, width: 0.3 });
  await f.call('canvas.write', { markdown: 'Second page', page: 2, x: -0.4, y: -0.4, width: 0.3 });
  const pinned = await f.call('panel.open', { url: 'https://example.com', x: -0.45, y: -0.45, width: 0.4, pinned: true });
  assert.equal(pinned.madeWay.length, 2);
  const doc = f.doc();
  const box = doc.panels.find((panel) => panel.id === pinned.panelId).placement;
  for (const node of doc.nodes) assert.equal(N.clashes([{ id: 'p', ...box }], N.boxOf(node)).length, 0, 'clear of the pinned widget');
  // A block put with no place avoids it too.
  const next = await f.call('canvas.write', { markdown: 'Where there is room', page: 1 });
  assert.equal(N.clashes([{ id: 'p', ...box }], N.boxOf(f.doc().nodes.find((node) => node.id === next.nodes[0].id))).length, 0);
  assert.ok(a.nodes[0]);
});

test('a block with no place goes on to the next page when its page has no room, and that page is made', async () => {
  const f = fixture();
  // A page that is full: one block over all of it.
  const doc = f.doc();
  const pageId = N.newPageId();
  doc.pages = [{ id: pageId }];
  doc.nodes = [{ id: 'full', type: 'text', page: pageId, x: -0.5, y: -0.5, width: 1, height: 1 }];
  doc.blocks = [{ id: 'b', node: 'full', kind: 'paragraph', align: 'left', runs: [{ text: 'Everything', marks: [] }] }];
  doc.pageId = pageId;
  f.canvas.save({ baseRevision: doc.revision, canvas: doc });
  const written = await f.call('canvas.write', { markdown: 'Hello' });
  assert.equal(written.nodes[0].page, 2);
  assert.deepEqual(f.doc().pages.map((page) => page.id)[0], pageId);
  assert.equal(f.doc().pages.length, 2);
  // A widget too.
  const opened = await f.call('panel.open', { url: 'https://example.com', page: 1 });
  assert.equal(opened.page, 2);
});

test('canvas.place moves, sizes and turns a block; it must fit, and its height follows its content', async () => {
  const f = fixture();
  const a = (await f.call('canvas.write', { markdown: LONG(2, 30) })).nodes[0];
  const b = (await f.call('canvas.write', { markdown: 'Second' })).nodes[0];
  const moved = await f.call('canvas.place', { nodeId: b.id, x: 0, y: 0.1 });
  assert.deepEqual([moved.x, moved.y, moved.width], [0, 0.1, b.width]);
  // Narrower: taller.
  const narrow = await f.call('canvas.place', { blockId: N.blocksOf(f.doc(), a.id)[0].id, width: 0.2 });
  assert.ok(narrow.height > a.height);
  const pushed = await f.call('canvas.place', { nodeId: b.id, x: -0.45, y: -0.45 });
  assert.deepEqual(pushed.madeWay.map((item) => item.id), [a.id], 'what was in the way made way');
  assert.equal(N.pageRefusal(f.doc().nodes), '');
  await assert.rejects(f.call('canvas.place', { nodeId: b.id, y: 0.48 }), /past the edge of the page/);
  await assert.rejects(f.call('canvas.place', { nodeId: b.id, height: 0.3 }), /height is not set/);
  await assert.rejects(f.call('canvas.place', { nodeId: b.id, x: 0.3, width: 0.4 }), /right edge/);
  const turned = await f.call('canvas.place', { nodeId: b.id, rotate: 450, mirror: 'h' });
  assert.deepEqual([turned.rotate, turned.mirror], [90, 'h']);
  await f.call('canvas.place', { nodeId: b.id, rotate: 0, mirror: 'none' });
  assert.equal(f.doc().nodes.find((node) => node.id === b.id).turn, undefined);
  // To another page of the chapter: where there is room there.
  const onTwo = await f.call('canvas.place', { nodeId: b.id, page: 2 });
  assert.deepEqual([onTwo.page, onTwo.x, onTwo.y], [2, -0.488, -0.488]);
  await assert.rejects(f.call('canvas.place', { nodeId: b.id }), /give what changes/);
});

test('canvas.revise changes text where it stands; a block grows only into room', async () => {
  const f = fixture();
  const written = await f.call('canvas.write', { markdown: '## A heading\n\nThe set **P** holds the premises. We reason from them.\n\nAlpha' });
  const [heading, para, alpha] = written.blockIds;
  const out = await f.call('canvas.revise', { edits: [
    { blockId: alpha, find: 'Alpha', with: 'Alpha, revised' },
    { blockId: para, find: 'holds the premises.', with: 'holds the premises. Membership is written $p \\in P$.' },
    { blockId: heading, with: 'Sets and premises' },
  ] });
  assert.deepEqual(out.revised.map((one) => one.blockId), [alpha, para, heading]);
  assert.equal(f.textOf(alpha), 'Alpha, revised');
  assert.deepEqual(f.doc().blocks.find((b) => b.id === para).runs.map((r) => [r.text, r.marks.join()]), [['The set ', ''], ['P', 'bold'], [' holds the premises. Membership is written ', ''], ['p \\in P', 'math'], ['. We reason from them.', '']]);
  const revision = f.doc().revision;
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: alpha, find: 'Beta', with: 'x' }] }), /The text to find is not in block [\s\S]* as it stands\. The block says, whole: Alpha, revised/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: alpha, with: 'One.\n\nTwo.' }] }), /stays inside its block/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: alpha, with: '  ' }] }), /canvas\.erase/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'nope', with: 'x' }] }), /Unknown block nope/);
  assert.equal(f.doc().revision, revision);
  // A block that grows pushes what is under it away; it does not grow past the page's foot.
  const node = f.nodeOf(alpha);
  const under = await f.call('canvas.write', { markdown: 'Underneath', x: node.x, y: N.round(node.y + node.height + 0.001), width: node.width });
  const grown = await f.call('canvas.revise', { edits: [{ blockId: alpha, with: LONG(1, 40) }] });
  assert.deepEqual(grown.madeWay.map((item) => item.id), [under.nodes[0].id]);
  assert.equal(N.pageRefusal(f.doc().nodes), '');
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: alpha, with: LONG(1, 900) }] }), /would grow to [\d.]+ tall, and there is room for [\d.]+ under its top, to the foot of the page/);
  const table = (await f.call('canvas.write', { markdown: '| a | b |\n| --- | --- |\n| 1 | 2 |' })).blockIds[0];
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: table, with: 'x' }] }), /is a table, not text to revise/);
});

test('canvas.erase removes blocks, and a block of the page whose last block goes goes with it', async () => {
  const f = fixture();
  const one = await f.call('canvas.write', { markdown: 'One\n\nTwo' });
  const two = await f.call('canvas.write', { markdown: 'Three' });
  await f.call('canvas.erase', { blockIds: [one.blockIds[0]] });
  assert.ok(f.doc().nodes.some((node) => node.id === one.nodes[0].id), 'a block of the page with text left stays');
  const erased = await f.call('canvas.erase', { blockIds: [one.blockIds[1]], nodeIds: [two.nodes[0].id] });
  assert.deepEqual(erased.removedNodes.sort(), [one.nodes[0].id, two.nodes[0].id].sort());
  assert.deepEqual([f.doc().nodes, f.doc().blocks, f.doc().pages], [[], [], []], 'an empty page is not kept');
  await assert.rejects(f.call('canvas.erase', {}), /give blockIds or nodeIds/);
  await assert.rejects(f.call('canvas.erase', { blockIds: ['nope'] }), /Unknown block nope/);
});

test('pages are stored: listed, read with their blocks in reading order and the free room, shown, made and moved', async () => {
  const f = fixture();
  const right = await f.call('canvas.write', { markdown: 'Right', x: 0.1, y: -0.45, width: 0.3 });
  const left = await f.call('canvas.write', { markdown: '# Title\n\nLeft', x: -0.45, y: -0.45, width: 0.3 });
  const lower = await f.call('canvas.write', { markdown: 'Lower', x: -0.45, y: 0.2, width: 0.3 });
  const page = await f.call('page.read', {});
  assert.deepEqual([page.number, page.current, page.title], [1, true, 'Title']);
  assert.match(page.units, /-0\.5 to 0\.5/);
  assert.deepEqual(page.nodes.map((node) => node.id), [left.nodes[0].id, right.nodes[0].id, lower.nodes[0].id], 'top to bottom, then left to right');
  assert.deepEqual(page.nodes[0].blocks.map((block) => [block.kind, block.text]), [['heading1', 'Title'], ['paragraph', 'Left']]);
  assert.ok(page.freeRoom.length && page.freeRoom.every((box) => ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(box[key]))));
  assert.ok(page.type.lettersPerWidth > 0 && page.type.widths.length && page.type.lineHeight > 0);
  // A new page: shown, kept once something is on it.
  const fresh = await f.call('page.new', {});
  assert.deepEqual([fresh.number, f.doc().pageId, f.doc().pages.length], [2, fresh.pageId, 1]);
  assert.deepEqual((await f.call('page.list', {})).map((item) => [item.number, item.current, Boolean(item.new)]), [[1, false, false], [2, true, true]]);
  const second = await f.call('canvas.write', { markdown: '# Second' });
  assert.equal(second.nodes[0].pageId, fresh.pageId);
  await f.call('page.new', {});
  await f.call('canvas.write', { markdown: '# Third' });
  const list = await f.call('page.list', {});
  assert.deepEqual(list.map((item) => [item.number, item.title, item.blocks, item.current]), [[1, 'Title', 3, false], [2, 'Second', 1, false], [3, 'Third', 1, true]]);
  assert.deepEqual(await f.call('page.show', { number: 1 }), { number: 1, pageId: list[0].id, chapter: 1, revision: f.doc().revision });
  assert.equal(f.doc().pageId, list[0].id);
  await assert.rejects(f.call('page.show', { number: 9 }), /Unknown page 9/);
  assert.equal((await f.call('page.read', { pageId: list[2].id })).title, 'Third');
  // page.move: to another place in the chapter, then to another chapter; ids stay.
  const moved = await f.call('page.move', { page: 3, position: 1 });
  assert.deepEqual([moved.number, moved.pageId], [1, list[2].id]);
  assert.deepEqual(f.doc().pages.map((item) => item.id), [list[2].id, list[0].id, list[1].id]);
  await f.call('chapter.create', { title: 'Two', open: false });
  const across = await f.call('page.move', { pageId: list[1].id, chapter: 2 });
  assert.deepEqual([across.chapter, across.number], [2, 1]);
  assert.deepEqual(f.doc().pages.map((item) => item.id), [list[2].id, list[0].id]);
  assert.equal(f.canvas.whole().chapters[1].pages[0].id, list[1].id);
  await assert.rejects(f.call('page.move', { page: 1 }), /give position/);
  await assert.rejects(f.call('page.move', { page: 7, position: 1 }), /unknown page 7/);
  // page.context: the page in view with its blocks and the chapter's pages; all: every page of the book.
  const context = await f.call('page.context', { room: 12000 });
  assert.deepEqual(context.pages.map((item) => item.title), ['Third', 'Title']);
  assert.ok(Array.isArray(context.open) && context.open.every((node) => node.x !== undefined));
  const outline = await f.call('page.context', { all: true });
  assert.deepEqual(outline.outline.map((item) => [item.chapter, item.page, item.title]), [[1, 1, 'Third'], [1, 2, 'Title'], [2, 1, 'Second']]);
});

test('canvas.move moves blocks of the page whole to a page, each where there is room, to another chapter too', async () => {
  const f = fixture();
  const a = await f.call('canvas.write', { markdown: 'Alpha' });
  const b = await f.call('canvas.write', { markdown: 'Beta' });
  // To a page past the last: a new page at the chapter's end.
  const moved = await f.call('canvas.move', { blockIds: [b.blockIds[0]], page: 2 });
  assert.deepEqual(moved.moved, [b.nodes[0].id]);
  assert.equal(f.doc().pages.length, 2);
  const node = f.doc().nodes.find((item) => item.id === b.nodes[0].id);
  assert.deepEqual([node.page, node.x, node.y], [f.doc().pages[1].id, -0.488, -0.488]);
  // Back onto page 1, where there is room there.
  await f.call('canvas.move', { nodeIds: [b.nodes[0].id], page: 1 });
  assert.equal(f.doc().nodes.find((item) => item.id === b.nodes[0].id).page, f.doc().pages[0].id);
  // To another chapter, shown there.
  await f.call('chapter.create', { title: 'Two', open: false });
  const away = await f.call('canvas.move', { nodeIds: [a.nodes[0].id], chapter: 2, show: true });
  assert.equal(away.chapter, 2);
  assert.equal(f.doc().chapterId, f.canvas.chapters()[1].chapterId, 'show turns to it');
  assert.deepEqual(f.doc().nodes.map((item) => item.id), [a.nodes[0].id]);
  await assert.rejects(f.call('canvas.move', { nodeIds: ['nope'] }), /Unknown block nope/);
  await assert.rejects(f.call('canvas.move', { nodeIds: [a.nodes[0].id], page: 9 }), /give page 1 to 2/);
});

test('search finds blocks in every chapter with their page, and goto opens the page that holds one', async () => {
  const f = fixture();
  await f.call('canvas.write', { markdown: '# Roadmap\n\nMail sync and search' });
  await f.call('page.new', {});
  const second = await f.call('canvas.write', { markdown: '## Issues\n\nThe search finds needles' });
  await f.call('chapter.create', { title: 'Other' });
  await f.call('canvas.write', { markdown: 'A needle elsewhere' });
  const hits = await f.call('canvas.search', { text: 'needle' });
  assert.deepEqual(hits.results.map((hit) => [hit.chapter, hit.page, hit.title]), [[1, 2, 'Issues'], [2, 1, 'A needle elsewhere']]);
  assert.equal(hits.results[0].blockId, second.blockIds[1]);
  assert.equal(hits.results[0].text.slice(hits.results[0].at, hits.results[0].at + 6).toLowerCase(), 'needle');
  const headings = await f.call('canvas.search', { kinds: ['heading1', 'heading2'] });
  assert.deepEqual(headings.results.map((hit) => [hit.page, hit.text]), [[1, 'Roadmap'], [2, 'Issues']]);
  assert.deepEqual((await f.call('canvas.search', { text: 'search', chapter: 1, page: 1 })).results.map((hit) => hit.page), [1]);
  // goto: the chapter and the page that hold the block.
  const went = await f.call('canvas.goto', { blockId: second.blockIds[0] });
  assert.equal(went.page, 2);
  assert.equal(f.doc().chapters.find((chapter) => chapter.current).number, 1);
  assert.equal(f.doc().pageId, second.nodes[0].pageId);
  assert.deepEqual(f.effects.at(-1), { element: { kind: 'block', id: second.blockIds[0] }, action: 'highlight' });
  await f.call('canvas.goto', { page: 1 });
  assert.equal(f.doc().pageId, f.doc().pages[0].id);
  await assert.rejects(f.call('canvas.goto', { blockId: 'nope' }), /Unknown block nope/);
});

test('panels are blocks of the page: opened where there is room or at a place, pinned over every page, closed with their block', async () => {
  const f = fixture();
  await f.call('canvas.write', { markdown: 'Text' });
  const source = await f.call('panel.open', { sourceId: 'workspace.processes' });
  const panel = f.doc().panels.find((p) => p.id === source.panelId);
  assert.deepEqual(panel.placement, { kind: 'page' });
  assert.deepEqual(panel.config.fields, ['label', 'runState', 'cleanup']);
  const node = f.doc().nodes.find((item) => item.id === source.panelId);
  assert.equal(node.type, 'widget');
  assert.equal(node.page, f.doc().pageId);
  const at = await f.call('panel.open', { url: 'https://example.com/a', x: 0.1, y: 0.1, width: 0.3 });
  assert.deepEqual([at.x, at.y, at.width], [0.1, 0.1, 0.3]);
  const pushing = await f.call('panel.open', { url: 'https://example.com/b', x: 0.15, y: 0.15, width: 0.3 });
  assert.deepEqual(pushing.madeWay.map((item) => item.id), [at.panelId]);
  await f.call('panel.close', { panelId: pushing.panelId });
  const pinned = await f.call('panel.open', { url: 'https://example.com', x: 0.2, y: -0.4, pinned: true });
  const { height: _height, ...pin } = f.doc().panels.find((p) => p.id === pinned.panelId).placement;
  assert.deepEqual(pin, { kind: 'workspace', x: 0.2, y: -0.4, width: 0.3 });
  assert.ok(!f.doc().nodes.some((item) => item.id === pinned.panelId), 'a pinned panel is on no page');
  // canvas.place sizes a pinned panel's place, and moves one on a page as any block.
  assert.deepEqual((await f.call('canvas.place', { panelId: pinned.panelId, width: 0.25 })).placement, { kind: 'workspace', x: 0.2, y: -0.4, width: 0.25, height: N.PINNED_HEIGHT });
  await f.call('canvas.place', { panelId: at.panelId, x: -0.2 });
  assert.equal(f.doc().nodes.find((item) => item.id === at.panelId).x, -0.2);
  // canvas.move puts a pinned panel on a page.
  await f.call('canvas.move', { panelId: pinned.panelId, page: 1 });
  assert.deepEqual(f.doc().panels.find((p) => p.id === pinned.panelId).placement, { kind: 'page' });
  assert.ok(f.doc().nodes.some((item) => item.id === pinned.panelId));
  await assert.rejects(f.call('panel.open', {}), /either a sourceId or a url/);
  await assert.rejects(f.call('panel.open', { sourceId: 'nope' }), /Unknown source/);
  await assert.rejects(f.call('panel.open', { url: 'file:///etc/passwd' }), /Unsupported browser URL/);
  await f.call('panel.close', { panelId: source.panelId });
  assert.ok(!f.doc().nodes.some((item) => item.id === source.panelId), 'its block goes with it');
  await assert.rejects(f.call('panel.close', { panelId: 'panel.voice' }), /cannot be closed/);
  await assert.rejects(f.call('canvas.erase', { nodeIds: [at.panelId] }), /is a widget: close it/);
});

test('a helper closes the panels its own assignment opened, and no others', async () => {
  const f = fixture();
  const run = { id: 'run-1', kind: 'worker', runId: 'run-1' };
  const other = { id: 'run-2', kind: 'worker', runId: 'run-2' };
  const child = { id: 'run-3', kind: 'worker', runId: 'run-3', parentRunId: 'run-1' };
  const mine = await f.call('panel.open', { url: 'https://example.com' }, run);
  assert.deepEqual(f.doc().panels.find((p) => p.id === mine.panelId).openedBy, { runId: 'run-1' });
  const users = await f.call('panel.open', { url: 'https://example.org' });
  assert.equal(f.doc().panels.find((p) => p.id === users.panelId).openedBy, undefined, 'a panel the user or the voice opened carries no run');
  await assert.rejects(f.call('panel.close', { panelId: mine.panelId }, other), { code: 'NOT_YOUR_PANEL' });
  await assert.rejects(f.call('panel.close', { panelId: users.panelId }, run), { code: 'NOT_YOUR_PANEL' });
  assert.equal(f.doc().panels.length, 2, 'nothing was closed');
  assert.equal((await f.call('panel.close', { panelId: mine.panelId }, child)).closed, mine.panelId, 'a run started by the run closes it too');
  assert.equal((await f.call('panel.close', { panelId: users.panelId })).closed, users.panelId, 'the user closes any panel');
  assert.deepEqual([f.doc().panels, f.doc().nodes], [[], []]);
});

test('the canvas store accepts what canvas.write makes, and refuses what is malformed', async () => {
  const f = fixture();
  await f.call('canvas.write', { markdown: '<svg viewBox="0 0 4 3"><rect width="4" height="3"/></svg>\n\n- a\n  - b\n\n| x | y |\n| - | - |\n| 1 | 2 |\n\n$$x$$\n\n```js\nlet a;\n```' });
  const saved = f.doc().blocks;
  assert.deepEqual(saved.map((b) => b.kind), ['image', 'listItem', 'listItem', 'table', 'math', 'code']);
  assert.deepEqual(f.doc().nodes.map((node) => node.type), ['image', 'text'], 'an image a block of its own; the list, table, formula and code one text block');
  assert.equal(saved.find((b) => b.kind === 'listItem' && b.level === 1).runs[0].text, 'b');
  const broken = (change, message) => {
    const copy = structuredClone(f.doc());
    change(copy.blocks);
    assert.throws(() => f.canvas.save({ baseRevision: copy.revision, canvas: copy }), message);
  };
  broken((blocks) => { blocks.find((b) => b.kind === 'image').src = 'https://example.com/a.png'; }, /Invalid image block/);
  broken((blocks) => { blocks.find((b) => b.level === 1).level = 9; }, /Invalid list level/);
  broken((blocks) => { blocks.find((b) => b.kind === 'table').rows[1].pop(); }, /Invalid table block/);
  broken((blocks) => { blocks.find((b) => b.kind === 'code').lang = 'j s'; }, /Invalid code block language/);
  broken((blocks) => { blocks[0].column = 2; }, /column is not kept/);
});

test('a text block sets its own text in columns: written with them, set and cleared by canvas.place, its height following', async () => {
  const f = fixture();
  const one = await f.call('canvas.write', { markdown: LONG(4, 80), width: 0.9 });
  const two = await f.call('canvas.write', { markdown: LONG(4, 80), width: 0.9, columns: 3 });
  assert.equal(two.nodes[0].columns, 3);
  const set = await f.call('canvas.place', { nodeId: one.nodes[0].id, columns: 2 });
  assert.equal(set.columns, 2);
  assert.notEqual(set.height, one.nodes[0].height, 'its height follows (nodes.mjs estimateHeight with its columns)');
  assert.equal(N.pageRefusal(f.doc().nodes), '', 'what was in the way made way');
  const cleared = await f.call('canvas.place', { nodeId: one.nodes[0].id, columns: 1 });
  assert.equal(cleared.columns, undefined);
  assert.equal((await f.call('page.read', {})).nodes.find((node) => node.id === two.nodes[0].id).columns, 3);
  await assert.rejects(f.call('canvas.place', { nodeId: one.nodes[0].id, columns: 9 }), /columns is a whole number from 1 to 4/);
  await assert.rejects(f.call('canvas.write', { markdown: '<svg viewBox="0 0 4 3"><rect width="4" height="3"/></svg>', columns: 2 }), /columns is for a text block/);
});

test('design templates: a page of the zine has its text blocks, empty with hints; replaced in place they keep their setting; a page saved as a template', async () => {
  const f = fixture();
  const names = (await f.call('template.list')).map((item) => item.name);
  assert.deepEqual(names, ['Zine', 'Article', 'Spread', 'Board']);
  await f.call('canvas.write', { markdown: 'First page' });
  const made = await f.call('page.new', { template: 'zine' });
  assert.equal(made.template, 'Zine');
  assert.equal(f.doc().pageId, made.pageId, 'the new page shows');
  assert.ok(f.doc().pages.some((page) => page.id === made.pageId), 'kept while its blocks are empty');
  const cover = made.blocks.find((block) => block.hint === 'Cover title');
  assert.equal(cover.fontSize, 47.1, 'a heading of 76 pixels: the block\'s own size is its running text\'s');
  const read = await f.call('page.read', {});
  assert.ok(read.nodes.flatMap((node) => node.blocks ?? []).some((block) => block.empty && block.hint === 'Cover title'), 'page.read says what goes in each empty block');
  await f.call('canvas.write', { markdown: 'Night Market', replace: cover.blockId });
  const node = f.doc().nodes.find((item) => item.id === cover.nodeId);
  assert.deepEqual([node.x, node.y, node.width, node.fontSize], [cover.x, cover.y, cover.width, 47.1], 'replaced where it stands, at its size');
  const block = f.doc().blocks.find((item) => item.id === cover.blockId);
  assert.deepEqual([block.align, block.hint, f.text(block)], ['center', undefined, 'Night Market'], 'its alignment kept, its hint gone');
  await assert.rejects(f.call('page.new', { template: 'nope' }), /Unknown template "nope"\. The templates: Zine, Article, Spread, Board/);
  const saved = await f.call('template.save', { name: 'My zine' });
  assert.equal(saved.blocks, 10);
  assert.ok((await f.call('template.list')).some((item) => item.name === 'My zine' && !item.builtIn));
  await assert.rejects(f.call('template.save', { name: 'Zine' }), /app's own/);
  await assert.rejects(f.call('template.delete', { name: 'Article' }), /app's own/);
  await f.call('template.delete', { name: 'My zine' });
  assert.ok(!(await f.call('template.list')).some((item) => item.name === 'My zine'));
});

test('a template\'s place for a figure: a picture written on the page takes it, whole and from its top; text goes past it', async () => {
  const f = fixture();
  const made = await f.call('page.new', { template: 'Article' });
  const place = made.blocks.find((block) => block.figure);
  assert.ok(place, 'the article has a place for a figure');
  const box = { ...place };
  const drawn = await f.call('canvas.write', { markdown: '<svg viewBox="0 0 4 1"><rect width="4" height="1"/></svg>' });
  assert.equal(drawn.filled, place.hint);
  const node = f.doc().nodes.find((item) => item.id === place.nodeId);
  assert.equal(node.type, 'image');
  assert.equal(node.minHeight, undefined);
  assert.ok(node.x >= box.x - 0.001 && node.x + node.width <= box.x + box.width + 0.001 && node.y >= box.y - 0.001 && node.y + node.height <= box.y + box.height + 0.001, 'whole in its place: ' + JSON.stringify([node, box]));
  assert.ok(Math.abs((node.x + node.width / 2) - (box.x + box.width / 2)) < 0.002 && Math.abs(node.y - box.y) < 0.002, 'from its top, in the middle of its width');
  assert.equal(f.doc().blocks.find((block) => block.id === place.blockId).kind, 'image', 'the block keeps its id');
  assert.ok(!drawn.stillEmpty.some((item) => item.figure), 'no place for a figure is left');
  // Text fills the text blocks in reading order, never a place for a figure.
  const zine = await f.call('page.new', { template: 'Zine' });
  const figures = zine.blocks.filter((block) => block.figure).map((block) => block.blockId);
  assert.equal(figures.length, 2);
  for (let i = 0; i < 8; i++) await f.call('canvas.write', { markdown: 'Words ' + i });
  for (const id of figures) assert.equal(f.text(f.doc().blocks.find((block) => block.id === id)), '', 'a place for a figure is left for one');
  // One written into by its id.
  const second = await f.call('canvas.write', { markdown: '<svg viewBox="0 0 1 3"><rect width="1" height="3"/></svg>', replace: figures[1] });
  assert.equal(second.nodes[0].type ?? f.doc().nodes.find((item) => item.id === second.nodes[0].nodeId)?.type, 'image');
  assert.equal(N.pageRefusal(N.nodesOn(f.doc(), zine.pageId)), '', 'nothing overlaps');
});

test('a template block that grows: the empty ones under it give up room and stay on the page', async () => {
  const f = fixture();
  const made = await f.call('page.new', { template: 'Article' });
  const title = made.blocks.find((block) => block.hint === 'Title');
  const done = await f.call('canvas.write', { markdown: '# ' + LONG(1).slice(0, 150), replace: title.blockId });
  const doc = f.doc();
  assert.ok(done.nodes[0].height > title.height, 'a title of several lines is taller than its box');
  assert.equal(doc.pages.length, 1, 'nothing left the page');
  assert.equal(N.nodesOn(doc, made.pageId).length, made.blocks.length);
  assert.equal(N.pageRefusal(N.nodesOn(doc, made.pageId)), '', 'nothing overlaps');
  const text = made.blocks.find((block) => block.hint === 'Text'), now = doc.nodes.find((node) => node.id === text.nodeId);
  assert.ok(Math.abs((now.y + now.height) - (text.y + text.height)) < 0.002 && now.height < text.height, 'the text block keeps its foot and is lower from its top: ' + JSON.stringify([text, now]));
});

test('a template of the app\'s own fills a page of any shape: the same margins in pixels of type, shared lines, nothing over anything', async () => {
  const T = await import('../layout/templates.mjs');
  for (const template of T.BUILT_IN) for (const aspect of [3440 / 1350, 16 / 9, 1.6, 1.2, 0.7]) {
    const boxes = T.resolve(template, aspect);
    // The page in pixels of type at REFERENCE size.
    const W = aspect >= 1.6 ? 1000 * aspect : 1600, H = aspect >= 1.6 ? 1000 : 1600 / aspect;
    const px = boxes.map((box) => ({ left: (box.x + 0.5) * W, right: (box.x + box.width + 0.5) * W, top: (box.y + 0.5) * H, bottom: (box.y + box.height + 0.5) * H }));
    const edge = (key, pick) => pick(...px.map((box) => box[key]));
    const at = template.name + ' at ' + aspect.toFixed(2);
    for (const margin of [edge('left', Math.min), W - edge('right', Math.max), edge('top', Math.min), H - edge('bottom', Math.max)])
      assert.ok(Math.abs(margin - T.MARGIN) < 1.5, 'the page\'s margin on every side, ' + at + ': ' + margin);
    // What starts beside something starts on its line: few different tops and lefts.
    const lines = (key) => new Set(px.map((box) => Math.round(box[key]))).size;
    // Every left and right edge is a line of the page's column grid.
    const grid = T.gridOf(W);
    const onGrid = (x, edge) => Array.from({ length: grid.n }, (_, i) => grid.left + i * (grid.column + grid.gutter) + (edge === 'right' ? grid.column : 0)).some((line) => Math.abs(line - x) < 1.5);
    for (const [index, box] of px.entries()) assert.ok(onGrid(box.left, 'left') && onGrid(box.right, 'right'), boxes[index].hint + ' stands on the grid, ' + at + ': ' + JSON.stringify([box, grid]));
    // A block's columns are the grid's: the gutter between them.
    for (const box of boxes.filter((item) => item.columns)) assert.ok(Math.abs(box.columnGap * box.width * W - grid.gutter) < 1, 'the gutter between its columns, ' + at);
    // Nothing is set in lines longer than read well: at most about 75 letters of its size.
    for (const box of boxes.filter((item) => !item.kind && !item.figure)) {
      const size = box.fontSize ?? 16, letters = box.width * W * (1 - (box.columnGap ?? 0) * ((box.columns ?? 1) - 1)) / (box.columns ?? 1) / (size * 0.5);
      assert.ok(letters <= 76, box.hint + ' is ' + Math.round(letters) + ' letters to a line, ' + at);
    }
    assert.ok(lines('top') <= 8, 'shared lines, ' + at);
    let n = 0;
    const { nodes } = T.pageFromTemplate(template, 'p', { node: () => 'n' + n++, block: () => 'b' + n++ }, aspect);
    assert.equal(N.pageRefusal(nodes), '', 'nothing overlaps, ' + at);
    for (const node of nodes) assert.ok(!(node.columns > N.MAX_COLUMNS) && !(node.fontSize > N.FONT_SIZES.most), at);
  }
  // A title's box is as tall as its lines; text gets more columns on a wider page.
  const article = T.BUILT_IN.find((item) => item.id === 'article');
  const [title, , body] = T.resolve(article, 1.6);
  assert.ok(Math.abs(title.height * 1000 / T.LINE - Math.round(title.height * 1000 / T.LINE)) < 0.05 && title.height * 1000 < 4 * T.LINE, 'a title of one line, in whole lines of running text: ' + title.height);
  assert.ok(N.estimateHeight(N.sizedType(N.typeAt(), title.fontSize), [{ kind: 'heading1', runs: [{ text: 'A title' }] }], title.width) <= title.height + N.EPS, 'written in, it does not grow');
  assert.equal(body.columns, 3);
  assert.equal(T.gridOf(1600).n, 4);
  assert.equal(T.gridOf(2548).n, 6, 'more columns on an ultrawide page, not longer lines');
  const spread = T.BUILT_IN.find((item) => item.id === 'spread');
  assert.ok(T.resolve(spread, 3440 / 1350)[1].columns > T.resolve(spread, 1.6)[1].columns, 'more columns on a wide page');
  // One saved from a page stands at the same shares of any page.
  const saved = { blocks: [{ u: 0.1, v: 0.2, w: 0.5, h: 0.3, hint: 'Text' }] };
  assert.deepEqual(T.resolve(saved, 2.5), [{ x: -0.4, y: -0.3, width: 0.5, height: 0.3, hint: 'Text' }]);
});

test('the page in view, as a helper is handed it, says how to size text: units, the type and the reading width', async () => {
  const f = fixture();
  await f.call('canvas.write', { markdown: 'An essay' });
  const seen = await f.call('page.context', { room: 12000 });
  assert.equal(seen.units, require('../layout/canvas-places.cjs').UNITS);
  assert.ok(seen.type.lineHeight > 0 && seen.type.lettersPerWidth > 0, JSON.stringify(seen.type));
  assert.equal(seen.type.readingWidth, N.readingWidth(N.typeAt()));
  assert.ok(seen.type.lettersAtReadingWidth <= N.MEASURE && seen.type.lettersAtReadingWidth >= 45, 'the reading width holds 45 to 75 letters: ' + seen.type.lettersAtReadingWidth);
});

test('first init: a chapter starts from the default template, and what is written fills its blocks in turn', async () => {
  const f = fixture({ templates: null });
  const listed = await f.call('template.list');
  assert.equal(listed.find((item) => item.default)?.name, 'Article', 'Article unless the user chose another');
  const title = await f.call('canvas.write', { markdown: '# Night Market' });
  assert.equal(title.filled, 'Title');
  const doc = f.doc();
  assert.equal(N.nodesOn(doc, doc.pageId).length, 6, 'the Article page was laid out first, and stays whole on its page');
  assert.equal(title.madeWay, undefined, 'a title of a line fits its box');
  assert.deepEqual(title.stillEmpty.map((item) => item.hint), ['Standfirst: what it is about, in a sentence or two', 'Text', 'Figure: a picture or a diagram', 'Caption', 'Aside: a fact, a list, a note']);
  await assert.rejects(f.call('canvas.write', { markdown: 'Elsewhere', x: 0, y: 0 }), /not all filled yet: Standfirst/);
  const next = await f.call('canvas.write', { markdown: 'Food stalls after dark.' });
  assert.equal(next.filled, 'Standfirst: what it is about, in a sentence or two');
  const context = await f.call('page.context', {});
  assert.deepEqual(context.toFill.map((item) => item.hint), ['Text', 'Figure: a picture or a diagram', 'Caption', 'Aside: a fact, a list, a note']);
  assert.ok(context.open.some((node) => node.blocks?.some((block) => block.empty && block.hint === 'Text')), 'the handover shows each empty block with its hint');
  assert.equal(context.template, 'Article');
  await f.call('template.default', { name: 'Spread' });
  const made = await f.call('page.new', {});
  assert.equal(made.template, 'Spread', 'a new page is made from the default');
  await f.call('template.default', { name: 'Blank' });
  const blank = await f.call('page.new', {});
  assert.equal(blank.template, undefined, 'Blank: an empty page');
});

test('replace writes what fits in the block, which grows to the page\'s foot, and gives back the rest as notWritten', async () => {
  const f = fixture();
  const first = await f.call('canvas.write', { markdown: 'Alpha\n\nBeta', x: -0.45, y: 0.2, width: 0.3 });
  const under = await f.call('canvas.write', { markdown: 'Under', x: -0.45, y: 0.4, width: 0.3 });
  const [alpha, beta] = first.blockIds;
  const source = LONG(12);
  const done = await f.call('canvas.write', { markdown: source, replace: beta });
  const node = f.nodeOf(beta);
  assert.equal(node.id, first.nodes[0].id, 'in the same block of the page');
  assert.ok(node.height > first.nodes[0].height && node.y + node.height <= 0.5 + N.EPS, 'grown, and no further than the foot: ' + JSON.stringify(node));
  assert.equal(done.blockIds[0], beta, 'the block keeps its id');
  assert.ok(done.madeWay.some((item) => item.id === under.nodes[0].id), 'what stood under it made way');
  const { notWritten } = done;
  assert.ok(notWritten.chars > 0 && Array.isArray(notWritten.room.freeRoom) && notWritten.room.pageId === node.page);
  const held = N.blocksOf(f.doc(), node.id);
  assert.equal(held[0].id, alpha, 'the others of the block stay');
  const words = (text) => text.split(/\s+/).filter(Boolean);
  assert.deepEqual(words([...held.slice(1).map(f.text), ...markdownToBlocks(notWritten.markdown).map(f.text)].join(' ')), words(source.replace(/\n\n/g, ' ')), 'cut at a word end, nothing lost');
  // What fits is written whole, with no notWritten; with room for not a line, it is refused.
  assert.equal((await f.call('canvas.write', { markdown: 'Short again', replace: beta })).notWritten, undefined);
  const low = await f.call('canvas.write', { markdown: 'Low', x: 0.1, y: 0.463, width: 0.3 });
  await assert.rejects(f.call('canvas.write', { markdown: '# ' + LONG(1), replace: low.blockIds[0] }), /room for less than a line/);
});

test('what does not fit a template\'s block comes back as notWritten with the room, as from any write', async () => {
  const f = fixture({ templates: null });
  const title = await f.call('canvas.write', { markdown: '# ' + LONG(40).replace(/\n\n/g, ' ') });
  assert.equal(title.filled, 'Title');
  const { notWritten } = title;
  assert.ok(notWritten.chars > 0 && typeof notWritten.markdown === 'string');
  const doc = f.doc();
  assert.deepEqual([notWritten.room.page, notWritten.room.pageId], [1, doc.pageId], 'the page it wrote on');
  assert.deepEqual(notWritten.room.freeRoom, N.freeRoom(N.nodesOn(doc, doc.pageId)));
});

test('canvas.edit adds a block only in free room: on the next page when the page is full, made when there is none', async () => {
  const f = fixture();
  const commands = new Map();
  require('./logical-edit.cjs').registerBlockEdit({ add: (name, fields, required, fn) => commands.set(name, fn),
    change(baseRevision, edit) { const doc = f.canvas.read(); edit(doc); return f.canvas.save({ baseRevision, canvas: doc }); } });
  const edit = (text) => commands.get('canvas.edit')({ baseRevision: f.doc().revision, block: { kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] } });
  const full = (id, page) => ({ id, type: 'text', page, x: -0.5, y: -0.5, width: 1, height: 1 });
  const para = (id, node) => ({ id, node, kind: 'paragraph', align: 'left', runs: [{ text: 'Everything', marks: [] }] });
  // Two pages, both full: the block goes on a page made for it.
  const doc = f.doc();
  const [one, two] = [N.newPageId(), N.newPageId()];
  doc.pages = [{ id: one }, { id: two }];
  doc.nodes = [full('n1', one), full('n2', two)];
  doc.blocks = [para('b1', 'n1'), para('b2', 'n2')];
  doc.pageId = one;
  f.canvas.save({ baseRevision: doc.revision, canvas: doc });
  await edit('No room on either');
  const after = f.doc();
  assert.equal(after.pages.length, 3);
  const added = after.nodes.find((node) => !['n1', 'n2'].includes(node.id));
  assert.deepEqual(after.pages.map((page) => page.id), [one, added.page, two], 'a page of its own, after the one that was showing');
  for (const page of after.pages) {
    const here = N.nodesOn(after, page.id);
    for (const node of here) assert.equal(N.clashes(here.filter((other) => other !== node), N.boxOf(node)).length, 0, 'nothing overlaps');
  }
  // Wherever it goes, it is clear of a widget pinned over every page too.
  await f.call('page.show', { pageId: added.page });
  const pinned = await f.call('panel.open', { url: 'https://example.com', x: -0.45, y: -0.45, width: 0.4, pinned: true });
  const before = new Set(f.doc().nodes.map((node) => node.id));
  await edit('Beside the pinned widget');
  const last = f.doc();
  const box = last.panels.find((panel) => panel.id === pinned.panelId).placement;
  const beside = last.nodes.find((node) => !before.has(node.id));
  assert.equal(N.clashes([{ id: 'p', ...box }, ...N.nodesOn(last, beside.page).filter((other) => other !== beside)], N.boxOf(beside)).length, 0);
});

test('canvas.align lines blocks up by their left edges, on the leftmost one\'s', async () => {
  const f = fixture();
  const a = (await f.call('canvas.write', { markdown: 'One.', x: -0.4, y: -0.4, width: 0.3 })).nodes[0].id;
  const b = (await f.call('canvas.write', { markdown: 'Two.', x: -0.1, y: 0.1, width: 0.3 })).nodes[0].id;
  const aligned = await f.call('canvas.align', { nodeIds: [a, b], side: 'left' });
  assert.deepEqual(aligned.moved.map((one) => one.id ?? one), [b]);
  const at = Object.fromEntries(f.doc().nodes.map((node) => [node.id, node.x]));
  assert.ok(Math.abs(at[a] - at[b]) < 0.002 && Math.abs(at[a] + 0.4) < 0.002, JSON.stringify(at));
});
