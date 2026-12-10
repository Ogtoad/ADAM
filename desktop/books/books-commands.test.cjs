const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { Canvas } = require('../canvas/blocks/canvas.cjs');
const { Commands } = require('../access/commands.cjs');
const { registerBookCommands } = require('./books-commands.cjs');
const { registerCanvasWrite } = require('../canvas/editing/canvas-write.cjs');

function setup() {
  // The window's last report of its pages: the block each begins with (none: one page).
  const window = { pages: null };
  const geometry = () => window.pages && { pages: window.pages };
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Book 1' });
  const cmds = new Commands();
  const add = cmds.add.bind(cmds);
  const changes = [];
  canvas.onChange = (revision, why) => changes.push({ revision, why });
  // The app's side of the book tools: it answers at once and never switches.
  const asked = [];
  const books = { agentCall: (name, args) => { asked.push({ name, args }); return { name, ...args }; } };
  const stopped = [];
  const { deleteChapter } = registerBookCommands({ add, canvas, books, endProcesses: async (panels, reason) => { stopped.push({ panels: panels.map((panel) => panel.id), reason }); return panels.map((panel) => panel.id); }, geometry });
  registerCanvasWrite({ add, canvas, save: (args) => canvas.save(args), geometry });
  const principal = { id: 'test', grants: new Set(cmds.handlers.keys()) };
  return { canvas, changes, asked, cmds, stopped, deleteChapter, window, call: (name, args = {}) => cmds.call(name, args, principal) };
}

test('chapter tools list, create, rename and open chapters; page tools work in the chapter showing', async () => {
  const { canvas, changes, call } = setup();
  await call('canvas.write', { markdown: '# Opening\n\nThe first chapter.' });
  const created = await call('chapter.create', { title: 'Methods' });
  assert.equal(created.number, 2);
  assert.equal(changes.at(-1).why, 'chapter.create', 'a chapter change is announced like a save');
  assert.equal((await call('page.list')).length, 1, 'page numbers count within the chapter showing');
  await call('canvas.write', { markdown: 'We measured the flux $\\Phi$ twice.' });
  const fresh = await call('page.new');
  assert.equal(fresh.number, 2, 'a new canvas: a page of its own after the last');
  assert.equal((await call('page.list')).length, 2);
  assert.equal(canvas.read().blocks.at(-1).canvas, fresh.canvas, 'it holds one empty line, in the new canvas');
  const list = await call('chapter.list');
  assert.deepEqual(list.chapters.map((chapter) => [chapter.number, chapter.title, chapter.blocks, chapter.current]), [[1, 'Chapter 1', 3, false], [2, 'Methods', 3, true]],
    'blocks counted: a heading, a paragraph and the empty line kept at the end; a new canvas has an empty line');
  assert.ok(list.chapters.every((chapter) => !('pages' in chapter)));
  await call('chapter.rename', { number: 1, title: 'Introduction' });
  await call('chapter.open', { number: 1 });
  assert.equal(canvas.read().chapters[0].title, 'Introduction');
  assert.equal((await call('page.read')).blocks[0].text, 'Opening');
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
  assert.equal(found.results[0].page, undefined, 'a page number is only for the chapter showing');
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
  assert.equal(here.results[0].page, 1, 'in the chapter showing, the page it is on');
});

