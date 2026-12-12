const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { Canvas } = require('../canvas/blocks/canvas.cjs');
const { Commands } = require('../access/commands.cjs');
const { registerBookCommands } = require('./books-commands.cjs');
const { registerCanvasWrite } = require('../canvas/editing/canvas-write.cjs');

function setup() {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Book 1' });
  const cmds = new Commands();
  const add = cmds.add.bind(cmds);
  const changes = [];
  canvas.onChange = (revision, why) => changes.push({ revision, why });
  // The app's side of the book tools: it answers at once and never switches.
  const asked = [];
  const books = { agentCall: (name, args) => { asked.push({ name, args }); return { name, ...args }; } };
  const stopped = [];
  const { deleteChapter } = registerBookCommands({ add, canvas, books, endProcesses: async (panels, reason) => { stopped.push({ panels: panels.map((panel) => panel.id), reason }); return panels.map((panel) => panel.id); } });
  registerCanvasWrite({ add, canvas, save: (args) => canvas.save(args) });
  const principal = { id: 'test', grants: new Set(cmds.handlers.keys()) };
  return { canvas, changes, asked, cmds, stopped, deleteChapter, call: (name, args = {}) => cmds.call(name, args, principal) };
}

test('chapter tools list, create, rename and open chapters; page tools work in the chapter showing', async () => {
  const { canvas, changes, call } = setup();
  await call('canvas.write', { markdown: '# Opening\n\nThe first chapter.' });
  const created = await call('chapter.create', { title: 'Methods' });
  assert.equal(created.number, 2);
  assert.equal(changes.at(-1).why, 'chapter.create', 'a chapter change is announced like a save');
  assert.equal((await call('page.list')).length, 0, 'page numbers count within the chapter showing: a new chapter has none yet');
  await call('canvas.write', { markdown: 'We measured the flux $\\Phi$ twice.' });
  const fresh = await call('page.new');
  assert.equal(fresh.number, 2, 'a new page after the one showing');
  assert.equal((await call('page.list')).length, 2, 'shown, not kept yet');
  const list = await call('chapter.list');
  assert.deepEqual(list.chapters.map((chapter) => [chapter.number, chapter.title, chapter.pages, chapter.current]), [[1, 'Chapter 1', 1, false], [2, 'Methods', 1, true]],
    'pages counted: a page with nothing on it is not kept');
  await call('chapter.rename', { number: 1, title: 'Introduction' });
  await call('chapter.open', { number: 1 });
  assert.equal(canvas.read().chapters[0].title, 'Introduction');
  assert.equal((await call('page.read')).nodes[0].blocks[0].text, 'Opening');
  await assert.rejects(call('chapter.open', {}), /give a chapterId or a chapter number/);
  await assert.rejects(call('chapter.open', { number: 9 }), /Unknown chapter 9/);
});

test('search covers the whole book and says which chapter; goto opens that chapter', async () => {
  const { canvas, call } = setup();
  await call('canvas.write', { markdown: '# Alpha\n\nnothing here' });
  await call('chapter.create', { title: 'Second' });
  const written = await call('canvas.write', { markdown: '## Needle in the second chapter' });
  await call('chapter.open', { number: 1 });
  const found = await call('canvas.search', { text: 'needle' });
  assert.equal(found.matches, 1);
  assert.equal(found.results[0].chapter, 2);
  assert.equal(found.results[0].chapterTitle, 'Second');
  assert.equal(found.results[0].page, 1, 'every chapter\'s pages are stored: a hit has its page');
  assert.equal(found.results[0].blockId, written.blockIds[0]);
  assert.ok(!('pageId' in found.results[0]));
  assert.equal(found.chapters, 2);
  assert.equal(found.currentChapter, 1);
  const outline = await call('canvas.search', { kinds: ['heading1', 'heading2'] });
  assert.deepEqual(outline.results.map((result) => [result.chapter, result.text]), [[1, 'Alpha'], [2, 'Needle in the second chapter']]);
  assert.equal((await call('canvas.search', { kinds: ['heading2'], chapter: 1 })).matches, 0);
  await assert.rejects(call('canvas.search', { text: 'x', chapter: 3 }), /unknown chapter 3/);
  const went = await call('canvas.goto', { blockId: written.blockIds[0] });
  assert.deepEqual([went.page, went.blockId], [1, written.blockIds[0]]);
  assert.equal(canvas.read().chapters[1].current, true, 'goto opened the chapter of the block');
  const here = await call('canvas.search', { text: 'needle' });
  assert.equal(here.results[0].page, 1);
});

