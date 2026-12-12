const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Canvas } = require('../blocks/canvas.cjs');
const { Commands } = require('../../access/commands.cjs');
const { build, collect, registerExport } = require('./export.cjs');
const { MountRegistry } = require('../../extensions/registry.cjs');
const { port } = require('../../extensions/document-renderer.cjs');
const { extension: pdf } = require('../../extensions/export-pdf/index.cjs');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const run = (text, marks = [], extra = {}) => ({ text, marks, ...extra });
const block = (kind, runs, extra = {}) => ({ id: Math.random().toString(36).slice(2), kind, align: 'left', runs, ...extra });
const N = require('../blocks/nodes.mjs');
// Blocks laid out on pages, each in a block of the page of its own, one under another: pages is
// [[blocks of page 1], [blocks of page 2], …]. (In reverse order of y, to show reading order is
// by place, not by the order the rows are kept in.)
function lay(doc, pages) {
  doc.pages = pages.map((_, index) => ({ id: 'page-' + (index + 1) + '-' + doc.chapterId }));
  doc.nodes = [];
  doc.blocks = [];
  pages.forEach((blocks, index) => blocks.forEach((item, at) => {
    const node = { id: 'n-' + item.id, type: N.typeFor(item.kind), page: doc.pages[index].id, x: -0.4, y: -0.49 + at * 0.05, width: 0.8, height: 0.04 };
    doc.nodes.unshift(node);
    doc.blocks.unshift({ ...item, node: node.id });
  }));
  doc.pageId = doc.pages[0]?.id ?? null;
  return doc;
}
function book() {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Field notes' });
  const doc = canvas.read();
  const blocks = [
    block('heading1', [run('Results')]),
    block('paragraph', [run('Plain, '), run('bold', ['bold']), run(', '), run(' italic ', ['italic']), run(', '), run('under', ['underline']), run(', '), run('a`b', ['code']), run(' and '), run('E=mc^2', ['math']), run(' with a '), run('link', [], { link: 'https://example.com/a b' }), run('. Not *markdown* <b>html</b> # x')]),
    block('listItem', [run('first')]), block('listItem', [run('second')]),
    block('paragraph', [run('# not a heading\n- not a list')], { align: 'center' }),
    block('math', [run('\\int_0^1 x\\,dx = \\tfrac12')], { align: 'center' }),
    block('code', [run('const s = "```";\nif (a < b) {}\n')], { lang: 'js' }),
    block('image', [], { src: PNG, alt: 'a dot' }),
    block('heading2', [run('<script>alert(1)</script>')]),
    block('paragraph', [run('Second page')], { id: 'page-two' }),
  ];
  lay(doc, [blocks.slice(0, -1), blocks.slice(-1)]);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.createChapter({ title: 'Appendix' });
  const appendix = lay(canvas.read(), [[block('paragraph', [run('In the appendix')])]]);
  canvas.save({ baseRevision: appendix.revision, canvas: appendix });
  canvas.openChapter({ number: 1 });
  return canvas;
}

