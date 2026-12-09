const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { BookStore } = require('../../books/book-store.cjs');
const flow = require('./chapter-blocks.cjs');

const block = (id,text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: ['bold'] }] });
test('v1 overflow migrates to one chapter row and restores the reading and widget anchors', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(BookStore.legacySchema());
  db.exec("INSERT INTO book VALUES('book','Book',7,'ch','',''); INSERT INTO chapter VALUES('ch',0,'Notes','p2')");
  const insert = db.prepare('INSERT INTO page VALUES(?,?,?,?)');
  insert.run('p1','ch',0,JSON.stringify([{...block('root','Before. '), logicalId:'root'}]));
  insert.run('p2','ch',1,JSON.stringify([{...block('tail','After.'),logicalId:'root'}]));
  db.prepare('INSERT INTO widget VALUES(?,?,?,?,?,?,?,?,?)').run('panel','widget','p2',0,JSON.stringify({kind:'page',pageId:'p2'}),null,'{}','{"value":7}',null);
  flow.migrate(db);
  assert.equal(db.prepare("SELECT count(*) AS n FROM main.sqlite_master WHERE name='page'").get().n,0);
  const rows = db.prepare('SELECT * FROM block ORDER BY position').all();
  assert.equal(rows.length,2);
  assert.deepEqual(JSON.parse(rows[0].body), block('root','Before. After.'));
  assert.equal(JSON.parse(rows[1].body).widgetId,'panel');
  const store = new BookStore(db);
  const {pages, chapter, panels} = store.view();
  assert.equal(chapter.pageId,pages[1].id);
  assert.equal(panels[0].placement.pageId,pages[1].id);
  assert.equal(store.locate('tail').pageId,pages[1].id);
  assert.equal(pages[1].blocks[0].runs[0].text,'After.');
  assert.deepEqual(store.states().get('panel'),{value:7});
  store.transaction(() => store.writeChapter('ch', pages, pages[0].id, [{...panels[0],placement:{kind:'workspace'}}]));
  assert.equal(db.prepare("SELECT count(*) AS n FROM block WHERE kind='panelRef'").get().n,0);
  assert.deepEqual(store.states().get('panel'),{value:7});
  db.close();
});

test('panel placement uses vertical distance and keeps its logical offset across reflow and reopen', t => {
  const {anchorPlacement} = require('../layout/panel-anchor.mjs');
  const pages = [{id:'p',blocks:[block('intro','Introduction'), block('body','First. ')]},
    {id:'flow:body:7',blocks:[block('heading','Notes'),{...block('tail','Second.'),logicalId:'body'}]}];
  const geometry = {pageId:pages[1].id,height:500,columns:[{column:1,height:500,items:[
    {kind:'block',id:'heading',top:0,height:40},{kind:'block',id:'tail',top:340,height:50}]}]};
  const placement = {kind:'page',pageId:pages[1].id,column:1,top:.75};
  anchorPlacement(pages,placement,null,geometry);
  assert.deepEqual(placement.passage,{id:'body',offset:7});
  const restored = {...placement,pageId:'p'};
  const joined = [{id:'p',blocks:[block('body','First. Second.'),block('heading','Notes')]}];
  anchorPlacement(joined,restored,placement,null);
  assert.deepEqual(restored.passage,placement.passage);
  const moved = {...placement,top:0};
  anchorPlacement(pages,moved,placement,geometry);
  assert.equal(moved.passage.id,'heading');
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'panel-anchor-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'book.sqlite');
  const db = new DatabaseSync(file);
  const store = new BookStore(db);
  store.init({id:'b',title:'Book',chapters:[{title:'A',pages:joined}],panels:[{id:'widget',kind:'widget',placement:restored}]});
  const record = db.prepare("SELECT anchor_block,anchor_offset FROM widget WHERE id='widget'").get();
  assert.deepEqual({...record},{anchor_block:'body',anchor_offset:7});
  db.close();
  const reopened = new DatabaseSync(file);
  try {
    assert.deepEqual(new BookStore(reopened).view().panels[0].placement.passage,restored.passage);
  } finally { reopened.close(); }
});
