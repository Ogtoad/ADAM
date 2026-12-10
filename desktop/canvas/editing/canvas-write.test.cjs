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

// pages: the window's report of where its pages begin ([{ first }]); measure() changes it.
function fixture({ pages, blocks: given } = {}) {
  const block = (id, text) => ({ id, kind: 'paragraph', align: 'left', runs: text ? [{ text, marks: [] }] : [] });
  let doc = { id: 'workspace', revision: 1, blockId: null, blocks: given ? given.map((id) => block(id, 'Text ' + id)) : [block('a', 'Alpha'), block('b', 'Beta'), block('z', '')], panels: [] };
  const commands = new Map();
  const effects = [];
  let conflicts = 0;
  registerCanvasWrite({
    add: (name, f, r, fn) => commands.set(name, fn),
    canvas: { read: () => structuredClone(doc) },
    save: async ({ baseRevision, canvas }) => {
      if (conflicts > 0) { conflicts--; throw Error('Revision conflict. Reload current canvas.'); }
      assert.equal(baseRevision, doc.revision);
      doc = { ...canvas, revision: baseRevision + 1 };
      return doc;
    },
    effect: (element, action) => effects.push({ element, action }),
    geometry: () => ({ revision: doc.revision, pages, height: 700, columns: [{ column: 1, occupied: 600, available: 100 }, { column: 3, occupied: 70, available: 630 }] }),
    catalog: () => [{ id: 'workspace.processes', fields: { process: { required: ['label', 'runState', 'cleanup'], optional: [] } } }],
  });
  const texts = () => doc.blocks.map((b) => b.runs.map((r) => r.text).join(''));
  return { call: (name, args, principal) => commands.get(name)(args, principal), doc: () => doc, texts, effects, conflict: (n) => { conflicts = n; }, measure: (list) => { pages = list; } };
}

test('canvas.write appends before the trailing empty line, inserts, replaces, and retries', async () => {
  const f = fixture();
  const appended = await f.call('canvas.write', { markdown: 'Gamma\n\nDelta' });
  assert.deepEqual(f.texts(), ['Alpha', 'Beta', 'Gamma', 'Delta', '']);
  assert.equal(appended.blockIds.length, 2);
  assert.deepEqual(f.effects.at(-1), { element: { kind: 'block', id: appended.blockIds[0] }, action: 'highlight' });
  await f.call('canvas.write', { markdown: 'Inserted', after: 'a' });
  assert.deepEqual(f.texts().slice(0, 3), ['Alpha', 'Inserted', 'Beta']);
  await f.call('canvas.write', { markdown: 'First', before: 'a' });
  assert.equal(f.texts()[0], 'First');
  f.conflict(2);
  await f.call('canvas.write', { markdown: '## Beta heading', replace: 'b' });
  assert.equal(f.doc().blocks.find((b) => b.kind === 'heading2').runs[0].text, 'Beta heading');
  await assert.rejects(f.call('canvas.write', { markdown: 'x', after: 'nope' }), /Unknown block/);
  await assert.rejects(f.call('canvas.write', { markdown: 'x', after: 'a', before: 'a' }), /at most one/);
  await assert.rejects(f.call('canvas.write', { markdown: '   ' }), /Nothing to write/);
});