test('a page moves to another place or another chapter, keeping its id; the only book tools are list and rename of this book', async () => {
  const { asked, cmds, call, canvas } = setup();
  await call('canvas.write', { markdown: 'page one' });
  await call('page.new');
  const two = await call('canvas.write', { markdown: 'page two' });
  await call('chapter.create', { title: 'Later', open: false });
  const pages = await call('page.list');
  assert.deepEqual(pages.map((page) => page.title), ['page one', 'page two']);
  await assert.rejects(call('page.move', { page: 3, chapter: 2 }), /unknown page 3/);
  const moved = await call('page.move', { page: 2, chapter: 2 });
  assert.deepEqual([moved.chapter, moved.number, moved.pageId], [2, 1, pages[1].id]);
  assert.equal((await call('page.list')).length, 1);
  assert.ok(!canvas.read().blocks.some((block) => block.id === two.blockIds[0]));
  await assert.rejects(call('page.move', { page: 1 }), /give position/);
  // The window's shape: { pageId, chapterId }.
  await call('page.move', { pageId: pages[1].id, chapterId: canvas.chapters()[0].chapterId, position: 1 });
  assert.deepEqual(canvas.read().pages.map((page) => page.id), [pages[1].id, pages[0].id]);
  await call('book.list');
  await call('book.rename', { title: 'Renamed' });
  await assert.rejects(call('book.rename', { bookId: 'b2', title: 'Other' }), /Unknown argument bookId/);
  for (const name of ['book.open', 'book.create', 'book.import']) await assert.rejects(call(name, {}), new RegExp('^Error: Unknown operation ' + name.replace('.', '\\.') + '$'));
  assert.deepEqual(asked.map((item) => item.name), ['book.list', 'book.rename']);
  assert.deepEqual([...cmds.handlers.keys()].filter((name) => name.startsWith('book.')).sort(), ['book.list', 'book.rename']);
  for (const [name, { descriptor }] of cmds.handlers) if (name.startsWith('book.')) assert.ok(!('password' in descriptor.inputSchema.properties), name + ' takes no password');
});

test('chapter.move puts a chapter at another place, with the revision check', async () => {
  const { canvas, changes, call } = setup();
  await call('chapter.create', { title: 'Two', open: false });
  await call('chapter.create', { title: 'Three', open: false });
  const titles = () => canvas.read().chapters.map((chapter) => chapter.title);
  const three = canvas.chapters()[2].chapterId;
  const moved = await call('chapter.move', { chapterId: three, position: 1 });
  assert.deepEqual([moved.number, moved.title], [1, 'Three']);
  assert.equal(changes.at(-1).why, 'chapter.move');
  assert.deepEqual(titles(), ['Three', 'Chapter 1', 'Two']);
  // By number, and past the end goes last.
  await call('chapter.move', { number: 1, position: 99 });
  assert.deepEqual(titles(), ['Chapter 1', 'Two', 'Three']);
  // A view read before another change is refused; the current one is taken.
  const stale = canvas.read().revision;
  await call('canvas.write', { markdown: 'a change in between' });
  await assert.rejects(call('chapter.move', { number: 3, position: 1, baseRevision: stale }), /Revision conflict/);
  assert.deepEqual(titles(), ['Chapter 1', 'Two', 'Three'], 'nothing moved');
  await call('chapter.move', { number: 3, position: 2, baseRevision: canvas.read().revision });
  assert.deepEqual(titles(), ['Chapter 1', 'Three', 'Two']);
  await assert.rejects(call('chapter.move', { number: 1, position: 0 }), /give position/);
  await assert.rejects(call('chapter.move', { number: 7, position: 1 }), /Unknown chapter 7/);
  // The chapter showing stays the one showing, wherever it now is.
  assert.equal(canvas.read().chapters.find((chapter) => chapter.current).title, 'Chapter 1');
});

