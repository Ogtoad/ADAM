const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Canvas } = require('./canvas.cjs');
const bookFile = require('../../books/librorum-file.cjs');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-canvas-'));
const block = (id, text, kind = 'paragraph') => ({ id, kind, align: 'left', runs: [{ text, marks: [] }] });

const N = require('./nodes.mjs');
// A text block of the page holding blocks, on a page: [node, ...blocks].
const text = (doc, pageId, id, texts, at = { x: -0.488, y: -0.488 }) => {
  if (!doc.pages.some((page) => page.id === pageId)) doc.pages.push({ id: pageId });
  doc.nodes.push({ id, type: 'text', page: pageId, ...at, width: 0.482, height: 0.05 * texts.length });
  doc.blocks.push(...texts.map((words, index) => ({ ...block(id + '-' + index, words), node: id })));
  doc.pageId ??= pageId;
  return doc;
};

test('a fresh book starts with one chapter and no page yet', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Notes' });
  const doc = canvas.read();
  assert.deepEqual([doc.pages, doc.nodes, doc.blocks, doc.pageId], [[], [], [], null]);
  assert.deepEqual(doc.chapters.map((chapter) => [chapter.number, chapter.pages, chapter.current]), [[1, 0, true]]);
  assert.equal(doc.revision, 0);
  assert.equal(doc.book.title, 'Notes');
  assert.ok(!('blockId' in doc) && !('blank' in doc), 'the reader is at a page, not a block');
});

test('the library describes the book: its id and title are the library\'s, its rows keep the document', () => {
  let entry = { id: 'lib-id', title: 'From the library', protected: true };
  const canvas = new Canvas(new DatabaseSync(':memory:'), { describe: () => entry });
  assert.deepEqual(canvas.read().book, { id: 'lib-id', title: 'From the library', protected: true });
  assert.equal(canvas.read().bookId, 'lib-id');
  entry = { ...entry, title: 'Renamed' };
  const before = canvas.read().revision;
  canvas.retitle('Renamed');
  assert.ok(canvas.read().revision > before, 'a rename is announced like a change');
  assert.equal(canvas.store.book().title, 'Renamed');
  // A document read for another book is stale.
  const doc = canvas.read();
  assert.throws(() => canvas.save({ baseRevision: doc.revision, canvas: { ...doc, bookId: 'other' } }), /Revision conflict/);
});

test('saves keep the optimistic revision check across chapters; a page with nothing on it is not kept', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const a = text(canvas.read(), 'p1', 'n1', ['first writer']);
  const b = text(canvas.read(), 'p1', 'n1', ['second writer']);
  const saved = canvas.save({ baseRevision: a.revision, canvas: a });
  assert.equal(saved.revision, a.revision + 1);
  assert.throws(() => canvas.save({ baseRevision: b.revision, canvas: b }), /Revision conflict/);
  assert.equal(canvas.read().blocks[0].runs[0].text, 'first writer');
  const empty = canvas.read();
  empty.pages.push({ id: 'p-empty' });
  canvas.save({ baseRevision: empty.revision, canvas: empty });
  assert.deepEqual(canvas.read().pages.map((page) => page.id), ['p1'], 'an empty page is not kept');
  // Opening another chapter changes the view, so a document of the old chapter is stale.
  const before = canvas.read();
  const created = canvas.createChapter({ title: 'Second' });
  assert.throws(() => canvas.save({ baseRevision: created.revision, canvas: before }), /Revision conflict/, 'a document of another chapter is refused even with the current number');
  const view = canvas.read();
  assert.equal(view.chapterId, created.chapterId);
  // A block of another chapter cannot be written into this one.
  assert.throws(() => canvas.save({ baseRevision: view.revision, canvas: text(view, 'p2', 'n1', ['taken']) }), /another chapter/);
});

test('a save inside the live store\'s transaction is part of it, and undone with it', () => {
  const db = new DatabaseSync(':memory:');
  const canvas = new Canvas(db);
  const doc = text(canvas.read(), 'p1', 'n1', ['rolled back']);
  db.exec('BEGIN IMMEDIATE');
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  db.exec('ROLLBACK');
  assert.deepEqual(canvas.read().blocks, []);
});

