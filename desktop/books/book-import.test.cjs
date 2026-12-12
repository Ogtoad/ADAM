// Importing assets from another book: every kind round-trips, ids and references are rewritten,
// dependencies come along, a second import asks, and the temporary runtime folder always goes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bookFile = require('./librorum-file.cjs');
const { BookStore } = require('./book-store.cjs');
const { Canvas } = require('../canvas/blocks/canvas.cjs');
const N = require('../canvas/blocks/nodes.mjs');
const { KINDS, survey, apply, handle } = require('./book-import.cjs');
const { createWallet, PLAIN } = require('../wallet/wallet.cjs');
const { Library } = require('./library.cjs');
const { Runtime } = require('./book-session.cjs');
const { BooksHost } = require('./books-host.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-import-'));
const block = (id, text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
// A document's blocks and page widgets laid on one page, each block in a block of the page of its own.
function lay(doc) {
  const page = 'page-' + doc.chapterId.slice(0, 8);
  doc.pages = [{ id: page }];
  doc.pageId = page;
  doc.nodes = [];
  doc.blocks = doc.blocks.map((item, index) => {
    doc.nodes.push({ id: 'n-' + item.id, type: 'text', page, x: -0.488, y: -0.488 + index * 0.1, width: 0.482, height: 0.08 });
    return { ...item, node: 'n-' + item.id };
  });
  doc.panels.filter((panel) => panel.placement.kind === 'page').forEach((panel, index) => doc.nodes.push({ id: panel.id, type: 'widget', page, x: 0.006, y: -0.488 + index * 0.3, width: 0.482, height: 0.25 }));
  return doc;
}
// Two vaults that differ, as two books' wallets may: what one sealed, the other could not open.
const vaultA = { encrypt: (text) => 'A:' + Buffer.from(text).toString('base64'), decrypt: (data) => Buffer.from(data.slice(2), 'base64').toString() };
const vaultB = { encrypt: (text) => 'B:' + Buffer.from(text).toString('base64'), decrypt: (data) => { assert.ok(data.startsWith('B:'), 'sealed for this wallet'); return Buffer.from(data.slice(2), 'base64').toString(); } };

// A source book holding one of everything.
function source(file) {
  const db = bookFile.openBook(file, { create: true, title: 'Source' });
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.blocks = [block('b1', 'Methods page'), block('b2', 'Second page')];
  doc.panels = [{ id: 'panel.widget.plan', kind: 'widget', config: { title: 'Plan', spec: { type: 'checklist-type', elements: [], libraries: ['chart@1.0.0'] } }, placement: { kind: 'page' } },
    { id: 'panel.widget.pinned', kind: 'widget', config: { title: 'Pinned', spec: { elements: [] } }, placement: { kind: 'workspace', x: 0.1, y: 0.1, width: 0.3 } }];
  lay(doc);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  canvas.createChapter({ title: 'Appendix' });
  db.prepare('UPDATE widget SET state = ? WHERE id = ?').run(JSON.stringify({ values: { done: true } }), 'panel.widget.plan');
  const docs = bookFile.documents(db);
  const wallet = createWallet({ doc: docs.of('wallet'), vault: vaultA });
  wallet.save({ name: 'Tracker login', kind: 'login', username: 'me', secret: 'hunter2-value', allow: ['program:open-issues'] });
  wallet.save({ name: 'MCP Docs', kind: 'token', secret: 'mcp-token-value', allow: ['program:mcp-docs'] });
  docs.write('apis', { apis: [{ id: 'tracker', name: 'Tracker', baseUrl: 'https://tracker.example', status: 'approved', auth: { type: 'bearer', credential: 'Tracker login' }, endpoints: [{ id: 'list', method: 'GET', path: '/issues', query: [] }] },
    { id: 'orphan', name: 'Orphan', baseUrl: 'https://o.example', status: 'approved', auth: { type: 'bearer', credential: 'Not saved' }, endpoints: [] }],
  programs: [{ id: 'open-issues', name: 'Open issues', api: 'tracker', status: 'enabled', steps: [{ call: 'list', params: {} }] }] });
  docs.write('connections', [{ id: 'feed', kind: 'feed', url: 'https://example.com/feed', live: true }]);
  docs.write('mcp-servers', { version: 1, servers: [{ id: 'docs', name: 'Docs', transport: 'stdio', command: 'docs-server', enabled: true }] });
  docs.write('triggers', { triggers: [{ id: 'on-feed', sourceId: 'workspace.feed', enabled: true, prompt: 'Summarise' }], history: [] });
  docs.write('schedules', [{ id: 'daily', cron: '0 9 * * *', command: { program: 'open-issues' } }]);
  docs.write('widget-types', { 'checklist-type': { methods: { tick: {} } } });
  docs.write('widget-libraries', { libraries: [{ name: 'chart', version: '1.0.0', files: [{ file: '0-chart.js', format: 'script', integrity: 'sha384-x', size: 9 }] }], requests: [] });
  bookFile.files(db).write('widget-libraries/' + encodeURIComponent('chart@1.0.0') + '/0-chart.js', 'chart();');
  docs.write('workspace-config', { columns: 2 });
  docs.write('models', { providers: { openai: { baseUrl: 'https://llm.example/v1' } }, routes: { worker: { provider: 'openai', model: 'm' } } });
  // History: never importable.
  db.exec("CREATE TABLE IF NOT EXISTS voice_turns (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, call TEXT, role TEXT, text TEXT); INSERT INTO voice_turns (at, call, role, text) VALUES ('t','c','user','history')");
  bookFile.files(db).write('results/res-1.txt', 'a result');
  return db;
}
// The source's chapters: the first holds the text and the widget on it; the second, Appendix, shows.
const chapters = (db) => new BookStore(db, { readOnly: true }).chapters();
// The text of every chapter of a book, block by block.
const texts = (db) => { const store = new BookStore(db, { readOnly: true }); return store.chapters().flatMap((chapter) => store.blocks(chapter.id).map((item) => ({ chapterId: chapter.id, id: item.id, text: item.runs.map((run) => run.text).join('') }))); };
function destination(file) {
  const db = bookFile.openBook(file, { create: true, title: 'Destination' });
  const canvas = new Canvas(db);
  const doc = canvas.read();
  // A block and a widget whose ids the source uses too.
  doc.blocks = [block('b1', 'This book\'s own text with the same block id')];
  doc.panels = [{ id: 'panel.widget.plan', kind: 'widget', config: { title: 'Own plan', spec: { elements: [] } }, placement: { kind: 'workspace' } }];
  lay(doc);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  return db;
}

test('the registry lists every kind a book owns, and nothing of its history', () => {
  const dir = temp();
  const src = source(path.join(dir, 'src.librorum'));
  const dst = destination(path.join(dir, 'dst.librorum'));
  const kinds = survey(handle(src, vaultA), handle(dst, vaultB), 'src');
  assert.deepEqual(kinds.map((group) => group.kind).sort(), KINDS.map((kind) => kind.kind).sort(), 'every kind in the registry is listed');
  const all = JSON.stringify(kinds);
  assert.ok(!all.includes('hunter2-value') && !all.includes('mcp-token-value'), 'secret values never appear');
  assert.ok(!all.includes('history') && !all.includes('a result'), 'history is not importable');
  assert.ok(!KINDS.some((kind) => kind.kind === 'page'), 'pages are not stored, so not a kind');
  const [one, two] = chapters(src);
  assert.deepEqual(kinds.find((group) => group.kind === 'chapter').items.map((item) => [item.id, item.label, item.detail, item.conflict]),
    [[one.id, 'Chapter 1: Methods page', '1 page, 1 widget', undefined], [two.id, 'Appendix', '0 pages, 0 widgets', undefined]]);
  assert.deepEqual(kinds.find((group) => group.kind === 'chapter').items[0].needs.map((need) => need.kind + ':' + need.id), ['widget-type:checklist-type', 'widget-library:chart@1.0.0']);
  const widgets = kinds.find((group) => group.kind === 'widget').items;
  assert.deepEqual(widgets.map((item) => [item.id, item.detail]), [['panel.widget.plan', 'on a page'], ['panel.widget.pinned', 'pinned']]);
  assert.equal(widgets[0].conflict.with, 'panel.widget.plan', 'an id this book has is a conflict to decide');
  src.close(); dst.close();
});

test('importing two placements together remaps them to one independent widget with current state', (t) => {
  const dir = temp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = source(path.join(dir, 'src.librorum'));
  const dst = source(path.join(dir, 'dst.librorum'));
  const canvas = new Canvas(src);
  canvas.openChapter({ number: 1 });
  const doc = canvas.read();
  const first = doc.panels.find(panel => panel.id === 'panel.widget.plan');
  first.config.by = 'worker';
  first.config.runId = 'original-widget-author';
  const binding = { sourceId: 'workspace.processes', fields: ['label'], entryKinds: ['process'] };
  first.config.spec.elements = [{ kind: 'checklist', key: 'jobs', bind: binding }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  doc.revision = canvas.read().revision;
  doc.panels.push({ ...first, id: 'panel.widget.second', widgetId: first.id, placement: { kind: 'page' } });
  doc.nodes.push({ id: 'panel.widget.second', type: 'widget', page: doc.pageId, x: 0.006, y: 0.2, width: 0.482, height: 0.25 });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  src.exec('CREATE TABLE live_entries (source_id TEXT, entry_id TEXT, entry TEXT)');
  src.prepare('INSERT INTO live_entries VALUES (?, ?, ?)').run('workspace.widgets', first.id, JSON.stringify({ values: { done: false } }));
  const result = apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id: doc.chapterId }]);
  const store = new BookStore(dst);
  const chapterId = result.imported[0].as;
  const placed = store.whole().find((chapter) => chapter.id === chapterId).panels;
  assert.equal(placed.length, 2);
  const nodes = store.whole().find((chapter) => chapter.id === chapterId).nodes;
  assert.deepEqual(placed.map((panel) => nodes.find((node) => node.id === panel.id)?.type), ['widget', 'widget'], 'each a block of a page of the chapter, under its id here');
  assert.ok(!placed.some((panel) => panel.id === 'panel.widget.plan'), 'a placement id this book has is new');
  assert.ok(placed.some((panel) => panel.id === 'panel.widget.second'), 'one it does not have is kept');
  assert.notEqual(placed[0].widgetId, first.id);
  assert.equal(placed[0].widgetId, placed[1].widgetId);
  for (const panel of placed) {
    assert.equal(panel.config.by, 'worker');
    assert.equal(panel.config.runId, 'original-widget-author');
    assert.deepEqual(panel.config.spec.elements[0].bind, binding);
  }
  assert.equal(dst.prepare('SELECT count(*) AS n FROM widget_resource WHERE id=?').get(placed[0].widgetId).n, 1);
  assert.deepEqual(store.states().get(placed[0].widgetId).values, { done: false });
  assert.deepEqual(store.states().get(first.id).values, { done: true });
  src.close(); dst.close();
});