test('canvas.revise changes text where it stands: a wording, a sentence put in, a block said anew, several at once; the block keeps its id, kind and marks', async () => {
  const f = fixture();
  await f.call('canvas.write', { markdown: '## A heading\n\nThe set **P** holds the premises. We reason from them.', replace: 'b' });
  const [heading, para] = f.doc().blocks.filter((b) => b.id !== 'a' && b.id !== 'z');
  const before = f.doc().blocks.map((b) => b.id);
  const out = await f.call('canvas.revise', { edits: [
    { blockId: 'a', find: 'Alpha', with: 'Alpha, revised' },
    // A sentence worked in after the words before its place, with maths.
    { blockId: para.id, find: 'holds the premises.', with: 'holds the premises. Membership is written $p \\in P$.' },
    // The whole block anew.
    { blockId: heading.id, with: 'Sets and premises' },
  ] });
  assert.deepEqual(out.revised.map((one) => one.blockId), ['a', para.id, heading.id]);
  assert.deepEqual(f.doc().blocks.map((b) => b.id), before, 'the same blocks in the same places');
  assert.equal(f.texts()[0], 'Alpha, revised');
  const now = f.doc().blocks.find((b) => b.id === para.id);
  assert.deepEqual(now.runs.map((r) => [r.text, r.marks.join()]), [['The set ', ''], ['P', 'bold'], [' holds the premises. Membership is written ', ''], ['p \\in P', 'math'], ['. We reason from them.', '']]);
  assert.equal(f.doc().blocks.find((b) => b.id === heading.id).kind, 'heading2');
  assert.equal(f.doc().blocks.find((b) => b.id === heading.id).runs[0].text, 'Sets and premises');
  // What cannot be done says why, with the block whole so the next try can be right; nothing is saved.
  const revision = f.doc().revision;
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'a', find: 'Beta', with: 'x' }] }), /The text to find is not in block a as it stands\. The block says, whole: Alpha, revised/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'a', find: 'e', with: 'x' }] }), /occurs 2 times in block a: give more of the text around the place\. The block says, whole: Alpha, revised/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'a', with: 'One.\n\nTwo.' }] }), /stays inside its block[\s\S]*canvas\.write with after a/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'a', with: '  ' }] }), /canvas\.erase/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'nope', with: 'x' }] }), /Unknown block nope/);
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'a', find: 'Alpha', with: 'Changed' }, { blockId: 'nope', with: 'x' }] }), /Unknown block/);
  await assert.rejects(f.call('canvas.revise', { edits: [] }), /one to sixty/);
  assert.equal(f.doc().revision, revision);
  assert.equal(f.texts()[0], 'Alpha, revised', 'an edit beside a failed one is not made');
  // A block whose own characters would be read as formatting is said anew whole, not edited in part.
  f.doc().blocks[0].runs = [{ text: 'Type *args* here', marks: [] }];
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: 'a', find: 'here', with: 'there' }] }), /would be read as formatting[\s\S]*find left out/);
  // A table is replaced whole.
  await f.call('canvas.write', { markdown: '| a | b |\n| --- | --- |\n| 1 | 2 |' });
  const table = f.doc().blocks.find((b) => b.kind === 'table');
  await assert.rejects(f.call('canvas.revise', { edits: [{ blockId: table.id, with: 'x' }] }), /is a table, not text to revise/);
});

test('erase, pages and panels', async () => {
  const f = fixture();
  await f.call('canvas.erase', { blockIds: ['a', 'b', 'z'] });
  assert.equal(f.doc().blocks.length, 1, 'a page keeps one empty block');
  await f.call('canvas.write', { markdown: 'Fresh' });
  assert.deepEqual(f.texts(), ['Fresh', '']);
  // A new page is a new canvas after the last: a page of its own, with one empty line.
  const page = await f.call('page.new', {});
  assert.equal(page.number, 2);
  assert.equal(f.doc().blocks.at(-1).canvas, page.canvas);
  assert.equal(f.doc().blockId, page.blockId, 'the window goes to it');
  assert.deepEqual(f.texts(), ['Fresh', '', '']);
  assert.deepEqual(await f.call('page.show', { number: 1 }), { number: 1, blockId: f.doc().blocks[0].id, revision: f.doc().revision });
  assert.equal(f.doc().blank, undefined);
  await assert.rejects(f.call('page.show', { number: 9 }), /Unknown page/);

  const source = await f.call('panel.open', { sourceId: 'workspace.processes' });
  const panel = f.doc().panels.find((p) => p.id === source.panelId);
  assert.equal(panel.kind, 'source');
  assert.deepEqual(panel.config.fields, ['label', 'runState', 'cleanup']);
  // A panel opened with no place named is a box in the text: after the last block of the page
  // showing that has something in it (the roomiest column is kept for an older Adam).
  const shownBlocks = f.doc().blocks;
  const lastFilled = shownBlocks.findLast((block) => (block.runs ?? []).some((run) => run.text)) ?? shownBlocks.at(-1);
  assert.deepEqual(panel.placement, { kind: 'page', blockId: lastFilled.id, column: 3, top: 0.1, flow: 'after', rank: 0 }, 'after the text of the page showing');
  const browser = await f.call('panel.open', { url: 'https://example.com', column: 2, top: 0.5, pinned: true });
  assert.deepEqual(f.doc().panels.find((p) => p.id === browser.panelId).placement, { kind: 'workspace', column: 2, top: 0.5 });
  await assert.rejects(f.call('panel.open', {}), /either a sourceId or a url/);
  await assert.rejects(f.call('panel.open', { sourceId: 'nope' }), /Unknown source/);
  await assert.rejects(f.call('panel.open', { url: 'file:///etc/passwd' }), /Unsupported browser URL/);
  await f.call('panel.close', { panelId: source.panelId });
  assert.equal(f.doc().panels.length, 1);
  await assert.rejects(f.call('panel.close', { panelId: 'panel.voice' }), /cannot be closed/);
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

  const { call, doc } = fixture();
  const written = await call('canvas.write', { markdown: '![Mountain sunrise](' + uri + ')' });
  const page = doc().blocks;
  assert.equal(page.findIndex((b) => b.id === written.blockIds[0]), 2, 'placed after the text, before the trailing empty line');
  await call('canvas.write', { markdown: 'Caption' });
  assert.deepEqual(doc().blocks.map((b) => b.kind), ['paragraph', 'paragraph', 'image', 'paragraph', 'paragraph'], 'an image is not an empty line to write over');
});

