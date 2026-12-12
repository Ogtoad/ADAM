const { storeDefinition } = require('../widgets/resources.cjs');
// Importing assets from another book. Importing copies: the source book is opened read-only (a
// protected one decrypted into a runtime folder of its own for the import only, with its key
// zeroed at once) and is never changed; it is never switched to.
//
// What can be imported is one registry, KINDS below: each kind lists what a book holds of it,
// says whether the destination already has it, and writes it. A new kind is one more entry.
// Ids that would collide get new ids, and references are rewritten (a page's widgets, a utility's
// contract, the login a contract signs in with, a schedule's utility, a widget's type). An asset
// that depends on another brings it along when the destination lacks it, or says which is missing.
// Importing an asset that is already there (the same name, or the copy made by an earlier import)
// asks: replace it, keep both (a copy with a new name or id), or skip. Secrets are opened with the
// app's vault and sealed again for the destination's wallet; their values are never shown or
// returned. Contracts, utilities, triggers, connections and MCP servers arrive switched off (draft,
// disabled, disconnected): the user approves or connects them in this book again.
//
// Not imported (the dialog says so): the journal, the voice transcript and memory, run logs,
// results and recordings, which are the history of the other book, and its sharing grants.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const bookFile = require('./librorum-file.cjs');
const { BookStore, panelOf } = require('./book-store.cjs');
const { widgetIdOf } = require('../widgets/widget-identity.cjs');
const { wipe } = require('./book-session.cjs');
const N = require('../canvas/blocks/nodes.mjs');
const P = require('../canvas/layout/canvas-places.cjs');

const NOT_IMPORTED = 'Not imported: the journal, the voice transcript and memory, run logs, results, recordings and sharing grants.';
const OFF_AGAIN = 'Contracts, utilities, triggers, connections and MCP servers arrive switched off; approve or connect them here again.';
const named = (message, code, extra = {}) => Object.assign(Error(message), { code, ...extra });
const textOf = (blocks) => (blocks.find((block) => block.runs?.some((run) => run.text))?.runs.map((run) => run.text).join('') ?? '').slice(0, 80);
const fresh = () => crypto.randomUUID();
const array = (value, key) => Array.isArray(value?.[key]) ? value[key] : [];

// A book opened for an import: its rows, documents and kept files.
function handle(db, vault) { return { db, docs: bookFile.documents(db), files: bookFile.files(db), store: new BookStore(db, { readOnly: true }), vault }; }