test('a page moves to another chapter by number; the only book tools are list and rename of this book', async () => {
  const { asked, cmds, call, canvas, window } = setup();
  await call('canvas.write', { markdown: 'page one' });
  await call('page.new');
  const two = await call('canvas.write', { markdown: 'page two' });
  assert.equal(canvas.read().blank, undefined, 'writing on the new page ends it');
  await call('chapter.create', { title: 'Later', open: false });
  // The window shows the chapter as two pages, the second beginning with "page two".
  window.pages = [{ first: canvas.read().blocks[0].id }, { first: two.blockIds[0] }];
  assert.deepEqual((await call('page.list')).map((page) => page.title), ['page one', 'page two']);
  await assert.rejects(call('page.move', { page: 3, chapter: 2 }), /Unknown page 3/);
  const moved = await call('page.move', { page: 2, chapter: 2 });
  assert.equal(moved.chapter, 2);
  assert.deepEqual(moved.blockIds.slice(0, 1), two.blockIds, 'every block the page shows: the text and the empty line that ends it');
  assert.equal(moved.blockIds.length, 2);
  assert.equal((await call('page.list')).length, 1);
  assert.ok(!canvas.read().blocks.some((block) => block.id === two.blockIds[0]));
  await assert.rejects(call('page.move', { page: 1 }), /give the destination/);
  window.pages = null;
  await call('chapter.open', { number: 2 });
  assert.deepEqual(canvas.read().blocks.map((block) => block.runs.map((run) => run.text).join('')), ['', 'page two', ''], 'at the end of that chapter');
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

test('text is reordered within a chapter by canvas.move, not page.move, and the order survives a reload', async () => {
  const { canvas, call, window } = setup();
  const ids = [];
  for (const text of ['first', 'second', 'third']) {
    if (text !== 'first') await call('page.new');
    ids.push((await call('canvas.write', { markdown: text })).blockIds[0]);
  }
  const order = () => canvas.read().blocks.map((block) => block.runs.map((run) => run.text).join('')).filter(Boolean);
  assert.deepEqual(order(), ['first', 'second', 'third']);
  window.pages = ids.map((first) => ({ first }));
  assert.equal((await call('page.list')).length, 3);
  await assert.rejects(call('page.move', { page: 3, position: 1 }), /Unknown argument position|give the destination/);
  await assert.rejects(call('page.move', { page: 3 }), /canvas.move moves text/);
  const moved = await call('canvas.move', { blockIds: [ids[2]], before: ids[0] });
  assert.deepEqual([moved.moved, moved.page], [[ids[2]], 1]);
  assert.deepEqual(order(), ['third', 'first', 'second']);
  // page.move with a stale view is refused, whatever the destination.
  await call('chapter.create', { title: 'Two', open: false });
  const stale = canvas.read().revision - 1;
  await assert.rejects(call('page.move', { page: 1, chapter: 2, baseRevision: stale }), /Revision conflict/);
  await call('canvas.move', { blockIds: [ids[2]], toPage: 3 });
  assert.deepEqual(order(), ['first', 'second', 'third']);
  // A fresh canvas on the same rows reads the same order.
  assert.deepEqual(new Canvas(canvas.db).read().blocks.map((block) => block.id).filter((id) => ids.includes(id)), ids);
});

test('deleting a chapter takes its pages and widgets with it and ends their processes; the last chapter stays', async () => {
  const { canvas, call, stopped, deleteChapter, cmds } = setup();
  assert.equal(cmds.handlers.has('chapter.delete'), false, 'not a command: no grant reaches it');
  await assert.rejects(deleteChapter({ number: 1 }), /only this chapter/);
  const created = await call('chapter.create', { title: 'Doomed' });
  const written = await call('canvas.write', { markdown: 'in the doomed chapter' });
  // A terminal and a shell widget on its text, and one pinned to the workspace.
  const doc = canvas.read();
  doc.panels.push({ id: 'panel.terminal.t1', kind: 'terminal', config: { sessionId: 't1', interactive: true }, placement: { kind: 'page', blockId: written.blockIds[0], column: 1, top: 0 } },
    { id: 'panel.shell.p1', kind: 'shell', config: { processId: 'p1' }, placement: { kind: 'page', column: 2, top: 0 } },
    { id: 'panel.pinned', kind: 'terminal', config: { sessionId: 't2' }, placement: { kind: 'workspace', column: 1, top: 0 } });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  await assert.rejects(deleteChapter({}), /give the chapterId or the number/);
  await assert.rejects(deleteChapter({ chapterId: created.chapterId, baseRevision: 0 }), /Revision conflict/);
  const result = await deleteChapter({ chapterId: created.chapterId, baseRevision: canvas.read().revision });
  assert.deepEqual([result.title, result.blocks], ['Doomed', 2]);
  assert.ok(!('pages' in result));
  assert.deepEqual(result.widgets.sort(), ['panel.shell.p1', 'panel.terminal.t1']);
  assert.equal(stopped.length, 1);
  assert.deepEqual([stopped[0].panels.sort(), stopped[0].reason], [['panel.shell.p1', 'panel.terminal.t1'], 'Its chapter "Doomed" was deleted.']);
  const after = canvas.read();
  assert.deepEqual(after.chapters.map((chapter) => [chapter.title, chapter.current]), [['Chapter 1', true]], 'the chapter before it shows');
  assert.deepEqual(canvas.panels().map((panel) => panel.id), ['panel.pinned'], 'only the pinned panel is left');
  assert.equal((await call('canvas.search', { text: 'doomed' })).matches, 0);
  assert.deepEqual(canvas.db.prepare('SELECT DISTINCT chapter_id FROM block').all().map((row) => row.chapter_id), [after.chapterId], 'no rows of its text are left');
  assert.equal(canvas.locate(written.blockIds[0]), null);
});