test('each kind round-trips into another book; ids that collide are new, references follow, dependencies come along', () => {
  const dir = temp();
  const src = source(path.join(dir, 'src.librorum'));
  const dst = destination(path.join(dir, 'dst.librorum'));
  const [one, appendix] = chapters(src);
  const items = [{ kind: 'chapter', id: one.id }, { kind: 'chapter', id: appendix.id }, { kind: 'widget', id: 'panel.widget.pinned' },
    { kind: 'schedule', id: 'daily' }, { kind: 'connection', id: 'feed' }, { kind: 'mcp-server', id: 'docs' }, { kind: 'trigger', id: 'on-feed' },
    { kind: 'settings', id: 'workspace-config' }, { kind: 'settings', id: 'models' }, { kind: 'api-contract', id: 'orphan' }];
  const result = apply(handle(src, vaultA), handle(dst, vaultB), 'src', items);
  // Brought along: the schedule's utility, its contract and that contract's login; the chapter's
  // widget type and library; the MCP server's token.
  assert.deepEqual(result.broughtAlong.map((item) => item.kind + ':' + item.id).sort(),
    ['api-contract:tracker', 'secret:MCP Docs', 'secret:Tracker login', 'utility:open-issues', 'widget-library:chart@1.0.0', 'widget-type:checklist-type'].sort());
  assert.deepEqual(result.missing, [{ kind: 'secret', id: 'Not saved' }], 'a dependency the other book lacks too is named');
  const docs = bookFile.documents(dst);
  // The chapter came in with its text in order; the block whose id this book had got a new id,
  // and the widget on it (whose id this book had too) followed it, state and all.
  const imported = result.imported.find((item) => item.kind === 'chapter' && item.id === one.id).as;
  const text = texts(dst).filter((item) => item.chapterId === imported);
  assert.deepEqual(text.map((item) => item.text), ['Methods page', 'Second page']);
  assert.notEqual(text[0].id, 'b1');
  assert.equal(text[1].id, 'b2', 'an id this book does not have is kept');
  assert.ok(texts(dst).some((item) => item.id === 'b1' && item.text.includes('own text')), 'this book\'s own block is untouched');
  const contents = new BookStore(dst).contents(imported);
  assert.equal(contents.viewPage, contents.pages[0].id, 'the reader\'s page came along');
  assert.deepEqual(contents.blocks.map((item) => contents.nodes.find((node) => node.id === item.node)?.page), [contents.pages[0].id, contents.pages[0].id], 'each block in a block of its page');
  const widget = dst.prepare('SELECT * FROM placed_widget WHERE chapter_id = ?').get(imported);
  assert.notEqual(widget.id, 'panel.widget.plan');
  assert.deepEqual(JSON.parse(widget.placement), { kind: 'page' });
  assert.equal(contents.nodes.find((node) => node.id === widget.id).type, 'widget', 'its block of the page has its new id');
  assert.deepEqual(JSON.parse(widget.state), { values: { done: true } });
  assert.equal(JSON.parse(widget.definition).type, 'checklist-type');
  assert.equal(JSON.parse(dst.prepare("SELECT settings FROM placed_widget WHERE id = 'panel.widget.plan'").get().settings).title, 'Own plan', 'this book\'s own widget is untouched');
  assert.ok(new BookStore(dst).chapters().some((chapter) => chapter.title === 'Appendix'));
  assert.ok(dst.prepare("SELECT 1 FROM widget WHERE id = 'panel.widget.pinned' AND chapter_id IS NULL").get(), 'a pinned widget stays pinned');
  // Secrets: sealed again for this wallet; usable here, the same value.
  const wallet = createWallet({ doc: docs.of('wallet'), vault: vaultB });
  assert.equal(wallet.use('Tracker login', 'program:open-issues').secret, 'hunter2-value');
  assert.ok(!JSON.stringify(docs.read('wallet')).includes('A:'), 'nothing sealed for the other wallet');
  assert.ok(!JSON.stringify(result).includes('hunter2-value'));
  // Switched off again: approval, enabling and connecting are this book's user's.
  assert.equal(docs.read('apis').apis.find((item) => item.id === 'tracker').status, 'draft');
  assert.equal(docs.read('apis').programs[0].status, 'draft');
  assert.equal(docs.read('connections')[0].live, false);
  assert.equal(docs.read('mcp-servers').servers[0].enabled, false);
  assert.equal(docs.read('triggers').triggers[0].enabled, false);
  assert.deepEqual(docs.read('schedules')[0].command, { program: 'open-issues' });
  assert.deepEqual(docs.read('widget-types'), { 'checklist-type': { methods: { tick: {} } } });
  assert.equal(bookFile.files(dst).read('widget-libraries/' + encodeURIComponent('chart@1.0.0') + '/0-chart.js').toString(), 'chart();');
  assert.deepEqual(docs.read('workspace-config'), { columns: 2 });
  assert.equal(docs.read('models').routes.worker.provider, 'openai');
  assert.equal(dst.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'voice_turns'").get().n, 0, 'no history came along');
  // The source is unchanged.
  assert.equal(docs.read('imports')['src|chapter|' + one.id].id, imported, 'the import is remembered');
  src.close(); dst.close();
});

test('importing the same asset twice asks: replace, keep both (renamed, references following) or skip', () => {
  const dir = temp();
  const src = source(path.join(dir, 'src.librorum'));
  const dst = destination(path.join(dir, 'dst.librorum'));
  const { id } = chapters(src)[0];
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id }, { kind: 'api-contract', id: 'tracker' }]);
  assert.throws(() => apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id }]),
    (error) => error.code === 'CONFLICT' && error.conflicts[0].options.includes('copy'));
  const second = () => texts(dst).filter((item) => item.text === 'Second page').length;
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id, onConflict: 'replace' }]);
  assert.equal(second(), 1, 'replaced, not duplicated');
  assert.equal(chapters(dst).length, 2);
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id, onConflict: 'copy' }]);
  assert.equal(second(), 2, 'kept both');
  assert.equal(chapters(dst).length, 3);
  const skipped = apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id, onConflict: 'skip' }]);
  assert.equal(skipped.imported.length, 0);
  // Keeping both of a login: the copy is renamed, and a contract imported with it uses the copy.
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'secret', id: 'Tracker login', onConflict: 'copy' }, { kind: 'api-contract', id: 'tracker', onConflict: 'copy' }]);
  const docs = bookFile.documents(dst);
  assert.deepEqual(docs.read('wallet').credentials.map((item) => item.name), ['Tracker login', 'Tracker login (2)']);
  assert.deepEqual(docs.read('apis').apis.map((item) => [item.id, item.auth.credential]), [['tracker', 'Tracker login'], ['tracker-2', 'Tracker login (2)']]);
  // A conflict that has no copy (a book has one set of settings) says so.
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'settings', id: 'workspace-config' }]);
  assert.throws(() => apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'settings', id: 'workspace-config', onConflict: 'copy' }]), (error) => error.code === 'NO_COPY');
  assert.throws(() => apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'nonsense', id: 'x' }]), (error) => error.code === 'UNKNOWN_KIND');
  src.close(); dst.close();
});