// Every id used anywhere in a book's document: chapters, pages, blocks of the page (nodes),
// what they hold, widgets.
function documentIds(db) {
  const ids = new Set();
  for (const table of ['chapter', 'book_page', 'node', 'block', 'widget']) for (const row of db.prepare('SELECT id FROM ' + table).all()) ids.add(row.id);
  return ids;
}
// A chapter's pages, nodes and blocks and its widgets, written into a chapter of the destination
// that has nothing yet. Ids taken in the destination are replaced, and what refers to them follows:
// a node's page, a block's node, and a widget's node, whose id is the widget's.
// contents: { pages, nodes, blocks, viewPage }; widgets: the widget rows on its pages.
function writeChapter(src, dst, chapterId, contents, widgets, renames) {
  const taken = documentIds(dst.db);
  const id = (old) => { if (!taken.has(old)) { taken.add(old); return old; } const next = fresh(); taken.add(next); return next; };
  const panelIds = writeWidgets(src, dst, chapterId, widgets, renames, id);
  const pageIds = new Map(contents.pages.map((page) => [page.id, id(page.id)]));
  const nodeIds = new Map(contents.nodes.map((node) => [node.id, node.type === 'widget' ? panelIds.get(node.id) : id(node.id)]));
  const nodes = contents.nodes.filter((node) => nodeIds.get(node.id) && pageIds.has(node.page)).map((node) => ({ ...node, id: nodeIds.get(node.id), page: pageIds.get(node.page) }));
  const blocks = contents.blocks.filter((block) => nodeIds.has(block.node)).map((block) => ({ ...block, id: id(block.id), node: nodeIds.get(block.node) }));
  dst.store.writeRows(chapterId, { pages: contents.pages.map((page) => ({ ...page, id: pageIds.get(page.id) })), nodes, blocks, viewPage: pageIds.get(contents.viewPage) ?? null });
  return blocks.map((block) => block.id);
}
// Widget rows copied into the destination (chapterId: the chapter whose pages they stand on; a
// pinned one is in none). Returns their new ids by their old.
function writeWidgets(src, dst, chapterId, widgets, renames, id) {
  const insertWidget = dst.db.prepare(`INSERT INTO widget (id, kind, chapter_id, position, placement, definition, settings, state, extra)
    VALUES (?,?,?,?,?,?,?,?,?)`);
  const liveStates = (db) => db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'live_entries'").get()
    ? new Map(db.prepare("SELECT entry_id, entry FROM live_entries WHERE source_id = 'workspace.widgets'").all().map(row => [row.entry_id, row.entry]))
    : new Map();
  const live = widgets.length ? liveStates(src.db) : new Map();
  const usedWidgetIds = new Set(widgets.length ? [...liveStates(dst.db).keys(),
    ...dst.store.allPanels().filter(panel => panel.kind === 'widget').map(widgetIdOf)] : []);
  const widgetIds = renames.widgetResources ??= new Map();
  const next = Number(dst.db.prepare('SELECT coalesce(max(position) + 1, 0) AS n FROM widget').get().n);
  const ids = new Map();
  widgets.forEach((row, index) => {
    const placement = JSON.parse(row.placement);
    const onPage = placement?.kind === 'page';
    const settings = rewriteWidget(JSON.parse(row.settings), renames);
    const definition = row.definition && JSON.stringify(rewriteSpec(JSON.parse(row.definition), renames));
    const panelId = id(row.id);
    ids.set(row.id, panelId);
    let extra = row.extra;
    let state = row.state;
    if (row.kind === 'widget') {
      const sourceId = widgetIdOf(panelOf(row));
      if (!widgetIds.has(sourceId)) widgetIds.set(sourceId, usedWidgetIds.has(panelId) ? fresh() : panelId);
      const widgetId = widgetIds.get(sourceId);
      usedWidgetIds.add(widgetId);
      extra = JSON.stringify({ ...(row.extra ? JSON.parse(row.extra) : {}), widgetId });
      state = live.get(sourceId) ?? state;
    }
    const stored = storeDefinition(dst.db, { id: panelId, kind: row.kind, definition, settings: JSON.stringify(settings), extra });
    insertWidget.run(panelId, row.kind, onPage ? chapterId : null, next + index, JSON.stringify(placement), stored.definition, stored.settings, state, extra);
  });
  return ids;
}
// A widget put on the page the destination shows, where there is room clear of the blocks there
// and of the widgets pinned over every page: on the page after it when that one is full, made
// when there is none, as a tool puts one (canvas-places.cjs placeWidget).
function placeOnShowing(dst, panelId) {
  const view = dst.store.view();
  const doc = { pages: [...view.pages], nodes: [...view.nodes], blocks: view.blocks, panels: view.panels };
  doc.pageId = doc.pages.some((item) => item.id === view.chapter.pageId) ? view.chapter.pageId : doc.pages[0]?.id ?? N.newPageId();
  const panel = doc.panels.find((item) => item.id === panelId) ?? { id: panelId, placement: { kind: 'page' } };
  const node = P.placeWidget('import', doc, panel, {}, { pageId: doc.pageId });
  dst.store.writeRows(view.chapter.id, { pages: doc.pages, nodes: doc.nodes, blocks: doc.blocks, viewPage: view.chapter.pageId ?? node.page });
  dst.db.prepare('UPDATE widget SET chapter_id = ? WHERE id = ?').run(view.chapter.id, panelId);
}
// A chapter's pages make way for the widgets the book has pinned over every page, as a document's
// do when one is pinned (canvas-places.cjs makeWayForPinned): what lies under one moves to the
// nearest room on its page, else on to the next page, made when there is none.
function clearOfPinned(dst, chapterId) {
  const panels = dst.store.allPanels();
  if (!P.obstaclesOf({ panels }).length) return;
  const contents = dst.store.contents(chapterId);
  const doc = { pages: contents.pages, nodes: contents.nodes, blocks: contents.blocks, panels };
  if (P.makeWayForPinned(doc).length) dst.store.writeRows(chapterId, { pages: doc.pages, nodes: doc.nodes, blocks: doc.blocks, viewPage: contents.viewPage });
}
const rewriteSpec = (spec, renames) => {
  if (!spec || typeof spec !== 'object') return spec;
  const out = { ...spec };
  if (typeof out.type === 'string' && renames['widget-type']?.has(out.type)) out.type = renames['widget-type'].get(out.type);
  return out;
};
const rewriteWidget = (settings, renames) => settings && typeof settings === 'object' && settings.spec && settings.spec !== true ? { ...settings, spec: rewriteSpec(settings.spec, renames) } : settings;
// What a widget row needs: its type and its libraries.
function widgetNeeds(row) {
  const panel = panelOf(row);
  const spec = panel.config?.spec;
  return [...(typeof spec?.type === 'string' ? [{ kind: 'widget-type', id: spec.type }] : []),
    ...(Array.isArray(spec?.libraries) ? spec.libraries.filter((item) => typeof item === 'string').map((item) => ({ kind: 'widget-library', id: item })) : [])];
}
const widgetsIn = (book, chapterId) => book.store.placementRows().filter((row) => row.chapter_id === chapterId);
const uniqueNeeds = (list) => [...new Map(list.map((need) => [need.kind + '\u0000' + need.id, need])).values()];