test('Markdown keeps every block kind and mark, escapes what would read as syntax', async () => {
  const canvas = book();
  const { bytes } = await build(canvas, { format: 'markdown', what: 'page', page: 1 });
  const md = bytes.toString('utf8');
  assert.match(md, /^# Results\n\n/);
  assert.ok(md.includes('Plain, **bold**,  *italic* , <u>under</u>, ``a`b`` and $E=mc^2$ with a [link](https://example.com/a%20b)'), md);
  assert.ok(md.includes('Not \\*markdown\\* \\<b\\>html\\</b\\> # x'));
  assert.ok(md.includes('- first\n- second'), 'list items stay one list');
  assert.ok(md.includes('\\# not a heading\\\n\\- not a list'), 'a line that would read as syntax is escaped; a line break is kept');
  assert.ok(md.includes('$$\n\\int_0^1 x\\,dx = \\tfrac12\n$$'));
  assert.ok(md.includes('````js\nconst s = "```";\nif (a < b) {}\n````'), 'the fence is longer than any backtick run inside');
  assert.ok(md.includes('![a dot](' + PNG + ')'));
  assert.ok(!md.includes('Second page'), 'one page only');
});

test('standalone HTML: MathML maths, escaped code, inline images, nothing to load', async () => {
  const canvas = book();
  const html = (await build(canvas, { format: 'html', what: 'chapter' })).bytes.toString('utf8');
  assert.match(html, /^<!doctype html>/);
  assert.ok(html.includes('<title>Chapter 1</title>'));
  assert.ok(html.includes('<math'), 'maths is MathML');
  assert.ok(html.includes('<annotation encoding="application/x-tex">E=mc^2</annotation>'), 'the TeX travels along');
  assert.ok(html.includes('<pre><code class="language-js">const s = &quot;```&quot;;\nif (a &lt; b) {}</code></pre>'));
  assert.ok(html.includes('<img src="' + PNG + '" alt="a dot">'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && !html.includes('<script'), 'no script gets in');
  assert.ok(html.includes('<ul><li>first</li>\n<li>second</li>\n</ul>'));
  assert.ok(html.includes('<p style="text-align:center">'));
  assert.ok(html.includes('<a href="https://example.com/a%20b">link</a>'));
  assert.ok(html.includes('Second page') && !html.includes('In the appendix'), 'the chapter showing, all of it');
  assert.ok(!/\b(src|href)="(?!data:|https:)/.test(html), 'nothing is loaded from elsewhere');
});

test('scopes: a page, a chapter by number, the whole book with chapter titles', async () => {
  const canvas = book();
  assert.deepEqual(collect(canvas, { what: 'page', page: 2 }).chapters[0].blocks.map((item) => item.id), ['page-two']);
  assert.equal(collect(canvas, { what: 'page' }).chapters[0].blocks.length, 9, 'the page showing');
  assert.equal(collect(canvas, { what: 'chapter' }).chapters[0].blocks.at(-1).id, 'page-two', 'a chapter page by page');
  assert.equal(collect(canvas, { what: 'chapter' }).chapters[0].blocks[0].kind, 'heading1', 'each page in reading order');
  assert.equal(collect(canvas, { what: 'chapter', chapter: 2 }).title, 'Appendix');
  const whole = collect(canvas, { what: 'book' });
  assert.equal(whole.title, 'Field notes');
  assert.deepEqual(whole.chapters.map((chapter) => chapter.blocks.length), [10, 1]);
  const md = (await build(canvas, { format: 'markdown', what: 'book' })).bytes.toString('utf8');
  assert.ok(md.includes('# Chapter 1\n\n# Results') && md.includes('---\n\n# Appendix\n\nIn the appendix'));
  const html = (await build(canvas, { format: 'html', what: 'book' })).bytes.toString('utf8');
  assert.ok(html.includes('<h1 class="chapter">Appendix</h1>'));
  assert.throws(() => collect(canvas, { what: 'chapter', chapter: 3 }), /Unknown chapter 3/);
  assert.throws(() => collect(canvas, { what: 'page', page: 7 }), /Unknown page 7/);
  assert.ok(html.includes('<hr class="page">'), 'a page break between pages');
  await assert.rejects(build(canvas, { format: 'docx' }), /Unknown export format docx/);
  await assert.rejects(build(canvas, { format: 'pdf' }), /needs the desktop app/);
});

test('document.export writes only where the user chose, and says so when they cancel', async t => {
  const canvas = book();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-export-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cmds = new Commands();
  const registry = new MountRegistry();
  t.after(() => registry.close());
  const asked = [];
  let onDialog;
  let answer = path.join(dir, 'picked.html');
  const printed = [];
  registerExport({ add: cmds.add.bind(cmds), canvas, registry, choose: async (offer) => { asked.push(offer); onDialog?.(); return answer; },
    printToPDF: async (html) => { printed.push(html); return Buffer.from('%PDF-1.7 fake'); } });
  const call = (args) => cmds.call('document.export', args, { id: 't', grants: new Set(['document.export']) });
  const saved = await call({ format: 'html', what: 'book' });
  assert.equal(saved.saved, answer);
  assert.equal(saved.chapters, 2);
  assert.deepEqual(asked[0], { title: 'Field notes', extension: 'html', label: 'HTML document' });
  assert.ok(fs.readFileSync(answer, 'utf8').includes('In the appendix'));
  answer = path.join(dir, 'picked.pdf');
  await call({ format: 'pdf', what: 'page' });
  assert.ok(printed[0].startsWith('<!doctype html>'), 'PDF is the HTML, printed');
  assert.equal(fs.readFileSync(answer, 'utf8'), '%PDF-1.7 fake');
  answer = null;
  const cancelled = await call({ format: 'markdown' });
  assert.equal(cancelled.cancelled, true);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['picked.html', 'picked.pdf']);
  const formats = await cmds.call('document.export.formats', {}, { id: 't', grants: new Set(['document.export.formats']) });
  assert.deepEqual(formats, [
    { id: 'markdown', label: 'Markdown (.md)' },
    { id: 'html', label: 'HTML (.html)' },
    { id: 'pdf', label: 'PDF (.pdf)' },
  ]);
  assert.deepEqual(registry.ports(port).map(({ name }) => name), formats.map(({ id }) => id));
  const extra = registry.mount('test-text-export', {
    id: 'test-text-export',
    activate(ctx) {
      ctx.provide('text', { ...port, value: {
        mediaType: 'text/plain', extension: 'txt', label: 'Text', menuLabel: 'Text (.txt)',
        render: doc => Buffer.from(doc.title),
      } });
    },
  });
  const list = () => cmds.call('document.export.formats', {}, { id: 't', grants: new Set(['document.export.formats']) });
  assert.deepEqual((await list()).at(-1), { id: 'text', label: 'Text (.txt)' });
  answer = path.join(dir, 'picked.txt');
  await call({ format: 'text', what: 'book' });
  assert.equal(fs.readFileSync(answer, 'utf8'), 'Field notes');
  const opened = Promise.withResolvers();
  const choice = Promise.withResolvers();
  answer = choice.promise;
  onDialog = opened.resolve;
  const pending = call({ format: 'text', what: 'book' });
  await opened.promise;
  extra.dispose();
  const latePath = path.join(dir, 'late.txt');
  choice.resolve(latePath);
  await assert.rejects(pending, /detached/);
  assert.equal(fs.existsSync(latePath), false);
  assert.deepEqual(await list(), formats);
  await assert.rejects(call({ format: 'text' }));
});

test('the PDF extension uses the renderer supplied by its HTML dependency', async t => {
  const registry = new MountRegistry();
  t.after(() => registry.close());
  const html = registry.mount('alternate-html', {
    id: 'test-html',
    activate(ctx) {
      ctx.provide('html', { ...port, value: { mediaType: 'text/html', render: doc => Buffer.from('<p>' + doc.title + '</p>') } });
    },
  });
  const plainMount = registry.mount('plain-export', { id: 'plain-export', activate(ctx) {
    ctx.provide('text', { ...port, value: { mediaType: 'text/plain', render: () => Buffer.from('text') } });
  } });
  assert.throws(() => registry.mount('export-pdf', pdf, {
    htmlRef: { mountId: 'plain-export', name: 'text' },
  }), /needs an HTML renderer/);
  plainMount.dispose();
  const mountedPdf = registry.mount('export-pdf', pdf, {
    htmlRef: { mountId: html.id, name: 'html' },
    printToPDF: async markup => {
      assert.equal(markup, '<p>Captured title</p>');
      return Buffer.from('%PDF-test');
    },
  });
  assert.throws(() => html.dispose(), /still depends on alternate-html/);
  const renderer = registry.resolve({ mountId: mountedPdf.id, name: 'pdf' }, port);
  assert.equal((await renderer.render({ title: 'Captured title' })).toString(), '%PDF-test');
  mountedPdf.dispose();
  html.dispose();
  assert.deepEqual(registry.ports(port), []);
});

test('selection export clips UTF-16 ranges across blocks and preserves rich blocks', async () => {
  const first = block('paragraph', [run('discard '), run('A😀', ['bold']), run(' linked', [], { link: 'https://example.com' })], { id: 'first' });
  const image = block('image', [], { src: PNG, alt: 'between' });
  const last = block('paragraph', [run('Finish hidden')], { id: 'last' });
  const doc = lay({ bookId: 'book', revision: 3, chapterId: 'chapter' }, [[first, image, last]]);
  const canvas = { read: () => doc };
  const selection = { bookId: 'book', revision: 3, start: { blockId: first.id, offset: 8 }, end: { blockId: last.id, offset: 6 } };
  const args = { what: 'selection', selection };
  const markdown = await build(canvas, { ...args, format: 'markdown' });
  assert.equal(markdown.bytes.toString(), '**A😀** [linked](https://example.com/)\n\n![between](' + PNG + ')\n\nFinish\n');
  const html = await build(canvas, { ...args, format: 'html' });
  assert.match(html.bytes.toString(), /<strong>A😀<\/strong>.*href="https:\/\/example\.com\/"/);
  assert.match(html.bytes.toString(), /<img .*alt="between">/);
  assert.doesNotMatch(html.bytes.toString(), /discard|Finish hidden/);
  const pdf = await build(canvas, { ...args, format: 'pdf' }, { printToPDF: async markup => {
    assert.match(markup, /<strong>A😀<\/strong>/);
    assert.doesNotMatch(markup, /Finish hidden/);
    return '%PDF test';
  } });
  assert.equal(pdf.bytes.toString(), '%PDF test');

  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, revision: 2 } }), /document changed/);
  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, bookId: 'another' } }), /another book/);
  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, start: { blockId: 'first', offset: 10 } } }), /Unicode/);
  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, start: { blockId: 'first', offset: 100 } } }), /outside its block/);
  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, start: selection.end, end: selection.start } }), /reading order/);
  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, end: selection.start } }), /reading order/);
  assert.throws(() => collect(canvas, { ...args, selection: { ...selection, end: { blockId: 'elsewhere', offset: 0 } } }), /outside the chosen chapter/);

  const formula = block('paragraph', [run('Use '), run('x^2', ['math']), run(' here')], { id: 'formula' });
  const formulaCanvas = { read: () => lay({ ...doc }, [[formula]]) };
  assert.throws(() => collect(formulaCanvas, { ...args, selection: { ...selection,
    start: { blockId: 'formula', offset: 5 }, end: { blockId: 'formula', offset: 7 } } }), /formula must be selected whole/);
});

test('selection export cancels the file write if the book closes while the save dialog is open', async t => {
  const canvas = book();
  const doc = canvas.read();
  const heading = doc.blocks[0];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-export-cancel-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'selected.md');
  const dialogOpened = Promise.withResolvers();
  const dialogResult = Promise.withResolvers();
  const cmds = new Commands();
  registerExport({ add: cmds.add.bind(cmds), canvas, choose: () => {
    dialogOpened.resolve();
    return dialogResult.promise;
  } });
  const principal = { id: 'selection-test', grants: new Set(['document.export']) };
  const selection = { bookId: doc.bookId, revision: doc.revision,
    start: { blockId: heading.id, offset: 0 }, end: { blockId: heading.id, offset: 3 } };
  await assert.rejects(cmds.call('document.export', { format: 'markdown', selection }, principal), /Use what: selection/);
  const pending = cmds.call('document.export', { what: 'selection', format: 'markdown', selection }, principal);
  await dialogOpened.promise;
  cmds.close('The book closed.');
  dialogResult.resolve(target);
  await assert.rejects(pending, /The book closed/);
  assert.equal(fs.existsSync(target), false);
});