test('the canvas store accepts image blocks and refuses anything that is not an image data URI', () => {
  const { Canvas } = require('../blocks/canvas.cjs');
  const { DatabaseSync } = require('node:sqlite');
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const doc = canvas.read();
  const [image] = markdownToBlocks('<svg viewBox="0 0 4 3"><rect width="4" height="3"/></svg>');
  doc.blocks.push(image);
  const saved = canvas.save({ baseRevision: doc.revision, canvas: doc });
  assert.equal(canvas.read().blocks.at(-1).kind, 'image');
  saved.blocks.at(-1).src = 'https://example.com/a.png';
  assert.throws(() => canvas.save({ baseRevision: saved.revision, canvas: saved }), /Invalid image block/);
  canvas.close();
});

test('canvas.layout sets a canvas\'s text block: its columns, where it stands and how large it is', async () => {
  const f = fixture();
  await f.call('canvas.write', { markdown: 'First canvas' });
  const fresh = await f.call('page.new', {});
  const set = await f.call('canvas.layout', { textColumns: 3 });
  assert.deepEqual(set.own, { columns: 3 });
  assert.deepEqual([set.canvas, set.textBlock], [2, { column: 1, span: 12, at: 0, height: 1, textColumns: 3 }], 'the canvas of the page showing: its text fills the page');
  assert.deepEqual(f.doc().canvases, { [fresh.canvas]: { columns: 3 } });
  // The text block put somewhere: only what is given changes; filling the page again is no frame.
  const narrow = await f.call('canvas.layout', { textBlock: { column: 1, span: 7 } });
  assert.deepEqual([narrow.textBlock, narrow.own], [{ column: 1, span: 7, at: 0, height: 1, textColumns: 3 }, { columns: 3, frame: { x: 0, w: .5833, at: 0, h: 1 } }]);
  assert.deepEqual((await f.call('canvas.layout', { textBlock: { at: .1, height: .8, textColumns: 2 } })).textBlock, { column: 1, span: 7, at: .1, height: .8, textColumns: 2 });
  assert.deepEqual((await f.call('canvas.layout', { textBlock: { column: 1, span: 12, at: 0, height: 1 } })).own, { columns: 2 });
  // (Never smaller than its least: a span of 1 is made the least it can be.)
  assert.equal((await f.call('canvas.layout', { textBlock: { span: 1 } })).textBlock.span, 1.8);
  await f.call('canvas.layout', { textBlock: { column: 1, span: 12 } });
  // (Called with nothing to change, it reads. The older name of the columns still does.)
  assert.deepEqual((await f.call('canvas.layout', { page: 1 })).textBlock.textColumns, 2);
  assert.deepEqual((await f.call('canvas.layout', { page: 1, columns: 4 })).textBlock.textColumns, 4);
  await assert.rejects(f.call('canvas.layout', { textColumns: 25 }), /columns must be a whole number from 1 to 24/);
  await f.call('page.show', { number: 2 });
  await f.call('canvas.layout', { reset: true });
  assert.deepEqual(Object.keys(f.doc().canvases ?? {}), [''], 'reset takes the new canvas back to the book\'s layout');
  assert.deepEqual((await f.call('page.list', {})).map((page) => [page.canvas, page.textColumns]), [[1, 4], [2, 2]]);
});