// An entry of a JSON document that is a list of records (by key), as a kind.
function listKind({ kind, label, doc, key = 'id', path: at = null, name = (item) => item.name ?? item[key], detail = () => undefined,
  needs = () => [], prepare = (item) => item, singleton = false }) {
  const read = (book) => { const value = book.docs.read(doc); return at ? array(value, at) : Array.isArray(value) ? value : []; };
  const save = (book, items) => {
    if (!at) return book.docs.write(doc, items);
    book.docs.write(doc, { ...(book.docs.read(doc) ?? {}), [at]: items });
  };
  return {
    kind, label, singleton,
    list: (book) => read(book).map((item) => ({ id: String(item[key]), label: String(name(item)).slice(0, 120), detail: detail(item), needs: needs(item) })),
    exists: (book, id) => read(book).some((item) => String(item[key]).toLowerCase() === String(id).toLowerCase()) ? String(id) : null,
    write(src, dst, id, { mode, target, renames }) {
      const item = read(src).find((entry) => String(entry[key]) === id);
      if (!item) throw named('The other book has no ' + label + ' ' + id, 'MISSING_ASSET');
      const items = read(dst);
      let value = prepare(structuredClone(item), { src, dst, renames });
      if (mode === 'replace') {
        // The one here is replaced and keeps its key, so what refers to it here still does.
        const index = items.findIndex((entry) => String(entry[key]).toLowerCase() === String(target).toLowerCase());
        value = { ...value, [key]: items[index][key] };
        items.splice(index, 1, value);
      } else {
        let next = String(value[key]);
        if (mode === 'copy') for (let n = 2; items.some((entry) => String(entry[key]).toLowerCase() === next.toLowerCase()); n++) next = String(item[key]) + (key === 'name' ? ' (' + n + ')' : '-' + n);
        if (next !== String(value[key])) { value = { ...value, [key]: next }; (renames[kind] ??= new Map()).set(id, next); }
        items.push(value);
      }
      save(dst, items);
      return String(value[key]);
    },
  };
}

