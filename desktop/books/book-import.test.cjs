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
const { KINDS, survey, apply, handle } = require('./book-import.cjs');
const { createWallet, PLAIN } = require('../wallet/wallet.cjs');
const { Library } = require('./library.cjs');
const { Runtime } = require('./book-session.cjs');
const { BooksHost } = require('./books-host.cjs');

const kdf = { N: 2 ** 10, r: 8, p: 1 };
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'adam-import-'));
const block = (id, text) => ({ id, kind: 'paragraph', align: 'left', runs: [{ text, marks: [] }] });
// Two vaults that differ, as two books' wallets may: what one sealed, the other could not open.
const vaultA = { encrypt: (text) => 'A:' + Buffer.from(text).toString('base64'), decrypt: (data) => Buffer.from(data.slice(2), 'base64').toString() };
const vaultB = { encrypt: (text) => 'B:' + Buffer.from(text).toString('base64'), decrypt: (data) => { assert.ok(data.startsWith('B:'), 'sealed for this wallet'); return Buffer.from(data.slice(2), 'base64').toString(); } };

// A source book holding one of everything.
function source(file) {
  const db = bookFile.openBook(file, { create: true, title: 'Source' });
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.pages = [{ id: 'shared-id', blocks: [block('b1', 'Methods page')] }, { id: 'p2', blocks: [block('b2', 'Second page')] }];
  doc.pageId = 'shared-id';
  doc.panels = [{ id: 'panel.widget.plan', kind: 'widget', config: { title: 'Plan', spec: { type: 'checklist-type', elements: [], libraries: ['chart@1.0.0'] } }, placement: { kind: 'page', pageId: 'shared-id', column: 2 } },
    { id: 'panel.widget.pinned', kind: 'widget', config: { title: 'Pinned', spec: { elements: [] } }, placement: { kind: 'workspace', column: 3 } }];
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
function destination(file) {
  const db = bookFile.openBook(file, { create: true, title: 'Destination' });
  const canvas = new Canvas(db);
  const doc = canvas.read();
  doc.pages[0] = { id: 'shared-id', blocks: [block('mine', 'This book\'s own page with the same id')] };
  doc.pageId = 'shared-id';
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
  assert.equal(kinds.find((group) => group.kind === 'page').items.find((item) => item.id === 'shared-id').conflict.with, 'shared-id', 'an id this book has is a conflict to decide');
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
  doc.panels.push({ ...first, id: 'panel.widget.second', widgetId: first.id, placement: { kind: 'page', pageId: 'p2' } });
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  src.exec('CREATE TABLE live_entries (source_id TEXT, entry_id TEXT, entry TEXT)');
  src.prepare('INSERT INTO live_entries VALUES (?, ?, ?)').run('workspace.widgets', first.id, JSON.stringify({ values: { done: false } }));
  const result = apply(handle(src, vaultA), handle(dst, vaultB), 'src', [
    { kind: 'page', id: 'shared-id', onConflict: 'copy' },
    { kind: 'page', id: 'p2', onConflict: 'copy' },
  ]);
  const store = new BookStore(dst);
  const pages = new Set(result.imported.map(item => item.as));
  const placed = store.allPanels().filter(panel => pages.has(panel.placement.pageId));
  assert.equal(placed.length, 2);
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
  const items = [{ kind: 'page', id: 'shared-id', onConflict: 'copy' }, { kind: 'chapter', id: new BookStore(src).chapters()[1].id }, { kind: 'widget', id: 'panel.widget.pinned' },
    { kind: 'schedule', id: 'daily' }, { kind: 'connection', id: 'feed' }, { kind: 'mcp-server', id: 'docs' }, { kind: 'trigger', id: 'on-feed' },
    { kind: 'settings', id: 'workspace-config' }, { kind: 'settings', id: 'models' }, { kind: 'api-contract', id: 'orphan' }];
  const result = apply(handle(src, vaultA), handle(dst, vaultB), 'src', items);
  // Brought along: the schedule's utility, its contract and that contract's login; the page's
  // widget type and library; the MCP server's token.
  assert.deepEqual(result.broughtAlong.map((item) => item.kind + ':' + item.id).sort(),
    ['api-contract:tracker', 'secret:MCP Docs', 'secret:Tracker login', 'utility:open-issues', 'widget-library:chart@1.0.0', 'widget-type:checklist-type'].sort());
  assert.deepEqual(result.missing, [{ kind: 'secret', id: 'Not saved' }], 'a dependency the other book lacks too is named');
  const docs = bookFile.documents(dst);
  // The page with the colliding id came in with a new id; its widget went with it, state and all.
  const pages = new BookStore(dst).chapters().flatMap((chapter) => new BookStore(dst).pages(chapter.id)).map((page) => ({ id: page.id, blocks: JSON.stringify(page.blocks) }));
  const imported = pages.find((page) => page.blocks.includes('Methods page'));
  assert.notEqual(imported.id, 'shared-id');
  assert.ok(pages.some((page) => page.id === 'shared-id' && page.blocks.includes('own page')), 'this book\'s own page is untouched');
  const widget = dst.prepare("SELECT * FROM placed_widget WHERE page_id = ?").get(imported.id);
  assert.equal(JSON.parse(widget.placement).pageId, imported.id);
  assert.deepEqual(JSON.parse(widget.state), { values: { done: true } });
  assert.equal(JSON.parse(widget.definition).type, 'checklist-type');
  assert.ok(new BookStore(dst).chapters().some((chapter) => chapter.title === 'Appendix'));
  assert.ok(dst.prepare("SELECT 1 FROM widget WHERE id = 'panel.widget.pinned' AND page_id IS NULL").get(), 'a pinned widget stays pinned');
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
  assert.equal(docs.read('imports')['src|page|shared-id'].id, imported.id, 'the import is remembered');
  src.close(); dst.close();
});