// The commands, through the app: a protected source needs the user's password, and the runtime
// folder made for an import goes when it ends, whichever way.
async function app() {
  const dir = temp();
  const runtime = new Runtime(path.join(dir, 'run'));
  fs.mkdirSync(runtime.dir, { recursive: true });
  const library = new Library({ dir: path.join(dir, 'lib'), runtime, kdf });
  const books = new BooksHost({ library, kdf, vault: PLAIN, openWorkspace: async ({ db, entry }) => ({ db, canvas: new Canvas(db, { describe: entry }), call: async () => ({}), close: async () => {} }) });
  await books.start();
  const home = books.entry;
  // The other book: made, filled, protected, closed.
  const other = await books.call('book.create', { title: 'Lab notebook' });
  const db = books.current.db;
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.blocks = [block('lab', 'Lab page')];
  doc.panels = [{ id: 'panel.widget.lab', kind: 'widget', config: { title: 'Readings', spec: { elements: [] } }, placement: { kind: 'page' } }];
  lay(doc);
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  createWallet({ doc: bookFile.documents(db).of('wallet'), vault: PLAIN }).save({ name: 'Lab login', kind: 'login', username: 'lab', secret: 'lab-password-value', allow: ['browser:https://lab.example'], site: 'https://lab.example' });
  await books.call('book.setPassword', { password: 'lab-pw' });
  await books.call('book.open', { bookId: home.id });
  const imports = () => fs.readdirSync(runtime.dir).filter((name) => name.startsWith('import-'));
  return { books, library, home, other, imports, chapterId: doc.chapterId };
}

