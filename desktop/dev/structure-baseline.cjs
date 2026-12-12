const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const books = require('../books/librorum-file.cjs');
const crypto = require('../books/book-crypto.cjs');
const { VOICE_COMMANDS } = require('../agents/voice/voice-tools.cjs');
const { createWorkspace, workerTools } = require('../app/workspace.cjs');
const { USER, AGENT } = require('../books/books-host.cjs');

const repo = path.resolve(__dirname, '../..');
const fixtures = path.join(repo, 'desktop/test/fixtures/structure-baseline');
const password = 'synthetic baseline fixture';

function testDiscovery() {
  const script = require('../../package.json').scripts.test;
  const pattern = /^node --test "([^"]+)"$/.exec(script)?.[1];
  assert.ok(pattern, 'Expected one quoted Node test glob');
  return fs.globSync(pattern, { cwd: repo }).map(file => file.split(path.sep).join('/')).sort();
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

function describe(tools) {
  return tools.map(tool => tool.name + ' ' + digest(tool));
}

async function listMcp(api, token) {
  const session = api.session({ send() {} });
  async function request(method, params) {
    const { error, result } = await session.receive({ method, params });
    assert.equal(error, undefined, method + ' failed');
    return result;
  }
  await request('adam/attach', { token, protocol: 'mcp' });
  await request('initialize');
  return (await request('tools/list')).tools;
}

async function contracts(workspace) {
  const { api } = workspace;
  workspace.describeVoice({ tools: VOICE_COMMANDS });
  const owner = JSON.parse(fs.readFileSync(api.descriptor, 'utf8'));
  const helper = api.grantRun({ runId: 'baseline-helper', tools: workerTools });
  const scope = { canvas: true, sources: ['workspace.processes'], signals: true };
  await workspace.call('sharing.setScope', { scope });
  const restricted = await workspace.call('sharing.addClient', { name: 'Baseline client', scope });
  try {
    return {
      bookUserOperations: [...USER],
      bookAgentOperations: [...AGENT],
      voiceAliases: VOICE_COMMANDS,
      voice: describe(workspace.voiceTools(VOICE_COMMANDS)),
      helper: describe(await listMcp(api, helper.token)),
      owner: describe(await listMcp(api, owner.token)),
      restricted: describe(await listMcp(api, restricted.token)),
    };
  } finally {
    helper.revoke();
  }
}

async function snapshotBook(workspace, db) {
  const firstChapter = await workspace.call('canvas.read', {});
  const chapters = [];
  for (const chapter of firstChapter.chapters) {
    await workspace.call('chapter.open', { chapterId: chapter.id });
    // Format 9 keeps a chapter as its pages, the nodes on them and the blocks they hold (see asBaseline).
    const { pages, nodes, blocks, panels } = await workspace.call('canvas.read', {});
    chapters.push({ id: chapter.id, title: chapter.title, panels, pages, nodes, blocks });
  }
  const widgetStates = db.prepare("SELECT entry_id AS id, entry AS state FROM live_entries WHERE source_id='workspace.widgets' ORDER BY entry_id").all();
  return {
    entry: firstChapter.book,
    revision: firstChapter.revision,
    config: books.documents(db).read('workspace-config'),
    chapters,
    widgetStates: Object.fromEntries(widgetStates.map(({ id, state }) => [id, JSON.parse(state)])),
    keptFiles: books.files(db).list().map(({ path, hash }) => ({ path, hash })),
  };
}

// The baseline was taken when a book stored its text as pages of blocks in one order. A chapter
// read now (format 9) is a canvas of pages, each of nodes holding blocks (canvas/blocks/nodes.mjs):
// every block of the baseline is still there under its id, in a node on a page of its chapter (a
// paragraph taller than a page was cut, and its end is a block of its own), and every panel is
// still there; a panel's placement lost what placed it in the text and in columns.
const GONE = ['pageId', 'originPageId', 'passage', 'blockId', 'flow', 'rank', 'column', 'columnStart', 'columnSpan', 'top', 'place', 'at', 'cell', 'region', 'starts', 'turn', 'flip', 'height'];
const strip = (placement) => Object.fromEntries(Object.entries(placement ?? {}).filter(([key]) => !GONE.includes(key)));
function asBaseline(current, expected) {
  return {
    ...current,
    chapters: current.chapters.map((chapter, index) => {
      const old = expected.chapters[index];
      const byId = new Map(chapter.blocks.map(block => [block.id, block]));
      const nodes = new Map((chapter.nodes ?? []).map(node => [node.id, node]));
      const pages = new Set((chapter.pages ?? []).map(page => page.id));
      for (const id of (old?.pages ?? []).flatMap(page => page.blockIds)) {
        assert.ok(byId.has(id), 'Block ' + id + ' of chapter ' + chapter.title + ' is gone');
        const node = nodes.get(byId.get(id).node);
        assert.ok(node && pages.has(node.page), 'Block ' + id + ' of chapter ' + chapter.title + ' is on no page');
      }
      for (const panel of chapter.panels) if (panel.placement.kind === 'page') assert.ok(nodes.has(panel.id), 'Panel ' + panel.id + ' is on no page of its chapter');
      return { id: chapter.id, title: chapter.title, panels: chapter.panels.map(panel => ({ ...panel, placement: strip(panel.placement) })) };
    }),
  };
}
function oldPanels(book) {
  return { ...book, chapters: book.chapters.map(({ id, title, panels }) => ({ id, title, panels: panels.map(panel => ({ ...panel, placement: strip(panel.placement) })) })) };
}

