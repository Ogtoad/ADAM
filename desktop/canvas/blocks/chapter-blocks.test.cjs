const test = require('node:test');
const bare = (blocks) => blocks.map(({ node: _node, ...block }) => block);
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { BookStore } = require('../../books/book-store.cjs');
const flow = require('./chapter-blocks.cjs');

const block = (id,text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: ['bold'] }] });
const noPages = (db) => {
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('page','content_alias','block_anchor')").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('block') WHERE name='anchor'").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('widget') WHERE name IN ('page_id','anchor_chapter','anchor_block','anchor_offset')").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM pragma_table_info('chapter') WHERE name IN ('page_id','reading_block','reading_offset')").get().n,0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM block WHERE body IS NULL OR kind='panelRef'").get().n,0);
  for (const row of db.prepare('SELECT placement FROM widget').all()) {
    const placement = JSON.parse(row.placement);
    for (const key of ['pageId','originPageId','passage']) assert.ok(!(key in placement), key+' left in '+row.placement);
  }
};

test('v1 overflow migrates to one chapter of blocks, keeping the reader and the widget at the block', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(BookStore.legacySchema());
  db.exec("INSERT INTO book VALUES('book','Book',7,'ch','',''); INSERT INTO chapter VALUES('ch',0,'Notes','p2')");
  const insert = db.prepare('INSERT INTO page VALUES(?,?,?,?)');
  insert.run('p1','ch',0,JSON.stringify([{...block('root','Before. '), logicalId:'root'}]));
  insert.run('p2','ch',1,JSON.stringify([{...block('tail','After.'),logicalId:'root'}]));
  db.prepare('INSERT INTO widget VALUES(?,?,?,?,?,?,?,?,?)').run('panel','widget','p2',0,JSON.stringify({kind:'page',pageId:'p2'}),null,'{}','{"value":7}',null);
  // Format 4: the pages become ordered rows, the split paragraph one block, with a mark per page.
  flow.migrate(db);
  assert.equal(db.prepare("SELECT count(*) AS n FROM main.sqlite_master WHERE name='page'").get().n,0);
  const rows = db.prepare('SELECT * FROM block ORDER BY position').all();
  assert.equal(rows.length,2);
  assert.deepEqual(JSON.parse(rows[0].body), block('root','Before. After.'));
  assert.equal(JSON.parse(rows[1].body).widgetId,'panel');
  // Format 9 (run by the store on a database in an older shape): the marks go, a page of blocks
  // is made, and the widget is a block of it.
  const store = new BookStore(db);
  noPages(db);
  const {blocks, chapter, panels, nodes} = store.view();
  assert.deepEqual(bare(blocks), [block('root','Before. After.')]);
  assert.equal(chapter.pageId, nodes.find((node) => node.id === blocks[0].node).page, 'the reader is at the page of the block they were at');
  assert.equal(chapter.pages,1);
  assert.deepEqual(panels.map((panel) => [panel.id, panel.placement]), [['panel',{kind:'page'}]]);
  assert.equal(nodes.find((node) => node.id === 'panel').type, 'widget');
  assert.equal(db.prepare("SELECT chapter_id FROM widget WHERE id='panel'").get().chapter_id,'ch');
  assert.deepEqual(store.locate('root'),{chapterId:'ch'});
  assert.deepEqual(store.locate('panel'),{chapterId:'ch'});
  assert.equal(store.locate('tail'),null,'the fragment id is gone with the pages');
  assert.deepEqual(store.states().get('panel'),{value:7});
  store.transaction(() => store.writeChapter('ch', { pages: store.pages('ch'), nodes: nodes.filter((node) => node.id !== 'panel'), blocks, viewPage: null, panels: [{...panels[0],placement:{kind:'workspace'}}] }));
  assert.equal(store.view().chapter.pageId,null);
  assert.equal(db.prepare("SELECT chapter_id FROM widget WHERE id='panel'").get().chapter_id,null,'pinned: in no chapter');
  assert.deepEqual(store.states().get('panel'),{value:7});
  db.close();
});

