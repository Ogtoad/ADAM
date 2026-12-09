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

test('a fresh book starts with one chapter and one empty page', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Notes' });
  const doc = canvas.read();
  assert.equal(doc.pages.length, 1);
  assert.equal(doc.revision, 0);
  assert.equal(doc.chapters.length, 1);
  assert.equal(doc.book.title, 'Notes');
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

test('saves keep the optimistic revision check across chapters', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const a = canvas.read();
  const b = canvas.read();
  a.pages[0].blocks[0].runs = [{ text: 'first writer', marks: [] }];
  const saved = canvas.save({ baseRevision: a.revision, canvas: a });
  assert.equal(saved.revision, a.revision + 1);
  b.pages[0].blocks[0].runs = [{ text: 'second writer', marks: [] }];
  assert.throws(() => canvas.save({ baseRevision: b.revision, canvas: b }), /Revision conflict/);
  assert.equal(canvas.read().pages[0].blocks[0].runs[0].text, 'first writer');
  // Opening another chapter changes the view, so a document of the old chapter is stale.
  const before = canvas.read();
  const created = canvas.createChapter({ title: 'Second' });
  assert.ok(created.revision > before.revision);
  assert.throws(() => canvas.save({ baseRevision: created.revision, canvas: before }), /Revision conflict/, 'a document of another chapter is refused even with the current number');
  const view = canvas.read();
  assert.equal(view.chapterId, created.chapterId);
  assert.equal(view.pages.length, 1);
  // A page of another chapter cannot be written into this one.
  assert.throws(() => canvas.save({ baseRevision: view.revision, canvas: { ...view, pages: [...view.pages, before.pages[0]] } }), /another chapter/);
});

test('a save inside the live store\'s transaction is part of it, and undone with it', () => {
  const db = new DatabaseSync(':memory:');
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.pages[0].blocks[0].runs = [{ text: 'rolled back', marks: [] }];
  db.exec('BEGIN IMMEDIATE');
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  db.exec('ROLLBACK');
  assert.equal(canvas.read().pages[0].blocks[0].runs[0].text, '');
});

test('chapters group pages; a page moves with its panels; panels pinned to the workspace stay in view', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  let doc = canvas.read();
  const first = doc.pages[0].id;
  doc.pages.push({ id: 'second', blocks: [block('s1', 'Second page')] });
  doc.panels.push({ id: 'panel.pinned', kind: 'voice', config: {}, placement: { kind: 'workspace', column: 2 } },
    { id: 'panel.on-second', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page', pageId: 'second', column: 1 } });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  const one = canvas.read().chapterId;
  const two = canvas.createChapter({ title: 'Two', open: false });
  assert.equal(canvas.read().chapterId, one, 'open: false keeps the chapter showing');
  const moved = canvas.movePage({ pageId: 'second', chapterId: two.chapterId });
  assert.equal(moved.chapter, 2);
  assert.equal(moved.number, 2);
  doc = canvas.read();
  assert.deepEqual(doc.pages.map((page) => page.id), [first]);
  assert.deepEqual(doc.panels.map((panel) => panel.id), ['panel.pinned']);
  canvas.openChapter({ chapterId: two.chapterId });
  doc = canvas.read();
  assert.equal(doc.pages.length, 2);
  assert.deepEqual(doc.panels.map((panel) => panel.id).sort(), ['panel.on-second', 'panel.pinned']);
  doc.pages[0].blocks[0].runs = [{ text: 'Chapter two', marks: [] }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.openChapter({ number: 1 });
  assert.deepEqual(canvas.read().pages.map((page) => page.id), [first]);
  // The last page leaving a chapter leaves a blank one behind.
  canvas.movePage({ pageId: first, chapterId: two.chapterId, position: 1, show: true });
  doc = canvas.read();
  assert.equal(doc.chapterId, two.chapterId);
  assert.equal(doc.pageId, first);
  assert.equal(canvas.chapters()[0].pages, 1);
  assert.throws(() => canvas.openChapter({ number: 5 }), /Unknown chapter 5/);
  assert.throws(() => canvas.renameChapter({ chapterId: two.chapterId, title: '  ' }), /title/);
  assert.equal(canvas.renameChapter({ chapterId: two.chapterId, title: 'Renamed' }).title, 'Renamed');
  const where = canvas.locate('s1');
  assert.equal(where.chapterId, two.chapterId);
  assert.equal(where.pageId, 'second');
  assert.equal(canvas.whole().chapters.length, 2);
});

test('the document is rows of the book file and reopens as it was', () => {
  const file = path.join(temp(), 'notes.librorum');
  let db = bookFile.openBook(file, { create: true, title: 'Notes' });
  let canvas = new Canvas(db);
  let doc = canvas.read();
  doc.pages[0].blocks = [block('n1', 'In the notes book')];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.createChapter({ title: 'Later' });
  canvas.close();
  bookFile.closeBook(db);
  db = bookFile.openBook(file);
  canvas = new Canvas(db);
  doc = canvas.read();
  assert.equal(doc.chapters.length, 2);
  assert.equal(doc.chapters.find((chapter) => chapter.current).title, 'Later');
  canvas.openChapter({ number: 1 });
  assert.equal(canvas.read().pages[0].blocks[0].runs[0].text, 'In the notes book');
  assert.equal(canvas.store.pageIds().size, 2);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'page'").get(), undefined, 'a chapter is one text: there are no page rows');
  canvas.close();
  bookFile.closeBook(db);
});

test('a panel id another chapter holds is not taken over by a save in this chapter', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const first = canvas.read();
  const panel = { id: 'panel.widget.status', kind: 'widget', config: { title: 'Status', spec: { elements: [{ kind: 'text', text: 'one' }] } },
    placement: { kind: 'page', pageId: first.pages[0].id, column: 1, top: 0 } };
  canvas.save({ baseRevision: first.revision, canvas: { ...first, panels: [...first.panels, panel] } });
  canvas.createChapter({ title: 'Second' });
  const second = canvas.read();
  assert.ok(!second.panels.some((item) => item.id === panel.id), 'the other chapter\'s panel is not shown here');
  const taken = { ...panel, config: { ...panel.config, title: 'Another' }, placement: { ...panel.placement, pageId: second.pages[0].id } };
  assert.throws(() => canvas.save({ baseRevision: second.revision, canvas: { ...second, panels: [...second.panels, taken] } }), { code: 'PANEL_ID_TAKEN' });
  assert.equal(canvas.panels().find((item) => item.id === panel.id).config.title, 'Status', 'the first chapter\'s panel is as it was');
});

test('a block keeps the column it starts in, and anything but a column number is refused', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Notes' });
  const doc = canvas.read();
  doc.pages[0].blocks.push({ ...block('in-third', 'Written in the third column'), column: 3 });
  const saved = canvas.save({ baseRevision: doc.revision, canvas: doc });
  const after = canvas.read();
  assert.equal(after.pages[0].blocks.at(-1).column, 3);
  for (const column of [0, 9, 1.5, '2']) {
    after.pages[0].blocks.at(-1).column = column;
    assert.throws(() => canvas.save({ baseRevision: (saved.canvas ?? saved).revision, canvas: after }), /Invalid block column/);
  }
});
