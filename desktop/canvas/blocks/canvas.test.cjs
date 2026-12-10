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

test('a fresh book starts with one chapter and one empty line', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'Notes' });
  const doc = canvas.read();
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0].runs[0].text, '');
  assert.equal(doc.blockId, null);
  assert.ok(!('pages' in doc) && !('pageId' in doc), 'no stored pages');
  assert.equal(doc.chapters[0].blocks, 1);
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
  a.blocks[0].runs = [{ text: 'first writer', marks: [] }];
  const saved = canvas.save({ baseRevision: a.revision, canvas: a });
  assert.equal(saved.revision, a.revision + 1);
  b.blocks[0].runs = [{ text: 'second writer', marks: [] }];
  assert.throws(() => canvas.save({ baseRevision: b.revision, canvas: b }), /Revision conflict/);
  assert.equal(canvas.read().blocks[0].runs[0].text, 'first writer');
  // Opening another chapter changes the view, so a document of the old chapter is stale.
  const before = canvas.read();
  const created = canvas.createChapter({ title: 'Second' });
  assert.ok(created.revision > before.revision);
  assert.throws(() => canvas.save({ baseRevision: created.revision, canvas: before }), /Revision conflict/, 'a document of another chapter is refused even with the current number');
  const view = canvas.read();
  assert.equal(view.chapterId, created.chapterId);
  assert.equal(view.blocks.length, 1);
  // A block of another chapter cannot be written into this one.
  assert.throws(() => canvas.save({ baseRevision: view.revision, canvas: { ...view, blocks: [...view.blocks, before.blocks[0]] } }), /another chapter/);
});

test('a save inside the live store\'s transaction is part of it, and undone with it', () => {
  const db = new DatabaseSync(':memory:');
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.blocks[0].runs = [{ text: 'rolled back', marks: [] }];
  db.exec('BEGIN IMMEDIATE');
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  db.exec('ROLLBACK');
  assert.equal(canvas.read().blocks[0].runs[0].text, '');
});

test('chapters group blocks; blocks move with their panels; panels pinned to the workspace stay in view', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  let doc = canvas.read();
  const first = doc.blocks[0].id;
  doc.blocks.push(block('s1', 'Second part'), block('s2', 'Its end'));
  doc.panels.push({ id: 'panel.pinned', kind: 'voice', config: {}, placement: { kind: 'workspace', column: 2 } },
    { id: 'panel.on-second', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page', blockId: 's1', column: 1 } });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  const one = canvas.read().chapterId;
  const two = canvas.createChapter({ title: 'Two', open: false });
  assert.equal(canvas.read().chapterId, one, 'open: false keeps the chapter showing');
  const moved = canvas.moveBlocks({ blockIds: ['s1', 's2'], chapterId: two.chapterId });
  assert.equal(moved.chapter, 2);
  assert.equal(moved.chapterId, two.chapterId);
  assert.deepEqual(moved.blockIds, ['s1', 's2']);
  doc = canvas.read();
  assert.deepEqual(doc.blocks.map((item) => item.id), [first]);
  assert.deepEqual(doc.panels.map((panel) => panel.id), ['panel.pinned']);
  canvas.openChapter({ chapterId: two.chapterId });
  doc = canvas.read();
  assert.equal(doc.blocks.length, 3, 'the new chapter\'s empty line, then the blocks moved in at its end');
  assert.deepEqual(doc.blocks.slice(1).map((item) => item.id), ['s1', 's2']);
  assert.deepEqual(doc.panels.map((panel) => panel.id).sort(), ['panel.on-second', 'panel.pinned']);
  assert.equal(doc.panels.find((panel) => panel.id === 'panel.on-second').placement.blockId, 's1');
  doc.blocks[0].runs = [{ text: 'Chapter two', marks: [] }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.openChapter({ number: 1 });
  assert.deepEqual(canvas.read().blocks.map((item) => item.id), [first]);
  // The last block leaving a chapter leaves an empty line behind; show turns the book to them.
  canvas.moveBlocks({ blockIds: [first], chapterId: two.chapterId, before: 's1', show: true });
  doc = canvas.read();
  assert.equal(doc.chapterId, two.chapterId);
  assert.equal(doc.blockId, first);
  assert.deepEqual(doc.blocks.map((item) => item.id).slice(1), [first, 's1', 's2']);
  assert.equal(canvas.chapters()[0].blocks, 1);
  assert.notEqual(canvas.store.blocks(one)[0].id, first);
  assert.throws(() => canvas.moveBlocks({ blockIds: ['nowhere'], chapterId: one }), /Unknown block nowhere/);
  assert.throws(() => canvas.openChapter({ number: 5 }), /Unknown chapter 5/);
  assert.throws(() => canvas.renameChapter({ chapterId: two.chapterId, title: '  ' }), /title/);
  assert.equal(canvas.renameChapter({ chapterId: two.chapterId, title: 'Renamed' }).title, 'Renamed');
  assert.deepEqual(canvas.locate('s1'), { chapterId: two.chapterId });
  assert.deepEqual(canvas.locate('panel.on-second'), { chapterId: two.chapterId });
  assert.equal(canvas.locate('nowhere'), null);
  assert.equal(canvas.whole().chapters.length, 2);
});

test('the document is rows of the book file and reopens as it was', () => {
  const file = path.join(temp(), 'notes.librorum');
  let db = bookFile.openBook(file, { create: true, title: 'Notes' });
  let canvas = new Canvas(db);
  let doc = canvas.read();
  doc.blocks = [block('n1', 'In the notes book')];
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
  assert.equal(canvas.read().blocks[0].runs[0].text, 'In the notes book');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, bookFile.FORMAT);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name IN ('page', 'content_alias')").get(), undefined, 'a chapter is its blocks: there are no page rows');
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('block') WHERE name = 'anchor'").get().n, 0, 'no page marks');
  assert.deepEqual(db.prepare('SELECT id, position FROM block WHERE chapter_id = ?').all(canvas.read().chapterId).map((row) => ({ ...row })), [{ id: 'n1', position: 0 }]);
  canvas.close();
  bookFile.closeBook(db);
});

test('a panel id another chapter holds is not taken over by a save in this chapter', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  const first = canvas.read();
  const panel = { id: 'panel.widget.status', kind: 'widget', config: { title: 'Status', spec: { elements: [{ kind: 'text', text: 'one' }] } },
    placement: { kind: 'page', blockId: first.blocks[0].id, column: 1, top: 0 } };
  canvas.save({ baseRevision: first.revision, canvas: { ...first, panels: [...first.panels, panel] } });
  canvas.createChapter({ title: 'Second' });
  const second = canvas.read();
  assert.ok(!second.panels.some((item) => item.id === panel.id), 'the other chapter\'s panel is not shown here');
  const taken = { ...panel, config: { ...panel.config, title: 'Another' }, placement: { ...panel.placement, blockId: second.blocks[0].id } };
  assert.throws(() => canvas.save({ baseRevision: second.revision, canvas: { ...second, panels: [...second.panels, taken] } }), { code: 'PANEL_ID_TAKEN' });
  assert.equal(canvas.panels().find((item) => item.id === panel.id).config.title, 'Status', 'the first chapter\'s panel is as it was');
});