test('importing the same asset twice asks: replace, keep both (renamed, references following) or skip', () => {
  const dir = temp();
  const src = source(path.join(dir, 'src.librorum'));
  const dst = destination(path.join(dir, 'dst.librorum'));
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'page', id: 'p2' }, { kind: 'api-contract', id: 'tracker' }]);
  assert.throws(() => apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'page', id: 'p2' }]),
    (error) => error.code === 'CONFLICT' && error.conflicts[0].options.includes('copy'));
  const second = () => new BookStore(dst).chapters().flatMap((chapter) => new BookStore(dst).pages(chapter.id)).filter((page) => JSON.stringify(page.blocks).includes('Second page')).length;
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'page', id: 'p2', onConflict: 'replace' }]);
  assert.equal(second(), 1, 'replaced, not duplicated');
  apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'page', id: 'p2', onConflict: 'copy' }]);
  assert.equal(second(), 2, 'kept both');
  const skipped = apply(handle(src, vaultA), handle(dst, vaultB), 'src', [{ kind: 'page', id: 'p2', onConflict: 'skip' }]);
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
  doc.pages[0].blocks = [block('lab', 'Lab page')];
  doc.panels = [{ id: 'panel.widget.lab', kind: 'widget', config: { title: 'Readings', spec: { elements: [] } }, placement: { kind: 'page', pageId: doc.pages[0].id, column: 2 } }];
  canvas.save({ baseRevision: doc.revision, canvas: doc });
  createWallet({ doc: bookFile.documents(db).of('wallet'), vault: PLAIN }).save({ name: 'Lab login', kind: 'login', username: 'lab', secret: 'lab-password-value', allow: ['browser:https://lab.example'], site: 'https://lab.example' });
  await books.call('book.setPassword', { password: 'lab-pw' });
  await books.call('book.open', { bookId: home.id });
  const imports = () => fs.readdirSync(runtime.dir).filter((name) => name.startsWith('import-'));
  return { books, library, home, other, imports, pageId: doc.pages[0].id };
}

test('a protected source: a wrong password reveals nothing; no agent can import; the import folder goes on success, cancel and error', async () => {
  const { books, library, other, imports, pageId } = await app();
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
  await assert.rejects(books.call('book.import', { importId: second.importId, items: [{ kind: 'page', id: 'no-such-page' }] }), (error) => error.code === 'MISSING_ASSET');
  assert.deepEqual(imports(), []);
  // Done: a page with its widget and a saved login, into the open book; the folder goes.
  const third = await books.call('book.assets', { bookId: other.bookId, password: 'lab-pw' });
  const result = await books.call('book.import', { importId: third.importId, items: [{ kind: 'page', id: pageId }, { kind: 'secret', id: 'Lab login' }] });
  assert.deepEqual(result.imported.map((item) => item.kind).sort(), ['page', 'secret']);
  assert.deepEqual(imports(), []);
  const db = books.current.db;
  assert.ok(db.prepare('SELECT 1 FROM block WHERE body LIKE ?').get('%Lab page%'));
  assert.ok(db.prepare("SELECT 1 FROM widget WHERE id = 'panel.widget.lab'").get());
  assert.equal(createWallet({ doc: bookFile.documents(db).of('wallet'), vault: PLAIN }).use('Lab login', 'browser:https://lab.example', { origin: 'https://lab.example' }).secret, 'lab-password-value');
  await assert.rejects(books.call('book.import', { importId: third.importId, items: [{ kind: 'page', id: pageId }] }), (error) => error.code === 'IMPORT_ENDED');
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