test('what is imported keeps clear of the widgets this book has pinned over every page: a widget alone, and a chapter\'s pages', (t) => {
  const dir = temp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = source(path.join(dir, 'src.librorum'));
  new Canvas(src).openChapter({ number: 1 });
  const dst = destination(path.join(dir, 'dst.librorum'));
  // Pinned over the right half of every page, down to the foot: where a widget would go first, and
  // where the source chapter's widget stands.
  const canvas = new Canvas(dst);
  const doc = canvas.read();
  const pinned = { x: 0, y: -0.5, width: 0.5, height: 1 };
  doc.panels = [{ id: 'panel.widget.own', kind: 'widget', config: { title: 'Own', spec: { elements: [] } }, placement: { kind: 'workspace', ...pinned } }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  const [one] = chapters(src);
  const result = apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'widget', id: 'panel.widget.plan' }, { kind: 'chapter', id: one.id }]);
  const store = new BookStore(dst);
  const clear = (nodes) => { for (const node of nodes) assert.equal(N.clashes([{ id: 'p', ...pinned }, ...nodes.filter((other) => other !== node && other.page === node.page)], N.boxOf(node)).length, 0, node.id + ' lies over nothing'); };
  // The widget alone: on the page showing, beside the pinned one.
  const widgetId = result.imported.find((item) => item.kind === 'widget').as;
  const showing = store.view();
  const widget = showing.nodes.find((node) => node.id === widgetId);
  assert.equal(widget.type, 'widget');
  clear(showing.nodes);
  // The chapter: its widget stood under the pinned one and made way; its text is all there.
  const chapterId = result.imported.find((item) => item.kind === 'chapter').as;
  const contents = store.contents(chapterId);
  assert.equal(contents.nodes.length, 3);
  assert.ok(contents.nodes.every((node) => contents.pages.some((page) => page.id === node.page)));
  clear(contents.nodes);
  assert.deepEqual(texts(dst).filter((item) => item.chapterId === chapterId).map((item) => item.text), ['Methods page', 'Second page']);
  src.close(); dst.close();
});