test('a panel whose block is gone is anchored to the block before it, or to the chapter start; blank is view state only', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'));
  let doc = canvas.read();
  doc.blocks = [block('a', 'one'), block('b', 'two'), block('c', 'three')];
  doc.panels = [
    { id: 'p.on-c', kind: 'browser', config: {}, placement: { kind: 'page', blockId: 'c', flow: 'before' } },
    { id: 'p.on-a', kind: 'browser', config: {}, placement: { kind: 'page', blockId: 'a', column: 2 } },
  ];
  doc.blockId = 'b';
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  doc = canvas.read();
  assert.equal(doc.blockId, 'b');
  doc.blocks = [block('b', 'two'), block('d', 'new')];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  doc = canvas.read();
  const placements = Object.fromEntries(doc.panels.map((panel) => [panel.id, panel.placement]));
  assert.deepEqual(placements['p.on-c'], { kind: 'page', flow: 'after', blockId: 'b' }, 'the block before the one gone; a box before it now comes after');
  assert.deepEqual(placements['p.on-a'], { kind: 'page', column: 2 }, 'nothing before: the chapter start');
  // The empty page after the last is kept in memory, not in the book.
  canvas.save({ baseRevision: doc.revision, canvas: { ...doc, blank: true } });
  assert.equal(canvas.read().blank, true);
  assert.equal(new Canvas(canvas.db).read().blank, undefined, 'a new view of the same rows is not on it');
  doc = canvas.read();
  canvas.save({ baseRevision: doc.revision, canvas: { ...doc, blank: undefined } });
  assert.equal(canvas.read().blank, undefined);
});

test('a panel whose block was erased stays at the block before it when the window saves again before reading back', () => {
  const canvas = new Canvas(new DatabaseSync(':memory:'), { title: 'T' });
  const doc = canvas.read();
  doc.blocks = [block('a', 'A'), block('b', 'B'), block('c', 'C')];
  doc.panels.push({ id: 'p1', kind: 'browser', config: { url: 'https://example.com/' }, placement: { kind: 'page', blockId: 'c', column: 1, top: 0 } });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  // The window erases c and keeps the panel as it had it; its next save still names c.
  const win = structuredClone(canvas.read());
  win.blocks = win.blocks.filter((item) => item.id !== 'c');
  canvas.save({ baseRevision: win.revision, canvas: structuredClone(win) });
  assert.equal(canvas.read().panels.find((panel) => panel.id === 'p1').placement.blockId, 'b');
  win.revision += 1;
  win.blocks[0].runs[0].text = 'A!';
  canvas.save({ baseRevision: win.revision, canvas: structuredClone(win) });
  assert.equal(canvas.read().panels.find((panel) => panel.id === 'p1').placement.blockId, 'b', 'not moved to the start of the chapter');
});

test('where a block or a box in the text stands is not kept: column, height and start are dropped', () => {
  const db = new DatabaseSync(':memory:');
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.blocks = [{ ...block('a', 'first'), column: 2, top: 0.4 }, { ...block('b', 'second'), span: 2 }];
  doc.panels = [
    { id: 'box', kind: 'browser', placement: { kind: 'page', blockId: 'a', flow: 'after', rank: 0, column: 2, top: 0.3, starts: 2 } },
    { id: 'pin', kind: 'browser', placement: { kind: 'workspace', column: 2, top: 0.3 } },
  ];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  const view = canvas.read();
  assert.deepEqual(view.blocks.map(item => [item.id, item.column, item.top, item.span]), [['a', undefined, undefined, undefined], ['b', undefined, undefined, 2]]);
  assert.ok(!/"column"/.test(db.prepare('SELECT body FROM block WHERE id = ?').get('a').body), 'not written');
  assert.deepEqual(view.panels.find(panel => panel.id === 'box').placement, { kind: 'page', blockId: 'a', flow: 'after', rank: 0 });
  assert.deepEqual(view.panels.find(panel => panel.id === 'pin').placement, { kind: 'workspace', column: 2, top: 0.3 }, 'a pinned panel keeps its place in the view');
});