// The registry. Order is write order: what others depend on comes first.
const KINDS = [
  { ...listKind({ kind: 'secret', label: 'Saved logins and secrets', doc: 'wallet', path: 'credentials', key: 'name',
    detail: (item) => item.kind + (item.origin ? ' · ' + item.origin : '') + (item.username ? ' · ' + item.username : ''),
    // Opened with the app's vault and sealed again for the destination; never part of an answer.
    prepare: (item, { src, dst }) => {
      const reseal = (value) => value === undefined ? undefined : dst.vault.encrypt(src.vault.decrypt(value));
      return { ...item, id: fresh(), secret: reseal(item.secret), ...(item.fields ? { fields: reseal(item.fields) } : {}), updatedAt: new Date().toISOString() };
    } }) },
  { ...listKind({ kind: 'widget-library', label: 'Widget libraries', doc: 'widget-libraries', path: 'libraries', key: 'spec',
    name: (item) => item.name + '@' + item.version, detail: (item) => item.files.length + (item.files.length === 1 ? ' file' : ' files') }),
    list: (book) => array(book.docs.read('widget-libraries'), 'libraries').map((item) => ({ id: item.name + '@' + item.version, label: item.name + '@' + item.version, detail: item.files.length + (item.files.length === 1 ? ' file' : ' files'), needs: [] })),
    exists: (book, id) => array(book.docs.read('widget-libraries'), 'libraries').some((item) => item.name + '@' + item.version === id) ? id : null,
    write(src, dst, id, { mode }) {
      const index = src.docs.read('widget-libraries') ?? { libraries: [], requests: [] };
      const entry = index.libraries.find((item) => item.name + '@' + item.version === id);
      if (!entry) throw named('The other book has no widget library ' + id, 'MISSING_ASSET');
      if (mode === 'copy') throw named('A widget library is pinned by name and version; it can be replaced or skipped, not kept twice', 'NO_COPY');
      const folder = encodeURIComponent(id) + '/';
      const mine = dst.docs.read('widget-libraries') ?? { libraries: [], requests: [] };
      mine.libraries = mine.libraries.filter((item) => item.name + '@' + item.version !== id).concat(structuredClone(entry));
      dst.files.removePrefix('widget-libraries/' + folder);
      for (const file of entry.files) dst.files.write('widget-libraries/' + folder + file.file, src.files.read('widget-libraries/' + folder + file.file));
      dst.docs.write('widget-libraries', mine);
      return id;
    } },
  { kind: 'widget-type', label: 'Widget types',
    list: (book) => Object.entries(book.docs.read('widget-types') ?? {}).map(([name, type]) => ({ id: name, label: name, detail: Object.keys(type?.methods ?? {}).length + ' methods', needs: [] })),
    exists: (book, id) => Object.hasOwn(book.docs.read('widget-types') ?? {}, id) ? id : null,
    write(src, dst, id, { mode, target, renames }) {
      const type = (src.docs.read('widget-types') ?? {})[id];
      if (!type) throw named('The other book has no widget type ' + id, 'MISSING_ASSET');
      const mine = dst.docs.read('widget-types') ?? {};
      let name = mode === 'replace' ? target : id;
      if (mode === 'copy') for (let n = 2; Object.hasOwn(mine, name); n++) name = id + '-' + n;
      if (name !== id) (renames['widget-type'] ??= new Map()).set(id, name);
      dst.docs.write('widget-types', { ...mine, [name]: structuredClone(type) });
      return name;
    } },
  listKind({ kind: 'api-contract', label: 'API contracts', doc: 'apis', path: 'apis', detail: (item) => item.baseUrl,
    needs: (item) => item.auth?.credential ? [{ kind: 'secret', id: item.auth.credential }] : [],
    prepare: (item, { renames }) => ({ ...item, status: 'draft', draftedBy: 'import', updatedAt: new Date().toISOString(),
      ...(item.auth?.credential && renames.secret?.has(item.auth.credential) ? { auth: { ...item.auth, credential: renames.secret.get(item.auth.credential) } } : {}) }) }),
  listKind({ kind: 'utility', label: 'Utilities', doc: 'apis', path: 'programs', detail: (item) => 'uses ' + item.api,
    needs: (item) => [{ kind: 'api-contract', id: item.api }],
    prepare: (item, { renames }) => ({ ...item, status: 'draft', draftedBy: 'import', updatedAt: new Date().toISOString(),
      ...(renames['api-contract']?.has(item.api) ? { api: renames['api-contract'].get(item.api) } : {}) }) }),
  listKind({ kind: 'connection', label: 'Connections', doc: 'connections', detail: (item) => item.kind + (item.url ? ' · ' + item.url : item.path ? ' · ' + item.path : ''),
    name: (item) => item.id, prepare: (item) => ({ ...item, live: false }) }),
  listKind({ kind: 'mcp-server', label: 'MCP servers', doc: 'mcp-servers', path: 'servers', detail: (item) => item.transport,
    needs: (item) => [{ kind: 'secret', id: 'MCP ' + item.name, optional: true }],
    prepare: (item) => ({ ...item, enabled: false }) }),
  listKind({ kind: 'trigger', label: 'Triggers', doc: 'triggers', path: 'triggers', detail: (item) => 'on ' + item.sourceId,
    prepare: (item) => ({ ...item, enabled: false }) }),
  listKind({ kind: 'schedule', label: 'Schedules', doc: 'schedules', name: (item) => item.id,
    detail: (item) => item.cron ?? (item.everyMs ? 'every ' + Math.round(item.everyMs / 60000) + ' min' : item.dueAt),
    needs: (item) => typeof item.command?.program === 'string' ? [{ kind: 'utility', id: item.command.program }] : [],
    prepare: (item, { renames }) => (typeof item.command?.program === 'string' && renames.utility?.has(item.command.program)
      ? { ...item, command: { ...item.command, program: renames.utility.get(item.command.program) } } : item) }),
  { kind: 'settings', label: 'Settings', singleton: true,
    list: (book) => [['workspace-config', 'Workspace settings'], ['models', 'Model routes'], ['permissions', 'Command permissions']]
      .filter(([name]) => book.docs.read(name) !== undefined).map(([id, label]) => ({ id, label, needs: [] })),
    exists: (book, id) => book.docs.read(id) !== undefined ? id : null,
    write(src, dst, id, { mode }) {
      if (mode === 'copy') throw named('A book has one set of ' + id + '; replace it or skip it', 'NO_COPY');
      const value = src.docs.read(id);
      // The endpoint key is a secret of its own (in the wallet); model settings carry none.
      dst.docs.write(id, id === 'models' ? { ...value, providers: { openai: { baseUrl: value.providers?.openai?.baseUrl } } } : value);
      return id;
    } },
  { kind: 'widget', label: 'Single widgets',
    list: (book) => book.store.placementRows().filter(row => row.kind === 'widget')
      .map((row) => ({ id: row.id, label: panelOf(row).config?.title ?? row.id, detail: row.chapter_id ? 'on a page' : 'pinned', needs: widgetNeeds(row) })),
    exists: (book, id) => book.db.prepare('SELECT 1 FROM widget WHERE id = ?').get(id) ? id : null,
    write(src, dst, id, { mode, target, renames }) {
      const row = src.store.placementRows().find(row => row.id === id);
      if (!row) throw named('The other book has no widget ' + id, 'MISSING_ASSET');
      if (mode === 'replace') {
        dst.db.prepare('DELETE FROM widget WHERE id = ?').run(target);
        const chapter = dst.db.prepare('SELECT chapter_id FROM node WHERE id = ?').get(target)?.chapter_id;
        if (chapter) { const contents = dst.store.contents(chapter); dst.store.writeRows(chapter, { ...contents, nodes: contents.nodes.filter((node) => node.id !== target) }); }
      }
      // It goes on the page the reader is at in this book, where there is room (or stays pinned to the workspace).
      const taken = documentIds(dst.db);
      const ids = writeWidgets(src, dst, null, [row], renames, (old) => (taken.has(old) ? fresh() : old));
      const panelId = ids.get(row.id);
      if (JSON.parse(row.placement)?.kind === 'page') placeOnShowing(dst, panelId);
      return panelId;
    } },
  { kind: 'chapter', label: 'Chapters',
    list: (book) => book.store.chapters().map((chapter) => {
      const widgets = widgetsIn(book, chapter.id);
      const blocks = book.store.blocks(chapter.id);
      return { id: chapter.id, label: chapter.title + (textOf(blocks) ? ': ' + textOf(blocks) : ''), detail: chapter.pages + (chapter.pages === 1 ? ' page' : ' pages') + ', ' + widgets.length + (widgets.length === 1 ? ' widget' : ' widgets'), needs: uniqueNeeds(widgets.flatMap(widgetNeeds)) };
    }),
    exists: (book, id) => book.db.prepare('SELECT 1 FROM chapter WHERE id = ?').get(id) ? id : null,
    write(src, dst, id, { mode, target, renames }) {
      const chapter = src.store.chapters().find((item) => item.id === id);
      if (!chapter) throw named('The other book has no chapter ' + id, 'MISSING_ASSET');
      const store = new BookStore(dst.db);
      // A chapter that replaces another stands where that one stood; any other goes last.
      let position = null;
      if (mode === 'replace' && store.chapters().some((item) => item.id === target)) {
        position = dst.db.prepare('SELECT position FROM chapter WHERE id = ?').get(target).position;
        for (const table of ['widget', 'block', 'node', 'book_page']) dst.db.prepare('DELETE FROM ' + table + ' WHERE chapter_id = ?').run(target);
        dst.db.prepare('DELETE FROM chapter WHERE id = ?').run(target);
      }
      const taken = documentIds(dst.db);
      const chapterId = taken.has(id) ? fresh() : id;
      position ??= dst.db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM chapter').get().next;
      dst.db.prepare('INSERT INTO chapter (id, position, title) VALUES (?,?,?)').run(chapterId, position, chapter.title);
      // Its pages, with everything on them; the reader's page comes along.
      writeChapter(src, dst, chapterId, src.store.contents(id), widgetsIn(src, id).filter((row) => JSON.parse(row.placement)?.kind === 'page'), renames);
      // What this book has pinned over every page stands over these pages too: they make way for it.
      clearOfPinned(dst, chapterId);
      // The chapter that was showing was the one replaced: the book shows its replacement.
      if (!dst.db.prepare('SELECT 1 FROM chapter WHERE id = (SELECT chapter_id FROM book)').get()) store.showChapter(chapterId);
      return chapterId;
    } },
];
const KIND = new Map(KINDS.map((kind) => [kind.kind, kind]));