test('format 4 to 6: each widget is anchored to a block of its own chapter; empty pages, aliases and marks go', () => {
  const db = new DatabaseSync(':memory:');
  // Format 4 as it was written: ordered rows with page marks (a row with no body for an empty
  // page), content_alias, the reader's page and block, widgets by page with their anchors.
  db.exec(`CREATE TABLE book (id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL, chapter_id TEXT NOT NULL, created TEXT NOT NULL, modified TEXT NOT NULL);
    CREATE TABLE chapter (id TEXT PRIMARY KEY, position INTEGER NOT NULL, title TEXT NOT NULL, page_id TEXT NOT NULL,
      reading_block TEXT, reading_offset INTEGER NOT NULL DEFAULT 0, block_id TEXT);
    CREATE TABLE widget (id TEXT PRIMARY KEY, kind TEXT NOT NULL, page_id TEXT, position INTEGER NOT NULL, placement TEXT NOT NULL,
      definition TEXT, settings TEXT NOT NULL, state TEXT, extra TEXT,
      anchor_chapter TEXT, anchor_block TEXT, anchor_offset INTEGER NOT NULL DEFAULT 0);
    ${flow.legacySchema}
    INSERT INTO book VALUES ('b','Book',3,'c1','','');
    INSERT INTO chapter VALUES ('c1',0,'One','p2','b',0,'b'), ('c2',1,'Two','q1','a',0,'a'), ('c3',2,'Three','r1',NULL,0,NULL);
    INSERT INTO content_alias VALUES ('flow:b:4','c1','b',4);`);
  const row = db.prepare('INSERT INTO block(chapter_id,position,id,anchor,body) VALUES (?,?,?,?,?)');
  const rows = { c1: [['a','p1',block('a','first')], ['b',null,block('b','second')], ['pe','pe',null], ['p2b','p2',null],
    ['c','p3',block('c','third')], ['ref',null,{kind:'panelRef',widgetId:'w1',anchorBlock:'c'}], ['pz','pz',null]],
    c2: [['d','q1',block('d','other chapter')]], c3: [['r1','r1',null]] };
  for (const [chapter, list] of Object.entries(rows))
    list.forEach(([id, anchor, body], position) => row.run(chapter, position, id, anchor, body && JSON.stringify(body)));
  const widget = db.prepare('INSERT INTO widget(id,kind,page_id,position,placement,settings,anchor_chapter,anchor_block) VALUES (?,?,?,?,?,?,?,?)');
  // On a page that began with a block: anchored to it.
  widget.run('w1','browser','p3',0,JSON.stringify({kind:'page',pageId:'p3',column:1,top:0.5}),'{}','c1','c');
  // On an empty page: the first block of text after it.
  widget.run('w2','browser','pe',1,JSON.stringify({kind:'page',pageId:'pe',column:2}),'{}',null,null);
  // Its own block kept, though it was on another page; its passage goes.
  widget.run('w3','browser','p1',2,JSON.stringify({kind:'page',pageId:'p1',blockId:'b',passage:{id:'b',offset:3},column:1}),'{}','c1','b');
  // A block id of another chapter is not taken: the first block of its page is.
  widget.run('w4','browser','q1',3,JSON.stringify({kind:'page',pageId:'q1',blockId:'a',column:1}),'{}','c2','a');
  // Known only by an old address of its text.
  widget.run('w5','browser','flow:b:4',4,JSON.stringify({kind:'page',pageId:'flow:b:4',column:1}),'{}',null,null);
  // In a chapter with no text: in that chapter, at its start.
  widget.run('w6','browser','r1',5,JSON.stringify({kind:'page',pageId:'r1',column:1}),'{}',null,null);
  // On the empty last page (New page): at the last block of text before it.
  widget.run('w7','browser','pz',7,JSON.stringify({kind:'page',pageId:'pz',column:1}),'{}',null,null);
  // Its page is unknown, its block named by an old address: that block, in its chapter.
  widget.run('w8','browser','gone',8,JSON.stringify({kind:'page',pageId:'gone',blockId:'flow:b:4',column:1}),'{}',null,null);
  widget.run('pin','voice',null,6,JSON.stringify({kind:'workspace',column:3}),'{}',null,null);
  const store = new BookStore(db);
  noPages(db);
  assert.deepEqual(bare(store.blocks('c1')), [block('a','first'), block('b','second'), block('c','third')], 'the same text, in order');
  assert.deepEqual(bare(store.blocks('c2')), [block('d','other chapter')]);
  assert.deepEqual(store.blocks('c3').map((item) => item.runs.map((run) => run.text).join('')), [''], 'a chapter with a widget and no text keeps its empty line, on the widget\'s page');
  const pageOf = (chapterId, blockId) => store.nodes(chapterId).find((node) => node.id === store.blocks(chapterId).find((item) => item.id === blockId).node).page;
  assert.deepEqual(store.chapters().map((chapter) => [chapter.id, chapter.pageId, chapter.pages]),
    [['c1',pageOf('c1','b'),2], ['c2',pageOf('c2','d'),1], ['c3',store.pages('c3')[0].id,1]], 'the reader at the page of their block, or the first; widgets with no room go on to a page after');
  const placed = Object.fromEntries(db.prepare('SELECT id, chapter_id, placement FROM widget').all().map((item) => [item.id, [item.chapter_id, JSON.parse(item.placement)]]));
  assert.deepEqual(placed, { w1: ['c1', {kind:'page'}], w2: ['c1', {kind:'page'}], w3: ['c1', {kind:'page'}], w4: ['c2', {kind:'page'}], w5: ['c1', {kind:'page'}],
    w6: ['c3', {kind:'page'}], w7: ['c1', {kind:'page'}], w8: ['c1', {kind:'page'}], pin: [null, {kind:'workspace'}] });
  for (const [id, [chapterId]] of Object.entries(placed)) if (chapterId) assert.equal(store.nodes(chapterId).find((node) => node.id === id)?.type, 'widget', id + ' is a block of a page of its chapter');
  assert.deepEqual(store.view().panels.map((panel) => panel.id).sort(), ['pin','w1','w2','w3','w5','w7','w8']);
  assert.deepEqual(store.panels('c2').map((panel) => panel.id).sort(), ['pin','w4']);
  // Writing again changes nothing of the shape.
  const contents = store.contents('c1');
  store.transaction(() => store.writeChapter('c1', { ...contents, viewPage: contents.pages[0].id, panels: store.view().panels }));
  assert.equal(store.chapters()[0].pageId, contents.pages[0].id);
  noPages(db);
  db.close();
});