test('the document refuses what the model no longer has, and a widget on a page is a block of it', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const base = () => text(canvas.read(), 'p1', 'n1', ['words']);
  const refused = (change, message) => { const doc = base(); change(doc); assert.throws(() => canvas.save({ baseRevision: doc.revision, canvas: doc }), message); };
  refused((doc) => { doc.blocks[0].columns = 2; }, /columns is not kept/);
  refused((doc) => { doc.blocks[0].node = 'nowhere'; }, /in no block of the page/);
  refused((doc) => { doc.nodes.push({ id: 'n2', type: 'text', page: 'p1', x: -0.45, y: -0.45, width: 0.3, height: 0.1 }); doc.blocks.push({ ...block('b2', 'x'), node: 'n2' }); }, /lie over each other/);
  refused((doc) => { doc.panels.push({ id: 'w', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page' } }); }, /a panel on a page is a block of type widget/);
  refused((doc) => { doc.nodes.push({ id: 'w', type: 'widget', page: 'p1', x: 0, y: 0, width: 0.3, height: 0.25 }); }, /widget with no panel/);
  const doc = base();
  doc.panels.push({ id: 'w', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page' } });
  doc.nodes.push({ id: 'w', type: 'widget', page: 'p1', x: 0, y: 0, width: 0.3, height: 0.25 });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  assert.deepEqual(canvas.read().nodes.map((node) => node.id), ['n1', 'w']);
});

test('blocks of the page move to another chapter with their widgets, each where there is room; pages move whole', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  let doc = text(text(canvas.read(), 'p1', 'n1', ['First part']), 'p2', 's', ['Second part', 'Its end']);
  doc.panels.push({ id: 'panel.pinned', kind: 'voice', config: {}, placement: { kind: 'workspace' } },
    { id: 'panel.on-second', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page' } });
  doc.nodes.push({ id: 'panel.on-second', type: 'widget', page: 'p2', x: 0, y: 0, width: 0.3, height: 0.25 });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  const one = canvas.read().chapterId;
  const two = canvas.createChapter({ title: 'Two', open: false });
  assert.equal(canvas.read().chapterId, one, 'open: false keeps the chapter showing');
  const moved = canvas.moveNodes({ nodeIds: ['s', 'panel.on-second'], chapterId: two.chapterId });
  assert.deepEqual([moved.chapter, moved.nodeIds], [2, ['s', 'panel.on-second']]);
  doc = canvas.read();
  assert.deepEqual([doc.nodes.map((node) => node.id), doc.panels.map((panel) => panel.id)], [['n1'], ['panel.pinned']]);
  canvas.openChapter({ chapterId: two.chapterId });
  doc = canvas.read();
  assert.deepEqual(doc.nodes.map((node) => node.id).sort(), ['panel.on-second', 's']);
  assert.equal(doc.pages.length, 1, 'onto a new page at its end');
  assert.equal(N.pageRefusal(doc.nodes), '', 'each where there is room');
  assert.deepEqual(doc.panels.map((panel) => panel.id).sort(), ['panel.on-second', 'panel.pinned']);
  // A whole page, to the front of the first chapter, shown.
  const page = doc.pages[0].id;
  const went = canvas.movePage({ pageId: page, chapterId: one, position: 1, show: true });
  assert.deepEqual([went.chapter, went.number], [1, 1]);
  doc = canvas.read();
  assert.deepEqual([doc.chapterId, doc.pageId, doc.pages.map((item) => item.id)], [one, page, [page, 'p1']]);
  assert.equal(canvas.chapters()[1].pages, 0);
  assert.throws(() => canvas.moveNodes({ nodeIds: ['nowhere'], chapterId: one }), /Unknown block nowhere/);
  // A pinned widget the window has not measured yet is an obstacle too, N.PINNED_HEIGHT tall.
  doc.panels.push({ id: 'panel.pin', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'workspace', x: -0.5, y: -0.5, width: 1 } });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.moveNodes({ nodeIds: ['n1'], chapterId: two.chapterId });
  canvas.openChapter({ chapterId: two.chapterId });
  assert.ok(canvas.read().nodes.find((node) => node.id === 'n1').y >= -0.5 + N.PINNED_HEIGHT, 'the block went under it');
  assert.throws(() => canvas.openChapter({ number: 5 }), /Unknown chapter 5/);
  assert.deepEqual(canvas.locate('s-0'), { chapterId: one });
  assert.deepEqual(canvas.locate('s'), { chapterId: one });
  assert.deepEqual(canvas.locate(page), { chapterId: one });
  assert.deepEqual(canvas.locate('panel.on-second'), { chapterId: one });
  assert.equal(canvas.locate('nowhere'), null);
  assert.equal(canvas.whole().chapters.length, 2);
});

test('a new page is shown before it is kept; the reader\'s page is kept with the chapter', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const doc = text(canvas.read(), 'p1', 'n1', ['one']);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.showPage({ pageId: 'p-new' });
  assert.deepEqual([canvas.read().pageId, canvas.read().pages.length], ['p-new', 1]);
  canvas.showPage({ pageId: 'p1' });
  assert.equal(canvas.read().pageId, 'p1');
  assert.equal(canvas.store.chapters()[0].pageId, 'p1');
});

test('a save while a new page with nothing on it shows leaves the reader, for the book, at the page they turned from', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const doc = text(text(canvas.read(), 'p1', 'n1', ['one']), 'p2', 'n2', ['two']);
  doc.pageId = 'p2';
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.showPage({ pageId: 'p-new' });
  const shown = canvas.read();
  canvas.save({ baseRevision: shown.revision, canvas: shown });
  assert.equal(canvas.read().pageId, 'p-new', 'the window still shows the new page');
  assert.equal(canvas.store.chapters()[0].pageId, 'p2', 'the book keeps the page turned from');
});

test('a page of another chapter is not shown in this one, by a turn or by a save', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const doc = text(canvas.read(), 'p1', 'n1', ['one']);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.createChapter({ title: 'Second' });
  const second = text(canvas.read(), 'p2', 'n2', ['two']);
  canvas.save({ baseRevision: second.revision, canvas: second });
  assert.throws(() => canvas.showPage({ pageId: 'p1' }), /another chapter/);
  const stale = { ...canvas.read(), pageId: 'p1' };
  canvas.save({ baseRevision: stale.revision, canvas: stale });
  assert.equal(canvas.read().pageId, 'p2', 'the page showing stays');
});

test('the document is rows of the book file and reopens as it was', () => {
  const file = path.join(temp(), 'notes.librorum');
  let db = bookFile.openBook(file, { create: true, title: 'Notes' });
  let canvas = new Canvas(db);
  const doc = text(canvas.read(), 'p1', 'n1', ['In the notes book']);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.createChapter({ title: 'Later' });
  canvas.close();
  bookFile.closeBook(db);
  db = bookFile.openBook(file);
  canvas = new Canvas(db);
  assert.equal(canvas.read().chapters.find((chapter) => chapter.current).title, 'Later');
  canvas.openChapter({ number: 1 });
  const back = canvas.read();
  assert.deepEqual([back.pages.map((page) => page.id), back.nodes.map((node) => node.id), back.blocks[0].runs[0].text], [['p1'], ['n1'], 'In the notes book']);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
  canvas.close();
  bookFile.closeBook(db);
});

test('a panel id another chapter holds is not taken over by a save in this chapter', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const first = text(canvas.read(), 'p1', 'n1', ['one']);
  const panel = { id: 'panel.widget.status', kind: 'widget', config: { title: 'Status', spec: { elements: [{ kind: 'text', text: 'one' }] } }, placement: { kind: 'page' } };
  first.panels.push(panel);
  first.nodes.push({ id: panel.id, type: 'widget', page: 'p1', x: 0, y: 0, width: 0.3, height: 0.25 });
  canvas.save({ baseRevision: first.revision, canvas: first });
  canvas.createChapter({ title: 'Second' });
  const second = canvas.read();
  assert.ok(!second.panels.some((item) => item.id === panel.id), 'the other chapter\'s panel is not shown here');
  second.panels.push({ ...panel, config: { ...panel.config, title: 'Another' } });
  second.pages.push({ id: 'p2' });
  second.nodes.push({ id: panel.id, type: 'widget', page: 'p2', x: 0, y: 0, width: 0.3, height: 0.25 });
  assert.throws(() => canvas.save({ baseRevision: second.revision, canvas: second }), /PANEL_ID_TAKEN|another chapter/);
  assert.equal(canvas.panels().find((item) => item.id === panel.id).config.title, 'Status', 'the first chapter\'s panel is as it was');
});