test('canvas.place puts a block somewhere on its page, free from then on, and back into the text', async () => {
  const f = fixture();
  const [first, second] = (await f.call('canvas.write', { markdown: 'One\n\nTwo' })).blockIds;
  assert.deepEqual(await f.call('canvas.place', { blockId: first, column: 2, span: 4, at: .25 }).then(({ place, inText }) => ({ place, inText })), { place: { column: 2, span: 4, at: .25 }, inText: false });
  // (The older names still do; and a place need not be on a column.)
  await f.call('canvas.place', { blockId: second, col: 3.5, colSpan: 1 });
  const of = (id) => f.doc().blocks.find((block) => block.id === id);
  assert.deepEqual([of(first).place, of(first).at, of(second).place], [{ x: .083, w: .333 }, .25, { x: .208, w: .083 }], 'each its own place: one in the way is pushed down when laid out, not moved');
  // Back into the text.
  assert.deepEqual(await f.call('canvas.place', { blockId: second, automatic: true }).then(({ place, inText }) => ({ place, inText })), { place: null, inText: true });
  assert.equal(of(second).place, undefined);
  // Only what changes is given: the rest stays.
  assert.deepEqual((await f.call('canvas.place', { blockId: first, at: .5 })).place, { column: 2, span: 4, at: .5 });
  // Turned and mirrored where it stands; placed and turned in one call.
  assert.deepEqual((await f.call('canvas.place', { blockId: first, rotate: 270, mirror: 'h' })).place, { column: 2, span: 4, at: .5, rotate: -90, mirror: 'h' });
  assert.deepEqual([of(first).turn, of(first).flip, of(first).place], [-90, 'h', { x: .083, w: .333 }]);
  assert.deepEqual((await f.call('page.read', {})).blocks.find((block) => block.id === first).place, { column: 2, span: 4, at: .5, rotate: -90, mirror: 'h' });
  assert.deepEqual((await f.call('canvas.place', { blockId: first, rotate: 0, mirror: 'none' })).place, { column: 2, span: 4, at: .5 });
  assert.deepEqual((await f.call('canvas.place', { blockId: second, column: 9, span: 3, rotate: 90 })).place, { column: 9, span: 3, rotate: 90 });
  await assert.rejects(f.call('canvas.place', { blockId: first, mirror: 'sideways' }), /mirror is h/);
  await assert.rejects(f.call('canvas.place', { blockId: first, column: 25 }), /from 1 to 12/);
  await assert.rejects(f.call('canvas.place', { blockId: first, column: 10, span: 6 }), /room for 3 of the 12/);
  await assert.rejects(f.call('canvas.place', { blockId: first, column: 1, at: 2 }), /share of the page/);
  await assert.rejects(f.call('canvas.place', { column: 1 }), /give a blockId or a panelId/);
  await assert.rejects(f.call('canvas.place', { blockId: first }), /give a column, a span or at/);
  // One in the text has no height or turn of its own until it is given a column.
  await f.call('canvas.place', { blockId: second, automatic: true });
  await assert.rejects(f.call('canvas.place', { blockId: second, at: .5 }), /give the column/);
  await assert.rejects(f.call('canvas.place', { blockId: second, rotate: 90 }), /stands free on the page/);
});

test('an agent reads a page as its text block and its free nodes, and writes into the text or to a place', async () => {
  const f = fixture();
  // Written with no place: into the text.
  const [intro, more] = (await f.call('canvas.write', { markdown: 'Intro\n\nMore of it' })).blockIds;
  const page = await f.call('page.read', {});
  assert.deepEqual([page.canvas, page.textBlock], [1, { column: 1, span: 12, at: 0, height: 1, textColumns: 2 }]);
  assert.deepEqual(page.blocks.filter((block) => block.place).length, 0, 'in the text: no place of their own');
  // Written to a place: free nodes, the first there and the next under it.
  const written = await f.call('canvas.write', { markdown: 'Aside\n\nMore aside', column: 9, span: 4, at: .2 });
  assert.deepEqual(written.place, { column: 9, span: 4, at: .2 });
  const [aside, asideMore] = written.blockIds;
  const placeOf = async (id) => (await f.call('page.read', {})).blocks.find((block) => block.id === id).place;
  assert.deepEqual([await placeOf(intro), await placeOf(aside), await placeOf(asideMore)], [undefined, { column: 9, span: 4, at: .2 }, { column: 9, span: 4, at: .2 }]);
  // Written after a free block: by it, as wide as it. After one in the text: into the text.
  const [by] = (await f.call('canvas.write', { markdown: 'By the aside', after: aside })).blockIds;
  assert.deepEqual(await placeOf(by), { column: 9, span: 4, at: .2 });
  const [flowing] = (await f.call('canvas.write', { markdown: 'Into the text', after: intro })).blockIds;
  assert.equal(await placeOf(flowing), undefined);
  { const texts = f.texts(); const at = texts.indexOf('Intro'); assert.deepEqual(texts.slice(at, at + 3), ['Intro', 'Into the text', 'More of it'], 'at that place in the order of the text'); }
  // A long text with no place is in the text block, whatever else stands on the page.
  const essay = await f.call('canvas.write', { markdown: Array.from({ length: 5 }, (_, at) => 'Paragraph ' + at + '. ' + 'A sentence of the essay. '.repeat(8)).join('\n\n') });
  assert.equal(essay.place, undefined);
  assert.equal(essay.advice, undefined);
  void more;
});