test('a chapter that replaces another stands where that one stood, and no two chapters share a position', () => {
  const dir = temp();
  const src = source(path.join(dir, 'src.librorum'));
  const dst = destination(path.join(dir, 'dst.librorum'));
  const { id } = chapters(src)[0];
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id }]);
  new BookStore(dst).addChapter('Later');
  const before = chapters(dst).map((chapter) => chapter.title);
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'chapter', id, onConflict: 'replace' }]);
  assert.deepEqual(chapters(dst).map((chapter) => chapter.title), before, 'the order is as it was');
  const positions = dst.prepare('SELECT position FROM chapter').all().map((row) => row.position);
  assert.equal(new Set(positions).size, positions.length);
});

test('a protected source: a wrong password reveals nothing; no agent can import; the import folder goes on success, cancel and error', async () => {
  const { books, library, other, imports, chapterId } = await app();
  await assert.rejects(books.call('book.assets', { bookId: other.bookId, password: 'wrong' }), (error) => error.message === 'Wrong password');
  assert.deepEqual(imports(), [], 'a wrong password leaves nothing behind');
  for (const name of ['book.sources', 'book.assets', 'book.import']) assert.throws(() => books.agentCall(name, { bookId: other.bookId }), (error) => error.code === 'UNKNOWN_OPERATION');
  await assert.rejects(books.call('book.assets', { bookId: other.bookId }), (error) => error.code === 'PASSWORD_REQUIRED');
  // Cancelled: the decrypted copy goes.
  const first = await books.call('book.assets', { bookId: other.bookId, password: 'lab-pw' });
  assert.equal(imports().length, 1);
  assert.ok(!JSON.stringify(first).includes('lab-password-value'));
  await books.call('book.importCancel', { importId: first.importId });
  assert.deepEqual(imports(), []);
  // Failed (an item the book does not have): the copy goes too.
  const second = await books.call('book.assets', { bookId: other.bookId, password: 'lab-pw' });
  await assert.rejects(books.call('book.import', { importId: second.importId, items: [{ kind: 'chapter', id: 'no-such-chapter' }] }), (error) => error.code === 'MISSING_ASSET');
  assert.deepEqual(imports(), []);
  // Done: a chapter with its widget and a saved login, into the open book; the folder goes.
  const third = await books.call('book.assets', { bookId: other.bookId, password: 'lab-pw' });
  const result = await books.call('book.import', { importId: third.importId, items: [{ kind: 'chapter', id: chapterId }, { kind: 'secret', id: 'Lab login' }] });
  assert.deepEqual(result.imported.map((item) => item.kind).sort(), ['chapter', 'secret']);
  assert.deepEqual(imports(), []);
  const db = books.current.db;
  assert.ok(db.prepare('SELECT 1 FROM block WHERE body LIKE ?').get('%Lab page%'));
  const into = result.imported.find((item) => item.kind === 'chapter').as;
  assert.equal(db.prepare("SELECT chapter_id FROM widget WHERE id = 'panel.widget.lab'").get().chapter_id, into);
  assert.equal(db.prepare("SELECT chapter_id FROM node WHERE id = 'panel.widget.lab'").get().chapter_id, into, 'on a page of the chapter');
  assert.equal(createWallet({ doc: bookFile.documents(db).of('wallet'), vault: PLAIN }).use('Lab login', 'browser:https://lab.example', { origin: 'https://lab.example' }).secret, 'lab-password-value');
  await assert.rejects(books.call('book.import', { importId: third.importId, items: [{ kind: 'chapter', id: chapterId }] }), (error) => error.code === 'IMPORT_ENDED');
  // Into a protected book: the import is sealed at once, not at its next change.
  await books.call('book.setPassword', { password: 'home-pw' });
  const fourth = await books.call('book.assets', { bookId: other.bookId, password: 'lab-pw' });
  await books.call('book.import', { importId: fourth.importId, items: [{ kind: 'secret', id: 'Lab login', onConflict: 'copy' }] });
  const sealed = await require('./book-crypto.cjs').unseal(fs.readFileSync(library.entry(books.entry.id).file), 'home-pw');
  sealed.key.fill(0);
  assert.ok(sealed.plain.includes(Buffer.from('Lab login (2)')), 'the sealed file has the import');
  await books.close();
});

test('the user imports straight from an unprotected book; the book reopens with it before the answer', async () => {
  const { books, library, home } = await app();
  const plain = await books.call('book.create', { title: 'Plain' });
  bookFile.documents(books.current.db).write('widget-types', { gauge: { methods: {} } });
  await books.call('book.open', { bookId: home.id });
  const answer = await books.call('book.import', { bookId: plain.bookId, items: [{ kind: 'widget-type', id: 'gauge' }] });
  assert.equal(answer.imported[0].kind, 'widget-type');
  assert.deepEqual(bookFile.documents(books.current.db).read('widget-types'), { gauge: { methods: {} } });
  assert.deepEqual(fs.readdirSync(library.runtime.dir).filter((name) => name.startsWith('import-')), [], 'no import folder is left');
  await assert.rejects(books.call('book.assets', { bookId: home.id }), (error) => error.code === 'SAME_BOOK');
  await books.close();
});