async function capture(dir, name, protectedBook) {
  const file = path.join(fixtures, name + '.librorum');
  const copy = path.join(dir, name + '.librorum');
  fs.copyFileSync(file, copy);
  let db;
  if (protectedBook) {
    const { plain, key } = await crypto.unseal(fs.readFileSync(copy), password);
    try { db = books.openImage(plain); } finally { key.fill(0); plain.fill(0); }
  } else {
    db = books.openBook(copy);
  }
  let workspace;
  try {
    const entry = { ...books.meta(db), protected: protectedBook };
    const terminal = Object.assign(new EventEmitter(), { sessions: new Map(), close() {} });
    workspace = await createWorkspace({
      book: { db, entry: () => entry }, runtimeDir: path.join(dir, name), settings: { root: dir },
      browser: null, send() {}, terminal,
    });
    const book = await snapshotBook(workspace, db);
    return { book, ...(protectedBook ? {} : { tools: await contracts(workspace) }) };
  } finally {
    try { await workspace?.close(); } finally { books.closeBook(db); }
  }
}

async function main() {
  const mode = process.argv[2];
  assert.ok(mode === undefined || mode === '--print', 'Usage: node desktop/dev/structure-baseline.cjs [--print]');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-structure-'));
  try {
    const plain = await capture(dir, 'canvas', false);
    const protectedBook = await capture(dir, 'protected', true);
    const current = {
      testFiles: testDiscovery(),
      tools: plain.tools,
      books: { canvas: plain.book, protected: protectedBook.book },
    };
    if (mode === '--print') {
      process.stdout.write(JSON.stringify(current, null, 2) + '\n');
    } else {
      const expected = JSON.parse(fs.readFileSync(path.join(fixtures, 'baseline.json'), 'utf8'));
      const migration = JSON.parse(fs.readFileSync(path.join(fixtures, 'migration.json'), 'utf8'));
      const wanted = expected.testFiles.map(file => migration.testMoves[file] ?? file);
      assert.deepEqual(current.testFiles, [...wanted, ...(migration.addedTests ?? [])].sort(), 'Source test file discovery changed');
      for (const [audience, changes] of Object.entries(migration.changedTools ?? {})) {
        for (const { before, after } of changes) {
          const index = expected.tools[audience].indexOf(before);
          assert.notEqual(index, -1, 'Expected original descriptor for ' + before);
          assert.equal(before.split(' ')[0], after.split(' ')[0], 'Descriptor update renamed a tool');
          expected.tools[audience][index] = after;
        }
      }
      for (const [audience, names] of Object.entries(migration.removedTools ?? {})) {
        expected.tools[audience] = expected.tools[audience].filter(line => !names.includes(line.split(' ')[0]));
      }
      for (const [audience, additions] of Object.entries(migration.addedTools)) {
        expected.tools[audience] = [...expected.tools[audience], ...additions].sort();
        current.tools[audience].sort();
      }
      Object.assign(expected.tools.voiceAliases, migration.addedVoiceAliases);
      for (const name of migration.removedVoiceAliases ?? []) delete expected.tools.voiceAliases[name];
      assert.deepEqual(current.tools, expected.tools, 'Tool discovery or descriptors changed');
      for (const name of Object.keys(expected.books)) {
        const { revision: _now, ...now } = asBaseline(current.books[name], expected.books[name]);
        const { revision: _then, ...then } = oldPanels(expected.books[name]);
        assert.deepEqual(now, then, 'Saved-book readback changed: ' + name);
      }
      console.log('Structure baseline passed for %d test files, four tool audiences and two saved books.', current.testFiles.length);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