test('pages are reordered by page.move with the revision check, and the order survives a reload', async () => {
  const { canvas, call } = setup();
  for (const text of ['first', 'second', 'third']) {
    if (text !== 'first') await call('page.new');
    await call('canvas.write', { markdown: text });
  }
  const titles = async () => (await call('page.list')).map((page) => page.title);
  assert.deepEqual(await titles(), ['first', 'second', 'third']);
  await call('page.move', { page: 3, position: 1 });
  assert.deepEqual(await titles(), ['third', 'first', 'second']);
  await call('chapter.create', { title: 'Two', open: false });
  const stale = canvas.read().revision - 1;
  await assert.rejects(call('page.move', { page: 1, chapter: 2, baseRevision: stale }), /Revision conflict/);
  assert.deepEqual(new Canvas(canvas.db).read().pages.map((page) => page.id), canvas.read().pages.map((page) => page.id));
});

test('deleting a chapter takes its pages and widgets with it and ends their processes; the last chapter stays', async () => {
  const { canvas, call, stopped, deleteChapter, cmds } = setup();
  assert.equal(cmds.handlers.has('chapter.delete'), false, 'not a command: no grant reaches it');
  await assert.rejects(deleteChapter({ number: 1 }), /only this chapter/);
  const created = await call('chapter.create', { title: 'Doomed' });
  const written = await call('canvas.write', { markdown: 'in the doomed chapter' });
  // A terminal and a shell widget on its text, and one pinned to the workspace.
  const doc = canvas.read();
  doc.panels.push({ id: 'panel.terminal.t1', kind: 'terminal', config: { sessionId: 't1', interactive: true }, placement: { kind: 'page' } },
    { id: 'panel.shell.p1', kind: 'shell', config: { processId: 'p1' }, placement: { kind: 'page' } },
    { id: 'panel.pinned', kind: 'terminal', config: { sessionId: 't2' }, placement: { kind: 'workspace' } });
  doc.nodes.push({ id: 'panel.terminal.t1', type: 'widget', page: doc.pageId, x: 0, y: -0.4, width: 0.4, height: 0.25 },
    { id: 'panel.shell.p1', type: 'widget', page: doc.pageId, x: 0, y: 0, width: 0.4, height: 0.25 });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  await assert.rejects(deleteChapter({}), /give the chapterId or the number/);
  await assert.rejects(deleteChapter({ chapterId: created.chapterId, baseRevision: 0 }), /Revision conflict/);
  const result = await deleteChapter({ chapterId: created.chapterId, baseRevision: canvas.read().revision });
  assert.deepEqual([result.title, result.blocks], ['Doomed', 1]);
  assert.deepEqual(result.widgets.sort(), ['panel.shell.p1', 'panel.terminal.t1']);
  assert.equal(stopped.length, 1);
  assert.deepEqual([stopped[0].panels.sort(), stopped[0].reason], [['panel.shell.p1', 'panel.terminal.t1'], 'Its chapter "Doomed" was deleted.']);
  const after = canvas.read();
  assert.deepEqual(after.chapters.map((chapter) => [chapter.title, chapter.current]), [['Chapter 1', true]], 'the chapter before it shows');
  assert.deepEqual(canvas.panels().map((panel) => panel.id), ['panel.pinned'], 'only the pinned panel is left');
  assert.equal((await call('canvas.search', { text: 'doomed' })).matches, 0);
  for (const table of ['block', 'node', 'book_page']) assert.equal(canvas.db.prepare('SELECT count(*) AS n FROM ' + table + ' WHERE chapter_id = ?').get(created.chapterId).n, 0, 'no rows of it are left: ' + table);
  assert.equal(canvas.locate(written.blockIds[0]), null);
});