// What a source book holds, by kind, and what of it the destination already has.
// provenance: the destination's "imports" document ({ "<book>|<kind>|<id>": { id } }).
function survey(src, dst, sourceId) {
  const provenance = dst.docs.read('imports') ?? {};
  return KINDS.map((kind) => ({ kind: kind.kind, label: kind.label, items: kind.list(src).map((item) => {
    const earlier = provenance[sourceId + '|' + kind.kind + '|' + item.id];
    const here = (earlier && kind.exists(dst, earlier.id)) || kind.exists(dst, item.id);
    return { ...item, ...(here ? { conflict: { with: here, options: kind.singleton || kind.kind === 'widget-library' ? ['replace', 'skip'] : ['replace', 'copy', 'skip'],
      why: earlier ? 'imported from this book before' : 'this book already has one by that name or id' } } : {}) };
  }) })).filter((group) => group.items.length);
}

// Import the chosen items. items: [{ kind, id, onConflict }]. Dependencies the destination lacks
// are brought along; one that the source lacks too is reported as missing. All or nothing: the
// writes are one transaction.
function apply(src, dst, sourceId, chosen) {
  const found = new Map(survey(src, dst, sourceId).flatMap((group) => group.items.map((item) => [group.kind + '\u0000' + item.id, { ...item, kind: group.kind }])));
  const wanted = new Map();
  const missing = [];
  const broughtAlong = [];
  const want = (kind, id, onConflict, along = false) => {
    const key = kind + '\u0000' + id;
    if (wanted.has(key)) return;
    const item = found.get(key);
    if (!item) {
      if (!KIND.has(kind)) throw named('Unknown kind of asset ' + kind + '. Kinds: ' + KINDS.map((entry) => entry.kind).join(', '), 'UNKNOWN_KIND');
      if (along) { missing.push({ kind, id }); return; }
      throw named('The other book has no ' + kind + ' ' + id + '. Use book.assets to list what it holds.', 'MISSING_ASSET');
    }
    wanted.set(key, { item, onConflict });
    if (along) broughtAlong.push({ kind, id, label: item.label });
    for (const need of item.needs ?? []) {
      if (KIND.get(need.kind).exists(dst, need.id)) continue;
      if (need.optional && !found.has(need.kind + '\u0000' + need.id)) continue;
      want(need.kind, need.id, 'skip', true);
    }
  };
  for (const { kind, id, onConflict } of chosen) want(kind, String(id), onConflict);
  const undecided = [...wanted.values()].filter(({ item, onConflict }) => item.conflict && !onConflict);
  if (undecided.length) throw named('Some of these are already in this book: ' + undecided.map(({ item }) => item.kind + ' “' + item.label + '”').join(', ') +
    '. Say for each whether to replace it, keep both (copy) or skip it (onConflict).', 'CONFLICT', { conflicts: undecided.map(({ item }) => ({ kind: item.kind, id: item.id, label: item.label, options: item.conflict.options })) });
  const renames = {};
  const done = [];
  const provenance = dst.docs.read('imports') ?? {};
  dst.db.exec('BEGIN IMMEDIATE');
  try {
    for (const kind of KINDS) {
      for (const { item, onConflict } of wanted.values()) {
        if (item.kind !== kind.kind) continue;
        if (item.conflict && onConflict === 'skip') { done.push({ kind: item.kind, id: item.id, label: item.label, skipped: true }); continue; }
        const mode = item.conflict ? onConflict : 'new';
        if (!['new', 'replace', 'copy'].includes(mode)) throw named('onConflict must be replace, copy or skip', 'INVALID');
        const id = kind.write(src, dst, item.id, { mode, target: item.conflict?.with, renames });
        if (mode === 'replace' && id !== item.id && kind.kind !== 'settings') (renames[kind.kind] ??= new Map()).set(item.id, id);
        provenance[sourceId + '|' + kind.kind + '|' + item.id] = { id, at: new Date().toISOString() };
        done.push({ kind: item.kind, id: item.id, label: item.label, as: id, ...(mode !== 'new' ? { [mode === 'copy' ? 'copied' : 'replaced']: true } : {}) });
      }
    }
    dst.docs.write('imports', provenance);
    if (done.some((item) => ['chapter', 'widget'].includes(item.kind) && !item.skipped)) dst.db.prepare('UPDATE book SET revision = revision + 1, modified = ?').run(new Date().toISOString());
    dst.db.exec('COMMIT');
  } catch (error) { try { dst.db.exec('ROLLBACK'); } catch {} throw error; }
  return { imported: done.filter((item) => !item.skipped), skipped: done.filter((item) => item.skipped), broughtAlong, missing, note: OFF_AGAIN };
}