test('pages can be listed and searched, and blocks and panels moved between them', async () => {
  const { call, doc, texts, measure } = fixture();
  await call('canvas.write', { markdown: '# Roadmap\n\nShip the settings dialog.\n\nFix the terminal check.' });
  await call('page.new', {});
  // Written on the new page: at the end of the chapter, and the reader is at it.
  const parking = await call('canvas.write', { markdown: '## Parking lot\n\nRevisit the terminal later.' });
  assert.equal(doc().blockId, parking.blockIds[0]);
  // The window now begins its second page there.
  measure([{ first: 'a' }, { first: parking.blockIds[0] }]);
  await call('panel.open', { url: 'https://example.com/terminal-docs' });
  const pages = await call('page.list', {});
  assert.deepEqual(pages.map((p) => [p.number, p.current, p.title, p.blocks, p.panels]), [[1, false, 'Roadmap', 5, 0], [2, true, 'Parking lot', 2, 1]]);

  const found = await call('canvas.search', { text: 'TERMINAL the' });
  assert.deepEqual(found.results.map((r) => [r.page, r.kind]), [[1, 'paragraph'], [2, 'paragraph']]);
  assert.match(found.results[0].text, /Fix the terminal check/);
  assert.equal(found.currentPage, 2);
  assert.equal((await call('canvas.search', { text: 'terminal-docs' })).results[0].kind, 'browser panel');
  assert.equal((await call('canvas.search', { text: 'nothing like this' })).matches, 0);

  const [first, second] = found.results;
  const moved = await call('canvas.move', { blockIds: [second.blockId, first.blockId], toPage: 2, show: true });
  assert.equal(moved.page, 2);
  // (Page 2 is a canvas of its own, with its empty line; the first keeps the one that ended it.)
  assert.deepEqual(texts(), ['Alpha', 'Beta', 'Roadmap', 'Ship the settings dialog.', '', 'Parking lot', 'Fix the terminal check.', 'Revisit the terminal later.', ''], 'kept in document order, at the end of page 2 before the trailing empty line');
  assert.equal(doc().blocks.find((block) => block.id === first.blockId).canvas, doc().blocks.at(-1).canvas, 'moved into the canvas page 2 is of');
  assert.equal(doc().blockId, first.blockId, 'show turns to them');
  await call('canvas.move', { blockIds: [first.blockId], before: doc().blocks[0].id });
  assert.equal(texts()[0], 'Fix the terminal check.');
  // The window measures again: its first page now begins with the block moved there.
  measure([{ first: doc().blocks[0].id }, { first: parking.blockIds[0] }]);

  const panelId = doc().panels[0].id;
  assert.equal((await call('canvas.move', { panelId, toPage: 1 })).page, 1);
  assert.equal(doc().panels[0].placement.blockId, doc().blocks[0].id, 'anchored to the block page 1 begins with');
  await assert.rejects(call('canvas.move', { blockIds: ['nope'], toPage: 1 }), /Unknown block nope/);
  await assert.rejects(call('canvas.move', { blockIds: [first.blockId], toPage: 9 }), /Unknown page 9\. The chapter showing has 2 pages/);
  await assert.rejects(call('canvas.move', { toPage: 1 }), /give either blockIds or a panelId/);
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

  const { Canvas } = require('../blocks/canvas.cjs');
  const { DatabaseSync } = require('node:sqlite');
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const doc = canvas.read();
  doc.blocks.push(...blocks);
  const saved = canvas.save({ baseRevision: doc.revision, canvas: doc });
  assert.equal(canvas.read().blocks.filter((b) => ['math', 'code'].includes(b.kind)).length, 4);
  saved.blocks.at(-1).lang = 'js';
  assert.throws(() => canvas.save({ baseRevision: saved.revision, canvas: saved }), /Invalid code block language/);
  canvas.close();
});