test('a block keeps when it was made and when its content last changed; moving it changes neither, and an older book gains the columns', () => {
  const db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE chapter (id TEXT PRIMARY KEY); INSERT INTO chapter VALUES ('c'); CREATE TABLE block (chapter_id TEXT NOT NULL, position INTEGER NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(chapter_id, id), UNIQUE(chapter_id, position));");
  db.prepare('INSERT INTO block VALUES (?,?,?,?)').run('c', 0, 'old', JSON.stringify(block('old', 'Before')));
  flow.withTimes(db);
  flow.withTimes(db);
  assert.deepEqual(flow.blockTimes(db, 'c'), {});
  flow.writeBlocks(db, 'c', [block('old', 'Before'), block('a', 'One')], 1000);
  assert.deepEqual(flow.blockTimes(db, 'c'), { a: { createdAt: '1970-01-01T00:00:01.000Z', lastEditedAt: '1970-01-01T00:00:01.000Z' } });
  // Moved, not edited.
  flow.writeBlocks(db, 'c', [block('a', 'One'), block('old', 'Before')], 2000);
  assert.deepEqual(flow.blockTimes(db, 'c'), { a: { createdAt: '1970-01-01T00:00:01.000Z', lastEditedAt: '1970-01-01T00:00:01.000Z' } });
  flow.writeBlocks(db, 'c', [block('a', 'One more'), block('old', 'After')], 3000);
  assert.deepEqual(flow.blockTimes(db, 'c'), { a: { createdAt: '1970-01-01T00:00:01.000Z', lastEditedAt: '1970-01-01T00:00:03.000Z' }, old: { lastEditedAt: '1970-01-01T00:00:03.000Z' } });
  assert.deepEqual(flow.readBlocks(db, 'c').map((one) => Object.keys(one).sort().join()), ['align,id,kind,runs', 'align,id,kind,runs']);
});