// The commands, for books-host.cjs. An import session holds one opened source book; it is closed
// (its runtime folder wiped) when the import is done, cancelled, fails, or after ten minutes.
function createImporter({ host, timeoutMs = 10 * 60_000 }) {
  const sessions = new Map();
  const finish = (id) => {
    const open = sessions.get(id);
    if (!open) return false;
    sessions.delete(id);
    clearTimeout(open.timer);
    try { open.db.close(); } catch {}
    wipe(open.dir);
    return true;
  };
  const destination = () => {
    if (!host.current?.session) throw named('The open book is locked; unlock it to import into it.', 'LOCKED');
    return host.current;
  };
  const sourceEntry = (bookId) => {
    const entry = host.library.entry(bookId);
    if (entry.id === host.entry?.id) throw named('That is the book that is open; choose another book to import from.', 'SAME_BOOK');
    host.library.usable(entry);
    return entry;
  };
  // Open the source into a runtime folder of its own: a copy, so the book itself is never opened
  // for writing; a protected one decrypted with the password, its key zeroed at once.
  async function openSource(entry, password) {
    if (entry.protected && (typeof password !== 'string' || !password)) throw named('The book "' + entry.title + '" is protected: give its password', 'PASSWORD_REQUIRED');
    let plain = null;
    if (entry.protected) {
      const opened = await host.library.unseal(entry, password);   // Wrong password: nothing else is read
      opened.key.fill(0);
      plain = opened.plain;
    }
    const id = 'import-' + crypto.randomBytes(6).toString('hex');
    const dir = host.library.runtime.folder(id);
    const file = path.join(dir, 'source.sqlite');
    try {
      // A protected source is decrypted into the runtime folder only where that is memory-backed;
      // elsewhere (Windows) it is read in memory (book-session.cjs).
      let db;
      if (plain && host.library.inMemory) { db = bookFile.openImage(plain, { appVersion: host.appVersion, label: 'The book "' + entry.title + '"' }); plain.fill(0); }
      else {
        if (plain) { fs.writeFileSync(file, plain, { mode: 0o600 }); plain.fill(0); }
        else fs.copyFileSync(entry.file, file);
        db = bookFile.openBook(file, { appVersion: host.appVersion });
      }
      const sourceId = bookFile.meta(db).id;
      const open = { id, dir, db, entry, sourceId, timer: setTimeout(() => finish(id), timeoutMs) };
      open.timer.unref?.();
      sessions.set(id, open);
      return open;
    } catch (error) { plain?.fill(0); wipe(dir); throw error; }
  }
  const view = (open, dst) => ({ importId: open.id, book: { bookId: open.entry.id, title: open.entry.title, protected: Boolean(open.entry.protected) },
    kinds: survey(handle(open.db, host.vault), handle(dst.db, host.vault), open.sourceId), notImported: NOT_IMPORTED, note: OFF_AGAIN });
  return {
    sessions,
    finish,
    // The open book is being locked, switched or closed: no decrypted source outlives that.
    end() { for (const id of [...sessions.keys()]) finish(id); },
    async plan(name, args) {
      if (name === 'book.sources') return { result: { books: host.library.list(host.entry?.id).filter((item) => item.id !== host.entry?.id).map((item) => host.view(item)) } };
      if (name === 'book.importCancel') return { result: { cancelled: finish(args.importId) } };
      const dst = destination();
      if (name === 'book.assets') {
        const open = await openSource(sourceEntry(args.bookId), args.password);
        try { return { result: view(open, dst) }; }
        catch (error) { finish(open.id); throw error; }
      }
      // book.import: from an import session the user opened, or straight from an unprotected book.
      if (!Array.isArray(args.items) || !args.items.length) throw named('book.import: list the items to import ({ kind, id, onConflict }); book.assets lists them', 'INVALID');
      const open = args.importId ? sessions.get(args.importId) : await openSource(sourceEntry(args.bookId), undefined);
      if (!open) throw named('That import has ended (it was finished, cancelled or timed out); open the other book again.', 'IMPORT_ENDED');
      // Checked against the open book now (dependencies, conflicts), so the answer says what
      // will happen; written with the workspace closed for a moment, so every part of it reads
      // the new state when it reopens.
      // The check runs on a copy of the open book held in memory, so a protected book's contents
      // are not written to a scratch file anywhere.
      let check;
      try {
        const image = bookFile.imageOf(dst.db);
        const scratch = bookFile.openImage(image, { appVersion: host.appVersion });
        image.fill(0);
        try { check = apply(handle(open.db, host.vault), handle(scratch, host.vault), open.sourceId, args.items); }
        finally { scratch.close(); }
      } catch (error) { finish(open.id); throw error; }
      const run = async () => {
        try {
          const session = await host.stopCurrent({ reason: 'Assets are being imported from "' + open.entry.title + '".', keepSession: true });
          let result;
          try {
            const db = session.openDatabase({ appVersion: host.appVersion });
            try { result = apply(handle(open.db, host.vault), handle(db, host.vault), open.sourceId, args.items); }
            finally { session.closeDatabase(db); }
          } finally {
            await host.startSession(session);
            // The import was written with the database closed: a protected book seals it now
            // rather than at its next change.
            if (session.sealed) await session.sealNow().catch(() => {});
            await host.switched();
          }
          // The window has reloaded on the book: it is told there what came in.
          host.tell('Imported ' + result.imported.length + (result.imported.length === 1 ? ' item' : ' items') + ' from “' + open.entry.title + '”' +
            (result.broughtAlong.length ? ', with ' + result.broughtAlong.length + ' it needed' : '') +
            (result.missing.length ? '; missing in that book too: ' + result.missing.map((item) => item.id).join(', ') : '') + '. ' + result.note);
          return { from: { bookId: open.entry.id, title: open.entry.title }, ...result };
        } finally { finish(open.id); }
      };
      return { result: { from: { bookId: open.entry.id, title: open.entry.title }, ...check }, after: run };
    },
  };
}

module.exports = { KINDS, survey, apply, createImporter, handle, NOT_IMPORTED };