test('the outline can be listed without a search term, and a page can be read in full', async () => {
  const { call, measure } = fixture();
  await call('canvas.write', { markdown: '# Roadmap\n\nIntro text.\n\n## Mail\n\nMail notes.' });
  await call('page.new', {});
  const issues = await call('canvas.write', { markdown: '# Issues\n\n## Widgets\n\nSomething about widgets.' });
  measure([{ first: 'a' }, { first: issues.blockIds[0] }]);
  const outline = await call('canvas.search', { kinds: ['heading1', 'heading2'] });
  assert.deepEqual(outline.results.map((r) => [r.page, r.kind, r.text]), [[1, 'heading1', 'Roadmap'], [1, 'heading2', 'Mail'], [2, 'heading1', 'Issues'], [2, 'heading2', 'Widgets']]);
  assert.deepEqual((await call('canvas.search', { kinds: ['heading2'], page: 2 })).results.map((r) => r.text), ['Widgets']);
  assert.deepEqual((await call('canvas.search', { text: 'widgets', kinds: ['paragraph'] })).results.map((r) => r.kind), ['paragraph']);
  await assert.rejects(async () => call('canvas.search', {}), /give text to look for, or kinds to list/);
  await assert.rejects(async () => call('canvas.search', { kinds: ['heading1'], page: 9 }), /unknown page 9/);
  const second = await call('page.read', { number: 2 });
  assert.deepEqual([second.number, second.current], [2, true]);
  assert.deepEqual(second.blocks.filter((b) => b.text).map((b) => [b.kind, b.text]), [['heading1', 'Issues'], ['heading2', 'Widgets'], ['paragraph', 'Something about widgets.']]);
  const first = await call('page.read', { number: 1 });
  assert.deepEqual([first.number, first.current, first.blockId], [1, false, 'a']);
  assert.equal((await call('page.read', {})).number, 2, 'with nothing given, the page showing');
  await assert.rejects(async () => call('page.read', { number: 7 }), /Unknown page 7/);
});

test('search answers with each match\'s page title and where the match sits in its snippet, and goto opens a block or panel', async () => {
  const { call, doc, effects, measure } = fixture();
  await call('canvas.write', { markdown: '# Field notes\n\n' + 'Lorem ipsum dolor sit amet. '.repeat(6) + 'The heron waits by the river.' });
  await call('page.new', {});
  const sightings = await call('canvas.write', { markdown: '## Heron sightings\n\nTwo herons at dawn.' });
  measure([{ first: 'a' }, { first: sightings.blockIds[0] }]);
  await call('panel.open', { url: 'https://example.com/heron-map' });
  const found = await call('canvas.search', { text: 'heron' });
  assert.deepEqual(found.results.map((r) => [r.page, r.title, r.kind]), [[1, 'Field notes', 'paragraph'], [2, 'Heron sightings', 'heading2'], [2, 'Heron sightings', 'paragraph'], [2, 'Heron sightings', 'browser panel']]);
  for (const result of found.results) assert.equal(result.text.slice(result.at, result.at + 5).toLowerCase(), 'heron', 'at points at the match in ' + result.text);
  assert.match(found.results[0].text, /^…/, 'a long block is cut before the match');
  const outline = await call('canvas.search', { kinds: ['heading2'] });
  assert.deepEqual(Object.keys(outline.results[0]).sort(), ['blockId', 'kind', 'page', 'text', 'title'], 'a listing stays lean');

  // Many blocks stay quick: the page title is worked out once a page.
  for (let batch = 0; batch < 4; batch++)
    await call('canvas.write', { markdown: Array.from({ length: 100 }, (_, i) => 'Line ' + (batch * 100 + i) + ' about herons.').join('\n\n') });
  const started = performance.now();
  const wide = await call('canvas.search', { text: 'herons', limit: 50 });
  assert(performance.now() - started < 200, 'searching 400 blocks took ' + (performance.now() - started) + 'ms');
  assert.equal(wide.results.length, 50);
  assert(wide.truncated && wide.matches > 400);

  await call('page.show', { number: 1 });
  const panel = found.results.at(-1);
  const went = await call('canvas.goto', { panelId: panel.panelId });
  assert.deepEqual([went.page, went.panelId], [2, panel.panelId]);
  assert.equal(doc().blockId, doc().panels.find((item) => item.id === panel.panelId).placement.blockId, 'the reader is at the block the panel is anchored to');
  assert.deepEqual(effects.at(-1), { element: { kind: 'panel', id: panel.panelId }, action: 'highlight' });
  await assert.rejects(async () => call('canvas.goto', { panelId: 'nope' }), /unknown panel nope/);
  const block = found.results[0];
  assert.equal((await call('canvas.goto', { blockId: block.blockId })).page, 1);
  assert.deepEqual(effects.at(-1), { element: { kind: 'block', id: block.blockId }, action: 'highlight' });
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

test('the canvas store accepts tables and list levels, and refuses malformed ones', () => {
  const { Canvas } = require('../blocks/canvas.cjs');
  const { DatabaseSync } = require('node:sqlite');
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  let doc = canvas.read();
  doc.blocks.push(...markdownToBlocks('- a\n  - b\n\n| x | y |\n| - | - |\n| 1 | 2 |'));
  doc = canvas.save({ baseRevision: doc.revision, canvas: doc });
  const saved = canvas.read().blocks;
  assert.equal(saved.find((b) => b.kind === 'listItem' && b.level === 1).runs[0].text, 'b');
  assert.equal(saved.find((b) => b.kind === 'table').rows[1][1][0].text, '2');
  const broken = (change, message) => {
    const copy = structuredClone(canvas.read());
    change(copy.blocks);
    assert.throws(() => canvas.save({ baseRevision: copy.revision, canvas: copy }), message);
  };
  broken((blocks) => { blocks.find((b) => b.level === 1).level = 9; }, /Invalid list level/);
  broken((blocks) => { blocks.find((b) => b.kind === 'table').rows[1].pop(); }, /Invalid table block/);
  broken((blocks) => { blocks.find((b) => b.kind === 'table').aligns = ['up', 'left']; }, /Invalid table block/);
  broken((blocks) => { blocks.find((b) => b.kind === 'table').rows[0][0] = [{ text: 1 }]; }, /Invalid table block/);
  canvas.close();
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
  assert.equal(f.doc().panels.length, 0);
});

test('a search hit names its block and where the match starts in it, and goto, write and erase work on that block', async () => {
  const f = fixture();
  f.doc().blocks[0].runs[0].text = 'Alpha Beta';
  const hit = (await f.call('canvas.search', { text: 'Beta' })).results[0];
  assert.deepEqual([hit.blockId, hit.offset, hit.page], ['a', 6, 1]);
  assert.equal(hit.logicalId, undefined, 'a block is its own address: there are no fragments');
  const nav = await f.call('canvas.goto', { blockId: hit.blockId });
  assert.deepEqual([nav.page, nav.blockId], [1, 'a']);
  assert.deepEqual(f.effects.at(-1), { element: { kind: 'block', id: 'a' }, action: 'highlight' });
  await f.call('canvas.write', { replace: 'a', markdown: 'Replacement' });
  assert.equal(f.doc().blocks[0].id, 'a', 'a replaced block keeps its id');
  assert.equal((await f.call('canvas.search', { text: 'Replacement' })).matches, 1);
  assert(!JSON.stringify(f.doc().blocks).includes('Alpha Beta'));
  await f.call('canvas.erase', { blockIds: ['a'] });
  assert(!f.doc().blocks.some((b) => b.id === 'a'));
});

test('a page number is the window\'s: a chapter the window shows on three screens is pages 1 to 3 for every command', async () => {
  // The window shows the chapter as three pages: a b | c d | e.
  const f = fixture({ blocks: ['a', 'b', 'c', 'd', 'e'], pages: [{ first: 'a' }, { first: 'c' }, { first: 'e' }] });
  const list = await f.call('page.list', {});
  assert.deepEqual(list.map((page) => [page.number, page.blockId, page.current, page.title, page.blocks]), [[1, 'a', true, 'Text a', 2], [2, 'c', false, 'Text c', 2], [3, 'e', false, 'Text e', 1]]);
  assert(list.every((page) => !('pageId' in page)));
  // Reading a page by number gives what the window shows on it.
  const second = await f.call('page.read', { number: 2 });
  assert.deepEqual([second.number, second.blockId, second.blocks.map((block) => block.id)], [2, 'c', ['c', 'd']]);
  // Showing page 3 takes the reader to the block it begins with.
  assert.deepEqual(await f.call('page.show', { number: 3 }), { number: 3, blockId: 'e', revision: 2 });
  assert.equal(f.doc().blockId, 'e');
  assert.deepEqual((await f.call('page.list', {})).map((page) => page.current), [false, false, true]);
  assert.equal((await f.call('page.read', {})).number, 3, 'with nothing named, the page the window shows');
  // Going to a block says which of the window's pages it is on.
  { const { revision, ...went } = await f.call('canvas.goto', { blockId: 'd' }); assert.deepEqual(went, { page: 2, blockId: 'd' }); }
  assert.equal(f.doc().blockId, 'd');
  // A block on the page showing is where the reader is from then on; going where the reader is
  // already writes nothing.
  const there = await f.call('canvas.goto', { blockId: 'c' });
  assert.deepEqual([there.page, f.doc().blockId], [2, 'c']);
  assert.equal((await f.call('canvas.goto', { blockId: 'c' })).revision, there.revision);
  { const { revision, ...went } = await f.call('canvas.goto', { page: 1 }); assert.deepEqual(went, { page: 1 }); }
  // A search hit is on the window's page that holds its block.
  const found = await f.call('canvas.search', { text: 'text' });
  assert.deepEqual([found.pages, found.currentPage, found.results.map((hit) => [hit.blockId, hit.page])], [3, 1, [['a', 1], ['b', 1], ['c', 2], ['d', 2], ['e', 3]]]);
  assert.deepEqual((await f.call('canvas.search', { text: 'text', page: 2 })).results.map((hit) => hit.blockId), ['c', 'd']);
  // Blocks moved to page 1 go to the end of what it shows: before the block page 2 begins with.
  // (The window's last report still begins a page at e: a b / e / c d, until it measures again.)
  const moved = await f.call('canvas.move', { blockIds: ['e'], toPage: 1 });
  assert.deepEqual([moved.page, f.doc().blocks.map((block) => block.id)], [2, ['a', 'b', 'e', 'c', 'd']]);
  // A panel opened while the reader is at a block is anchored to it, and is on that page.
  await f.call('canvas.goto', { blockId: 'd' });
  const opened = await f.call('panel.open', { sourceId: 'workspace.processes', title: 'Searchable monitor' });
  assert.equal(f.doc().panels.find((panel) => panel.id === opened.panelId).placement.blockId, 'd');
  const pinned = await f.call('panel.open', { sourceId: 'workspace.processes', title: 'Searchable pinned monitor', pinned: true });
  const searchPanels = async (args) => (await f.call('canvas.search', { text: 'searchable monitor', ...args })).results.map((hit) => hit.panelId);
  assert.deepEqual(await searchPanels({}), [opened.panelId, pinned.panelId]);
  assert.deepEqual(await searchPanels({ page: 1 }), []);
  assert.deepEqual(await searchPanels({ page: 2 }), []);
  assert.deepEqual(await searchPanels({ page: 3 }), [opened.panelId]);
  assert.deepEqual((await f.call('page.list', {})).map((page) => page.panels), [0, 0, 1]);
  // Text written with no place named goes to the end of what the page showing shows.
  await f.call('page.show', { number: 1 });
  const written = await f.call('canvas.write', { markdown: 'Written here' });
  assert.deepEqual(f.doc().blocks.map((block) => block.id), ['a', 'b', written.blockIds[0], 'e', 'c', 'd']);
  // A new page is a new canvas after the window's pages: a page of its own.
  const fresh = await f.call('page.new', {});
  assert.deepEqual([fresh.number, f.doc().blocks.length, f.doc().blocks.at(-1).canvas], [4, 7, fresh.canvas]);
});

test('canvas.move to a page that ends where a block being moved begins the next page puts it at that page\'s end', async () => {
  const block = (id) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text: id, marks: [] }] });
  let doc = { id: 'workspace', revision: 1, blockId: null, blocks: ['a', 'b', 'c', 'd', 'e'].map(block), panels: [] };
  const cmds = new Map();
  registerCanvasWrite({ add: (name, _f, _r, fn) => cmds.set(name, fn), canvas: { read: () => structuredClone(doc) },
    save: async ({ canvas }) => { doc = { ...canvas, revision: canvas.revision + 1 }; return doc; },
    geometry: () => ({ revision: 1, pages: [{ first: 'a' }, { first: 'c' }, { first: 'e' }] }) });
  await cmds.get('canvas.move')({ blockIds: ['c'], toPage: 1 });
  assert.deepEqual(doc.blocks.map((item) => item.id), ['a', 'b', 'c', 'd', 'e'], 'not sent to the end of the chapter');
  await cmds.get('canvas.move')({ blockIds: ['c', 'd'], toPage: 1 });
  assert.deepEqual(doc.blocks.map((item) => item.id), ['a', 'b', 'c', 'd', 'e']);
});
