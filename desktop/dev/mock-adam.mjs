// Browser stand-in for preload.cjs: fakes window.adam so the renderer runs under Vite.
const id = () => crypto.randomUUID();
const run = (text, marks = [], color) => ({ text, marks, ...(color && { color }) });
const block = (kind, runs, align = 'left') => ({ id: id(), kind, align, runs: Array.isArray(runs) ? runs : [run(runs)] });
const paragraph = (runs, align) => block('paragraph', runs, align);

const pageA = id();
const pageB = id();
let model = {
  id: 'workspace',
  revision: 1,
  pageId: pageA,
  pages: [
    { id: pageA, blocks: [
      block('heading1', 'Working notes for the adam'),
      { ...paragraph('A paged, white-on-black rich-text canvas with live panels beside the writing. This copy runs under Vite with a mocked Electron bridge, so every host command answers with sample data and nothing you type leaves the browser.'), id: 'block.intro' },
      paragraph([run('Marks: '), run('bold', ['bold']), run(', '), run('italic', ['italic']), run(', '), run('underline', ['underline']), run(', '), run('canvas.measure', ['code']), run(' and a '), { text: 'link to the spec', marks: [], link: 'https://example.com/spec' }, run('. Numerals set old-style: 1,024 revisions since 2019.')]),
      block('heading2', 'What the layout engine does'),
      paragraph([run('Colour: '), run('red', [], 'red'), run(', '), run('orange', [], 'orange'), run(', '), run('green', ['bold'], 'green'), run(', '), run('blue', ['italic'], 'blue'), run(', '), run('purple', [], 'purple'), run(' and a '), run('muted aside', [], 'grey'), run('. Select text and right-click for the swatches.')]),
      paragraph('Blocks flow into three columns by measured height. When a page fills, writing continues on the next page with its marks and alignment intact, and a split block keeps its identity through its continuations.'),
      block('listItem', 'Panels declare a preferred share of the width and a ratio.'),
      block('listItem', 'A pinned panel reserves space across page turns.'),
      block('listItem', 'The voice card stays centred and the text wraps around it.'),
      paragraph('Earlier pages stay readable and navigable from the strip in the footer, where a faint underline marks running work and a dot marks something newly finished.'),
      block('heading2', 'Alignment'),
      paragraph('Centred lines are for short interjections.', 'center'),
      paragraph('And a right-aligned signature line.', 'right'),
      paragraph('The orchestrator can edit another block while you type; conflicting edits are resolved by document revision rather than by who was last. Long words such as Donaudampfschifffahrtsgesellschaftskapitän hyphenate instead of overflowing the column.'),
      paragraph(''),
    ] },
    { id: pageB, blocks: [
      paragraph([run('Second page', ['bold'])]),
      paragraph('Use the page strip in the footer to move between pages.'),
    ] },
  ],
  panels: [
    { id: 'panel.processes', kind: 'source', placement: { kind: 'workspace', column: 1, top: 0 },
      config: { sourceId: 'workspace.processes', title: 'Processes', fields: ['label', 'runState', 'cleanup'] } },
    { id: 'panel.news', kind: 'source', placement: { kind: 'page', pageId: pageA, column: 4, top: .3 },
      config: { sourceId: 'news.feed', title: 'News', fields: ['title', 'publishedAt'] } },
    // Page two: the shared widget classes in use, inline and inside an html frame, and a browser panel.
    { id: 'panel.widget.classes', kind: 'widget', placement: { kind: 'page', pageId: pageB, column: 4, top: 0 },
      config: { title: 'Shared classes', spec: { elements: [
        { kind: 'text', text: 'Weekly review', class: 'h-title' },
        { kind: 'text', text: 'Three things moved this week; one is waiting on you.', class: 'h-text' },
        { kind: 'list', label: 'Sections', items: [{ id: 'a', label: 'Overview' }, { id: 'b', label: 'Open questions', class: 'is-active' }, { id: 'c', label: 'Follow-ups', indent: 1 }] },
        { kind: 'html', height: 230, html: '<div class="h-stack"><p class="h-label">Status</p>'
          + '<div class="h-row"><span class="h-chip">draft</span><span class="h-ok">Tests pass</span><span class="h-warn">Review due</span><span class="h-bad">Build failed</span></div>'
          + '<div class="h-card h-stack-tight"><p class="h-heading">Release 4.2</p><p class="h-small h-quiet">Cut on Thursday · <span class="h-mono">a1b2c3d</span></p></div>'
          + '<div class="h-between h-divider"><span class="h-faint">2 of 5 done</span><span class="h-row"><button class="h-button">Later</button><button class="h-button-primary">Ship</button></span></div>'
          + '<p class="h-text">Read <a class="h-link">the notes</a> first.</p></div>' },
      ] } } },
    { id: 'panel.browser.sample', kind: 'browser', placement: { kind: 'page', pageId: pageB, column: 3, top: 0 }, config: { url: 'https://example.com/' } },
    { id: 'panel.widget.sample', kind: 'widget', placement: { kind: 'page', pageId: pageA, column: 3, top: .05 },
      config: { title: 'Release plan', spec: { elements: [
        { kind: 'text', key: 'intro', text: 'The voice agent asked which plan to take for the release notes.' },
        { kind: 'choice', key: 'plan', label: 'Plan', options: [{ id: 'short', label: 'Short summary' }, { id: 'full', label: 'Full changelog' }], value: 'short' },
        { kind: 'checklist', key: 'steps', label: 'Steps', items: [{ id: 'collect', label: 'Collect merged PRs', done: true }, { id: 'draft', label: 'Draft the notes' }, { id: 'review', label: 'Review with the team' }] },
        { kind: 'field', key: 'audience', label: 'Audience', placeholder: 'e.g. customers' },
        { kind: 'progress', key: 'drafting', value: .35, label: 'Drafting' },
        { kind: 'table', key: 'jobs', columns: ['Running job', 'State'], bind: { sourceId: 'workspace.processes', fields: ['label', 'runState'], where: [{ field: 'runState', equals: 'running' }] } },
        { kind: 'html', height: 70, html: '<svg viewBox="0 0 200 40" width="200" height="40"><polyline fill="none" stroke="#f4f4f2" stroke-width="2" points="0,30 30,20 60,28 90,10 120,18 150,6 180,14 200,8"/></svg>' },
        { kind: 'actions', buttons: [{ id: 'go', label: 'Go ahead', primary: true }, { id: 'later', label: 'Later' }] },
      ] } } },
  ],
};

// Books and chapters: model is the chapter showing; the others wait here with their pages. In the
// app each book is a whole workspace in a file of its own and the window reloads when another
// opens; this preview swaps the document in place, which is enough to design the menus.
const appendix = id();
const library = [
  { bookId: 'book.notes', title: 'Working notes', protected: false, file: '~/.config/Adam/libraries/project/book.notes.librorum', inLibrary: true, chapterId: 'chapter.notes', chapters: [
    { id: 'chapter.notes', title: 'Notes' },
    { id: 'chapter.appendix', title: 'Appendix', pageId: appendix, panels: [], pages: [{ id: appendix, blocks: [block('heading1', 'Appendix'), paragraph('Pages of another chapter. The button before the page numbers turns between chapters.'), block('math', 'e^{i\\pi} + 1 = 0', 'center')] }] },
  ] },
  { bookId: 'book.journal', title: 'Journal', protected: true, locked: true, password: 'adam', file: '~/Documents/Journal.librorum', inLibrary: false, chapterId: null, chapters: [] },
];
let bookIndex = 0;
const openBook = () => library[bookIndex];
const view = () => {
  const book = openBook();
  if (book.locked) return { id: 'workspace', revision: model.revision, pageId: 'locked', pages: [{ id: 'locked', blocks: [paragraph('')] }], panels: [], bookId: book.bookId, chapterId: null,
    book: { id: book.bookId, title: book.title, protected: true }, chapters: [], locked: { bookId: book.bookId, title: book.title } };
  return { ...structuredClone(model), bookId: book.bookId, chapterId: book.chapterId, book: { id: book.bookId, title: book.title, protected: book.protected },
    chapters: book.chapters.map((chapter, index) => ({ id: chapter.id, title: chapter.title, number: index + 1, current: chapter.id === book.chapterId,
      pages: chapter.id === book.chapterId ? model.pages.length : chapter.pages.length })) };
};
// Put the chapter showing away and bring another (or another book's) in.
function showChapter(book, chapterId) {
  const current = openBook();
  const away = current.chapters.find(chapter => chapter.id === current.chapterId);
  if (away && !current.locked) Object.assign(away, { pages: model.pages, pageId: model.pageId, panels: model.panels });
  bookIndex = library.indexOf(book);
  book.chapterId = chapterId;
  const next = book.chapters.find(chapter => chapter.id === chapterId);
  if (next) model = { ...model, pages: next.pages, pageId: next.pageId, panels: next.panels };
  model.revision++;
  setTimeout(() => emit({ type: 'canvas.updated', payload: { revision: model.revision } }), 0);
  return { revision: model.revision };
}
const newChapter = (title) => { const pageId = id(); return { id: id(), title, pageId, panels: [], pages: [{ id: pageId, blocks: [paragraph('')] }] }; };

const sources = [
  { id: 'workspace.processes', label: 'Processes', fields: ['label', 'runState', 'cleanup'] },
  { id: 'news.feed', label: 'News', fields: ['title', 'publishedAt'] },
  { id: 'mail.inbox', label: 'Mail', fields: ['subject', 'from'] },
];
const entries = {
  'workspace.widgets': [
    { id: 'panel.widget.sample', kind: 'widget', title: 'Release plan', values: { plan: 'short', steps: ['collect'], audience: '' },
      status: '', progress: {}, rows: {}, text: {}, responses: [], updatedAt: new Date().toISOString() },
  ],
  'workspace.processes': [
    { id: 'run-1', runId: 'run-1', label: 'Summarise release notes', runState: 'running' },
    { id: 'run-2', runId: 'run-2', label: 'Index workspace', runState: 'done' },
    { id: 'run-3', runId: 'run-3', label: 'Dev server', runState: 'idle', cleanup: 'clean' },
  ],
  'news.feed': [
    { id: 'n1', title: 'Vite 8 released', publishedAt: '2026-11-28' },
    { id: 'n2', title: 'Electron 43 ships', publishedAt: '2026-11-25' },
    { id: 'n3', title: 'Design tokens, revisited', publishedAt: '2026-11-21' },
  ],
  'mail.inbox': [
    { id: 'm1', subject: 'Design review Thursday', from: 'team' },
  ],
};

const configDefaults = { columns: 4, font: 'serif', headingFont: 'serif', fontSize: 16, lineHeight: 1.58, paragraphSpacing: .78, headingScale: 1, justify: false, hyphenate: true,
  pageWidth: 100, pageMargin: 1, columnGap: 1, columnPadding: 0, ctrlScrollAdjusts: 'size', theme: '1930s', density: 'regular' };
// Themes: the built-in files under renderer/themes/ (listed here; the host reads the folder), and any
// a test kept with theme.save. ?theme=<name> in the URL starts with that theme.
const builtInThemes = ['dark', '1930s', 'plain'];
const keptThemes = new Map();
const pendingThemes = new Map();   // offered through theme.save, waiting for the user in Settings
const themeText = async name => keptThemes.get(name) ?? fetch(new URL('../renderer/themes/' + name + '.css', import.meta.url), { headers: { accept: 'text/css' } })
  .then(response => { if (!response.ok) throw Error('No theme ' + name); return response.text(); });
let workspaceConfig = { ...configDefaults };
// The canvas and workspace config are kept in sessionStorage, so a reload shows what was saved
// (as the real host does); ?fresh in the URL, or __mockAdam.forget(), starts over.
const STORE = 'adam-mock-state';
try {
  if (new URLSearchParams(location.search).has('fresh')) sessionStorage.removeItem(STORE);
  const kept = JSON.parse(sessionStorage.getItem(STORE) ?? 'null');
  if (kept?.model) model = kept.model;
  if (kept?.config) workspaceConfig = { ...configDefaults, ...kept.config };
} catch {}
{ const wanted = new URLSearchParams(location.search).get('theme'); if (wanted) workspaceConfig.theme = wanted; }
const keep = () => { try { sessionStorage.setItem(STORE, JSON.stringify({ model, config: workspaceConfig })); } catch {} };
let voiceSettings = { greetingEnabled: true };
const mockWalletOptions = { saveLogins: false };
const mockWallet = [
  { id: 'c1', name: 'GitHub token', kind: 'token', allow: ['api:github', 'browser:https://github.com'], hasSecret: true, updatedAt: '2026-11-28T10:00:00Z' },
  { id: 'c2', name: 'Intranet', kind: 'login', username: 'ada', allow: ['browser:https://intra.example'], hasSecret: true, updatedAt: '2026-11-27T09:00:00Z' },
];
let mockApis = {
  apis: [{ id: 'github', name: 'GitHub', baseUrl: 'https://api.github.com', auth: { type: 'bearer', credential: 'GitHub token' }, status: 'draft',
    endpoints: [{ id: 'issues', method: 'GET', path: '/repos/{owner}/{repo}/issues', query: ['state', 'per_page'], description: 'List issues' },
      { id: 'comment', method: 'POST', path: '/repos/{owner}/{repo}/issues/{number}/comments', query: [] }] }],
  programs: [{ id: 'open-issues', name: 'Open issues', api: 'github', call: 'issues', params: { owner: 'you', repo: 'project', state: 'open' },
    steps: [{ call: 'issues', as: 'issues' }], inputs: [], permissions: { api: 'github', credential: 'GitHub token', methods: ['GET'], changesData: false },
    publish: { items: '', key: 'number', fields: ['title', 'state'] }, schedule: { cron: '*/15 * * * *' }, status: 'draft' },
  { id: 'add-comment', name: 'Comment on an issue', description: 'Adds a comment to an issue.', api: 'github', steps: [{ call: 'comment', as: 'comment' }],
    inputs: [{ name: 'number', type: 'number', required: true }, { name: 'text', type: 'string', required: true }],
    permissions: { api: 'github', credential: 'GitHub token', methods: ['POST'], changesData: true }, status: 'draft' }],
};
const mockTriggers = [{ id: 'urgent-mail', name: 'Urgent mail', sourceId: 'workspace.inbox', on: ['add'], where: [{ field: 'subject', contains: 'urgent' }],
  instruction: 'Summarise the message on the canvas and highlight it.', enabled: false }];
const mockNotes = Object.assign([{ id: 'n1', text: 'The user is Ada and prefers short answers.' }, { id: 'n2', text: 'Release notes are due on Friday; the outline is on page 2.' }], { turns: 46 });
const mockConnections = [
  { id: 'news', kind: 'feed', url: 'https://example.com/feed.xml', live: true, status: 'connected', sourceId: 'workspace.news' },
  { id: 'inbox', kind: 'maildir', path: '/home/you/Mail/inbox', live: true, status: 'failed', error: 'Give an absolute Maildir path with cur and new folders' },
  { id: 'releases', kind: 'feed', url: 'https://example.com/releases.atom', live: false, status: 'disconnected' },
];
const mockPermissions = { voice: 'ask', worker: 'allow' };
const mockProcesses = new Map();
function mockRun(proc) {
  const lines = ['\x1b[2m> vitest run\x1b[0m', ' \x1b[32m✓\x1b[0m layout.test.mjs (12)', ' \x1b[32m✓\x1b[0m projection.test.mjs (4)', ' \x1b[31m✗\x1b[0m voice.test.mjs (1 failed)', 'Tests  1 failed | 16 passed'];
  proc.timer = setInterval(() => {
    proc.output += lines.shift() + '\r\n';
    if (!lines.length) { clearInterval(proc.timer); proc.state = 'failed'; proc.exitCode = 1; }
    emit({ type: 'shell.changed', payload: { processId: proc.processId } });
  }, 500);
}
const agentNotes = [];
const listeners = new Set();
const emit = event => {
  if (event.type === 'sources.changed') {
    if (event.payload?.sourceId) frameSubscriptions(event.payload.sourceId);
    else for (const sourceId of Object.keys(entries)) frameSubscriptions(sourceId);
  }
  for (const fn of listeners) fn(event);
};
const sessions = new Map();
let agentRuns = entries['workspace.processes'].map(r => ({ ...r, status: r.runState }));

const mockContext = [{ id: 'c-old', path: '/home/user/old-plan.md', kind: 'file', size: 900, added: '2026-11-20T09:00:00Z', addedBy: 'user', missing: true }];
const handlers = {
  'canvas.read': () => view(),
  'chapter.open': ({ chapterId }) => showChapter(openBook(), chapterId),
  'chapter.create': ({ title }) => { const chapter = newChapter(title); openBook().chapters.push(chapter); return { chapterId: chapter.id, ...showChapter(openBook(), chapter.id) }; },
  'chapter.rename': ({ chapterId, title }) => { openBook().chapters.find(chapter => chapter.id === chapterId).title = title; return showChapter(openBook(), chapterId); },
  // Reorder chapters, delete one (never the last), delete a book (never the only one; a protected
  // one with its password), as the host does; the preview checks the revision when given one.
  'chapter.move': ({ chapterId, position, baseRevision }) => {
    if (baseRevision !== undefined && baseRevision !== model.revision) throw Error('Revision conflict. Reload current canvas.');
    const list = openBook().chapters;
    const chapter = list.find(item => item.id === chapterId);
    list.splice(list.indexOf(chapter), 1);
    list.splice(Math.max(0, Math.min(position - 1, list.length)), 0, chapter);
    return { chapterId, title: chapter.title, number: list.indexOf(chapter) + 1, ...showChapter(openBook(), openBook().chapterId) };
  },
  'chapter.delete': ({ chapterId }) => {
    const book = openBook();
    if (book.chapters.length < 2) throw Error('The book has only this chapter; a book keeps at least one. Add another chapter first.');
    const index = book.chapters.findIndex(item => item.id === chapterId);
    const [chapter] = book.chapters.splice(index, 1);
    const pages = chapter.id === book.chapterId ? model.pages.length : chapter.pages.length;
    const widgets = (chapter.id === book.chapterId ? model.panels.filter(panel => panel.placement.kind === 'page') : chapter.panels ?? []).map(panel => panel.id);
    if (chapter.id === book.chapterId) {
      model.panels = model.panels.filter(panel => panel.placement.kind !== 'page');
      book.chapterId = null;
      const next = book.chapters[Math.min(index, book.chapters.length - 1)];
      return { chapterId, title: chapter.title, pages, widgets, stopped: [], ...showChapter(book, next.id) };
    }
    return { chapterId, title: chapter.title, pages, widgets, stopped: [], ...showChapter(book, book.chapterId) };
  },
  'book.delete': ({ bookId, password }) => {
    const book = library.find(item => item.bookId === bookId);
    const others = library.filter(item => item !== book);
    if (!others.length) throw Error('"' + book.title + '" is the only book; a book cannot be deleted while it is the only one. Make or open another book first.');
    if (book.protected && password !== book.password) throw Error(password ? 'Wrong password' : '"' + book.title + '" is protected: give its password to delete it');
    if (book === openBook()) { const next = others.find(item => !item.locked) ?? others[0]; showChapter(next, next.chapterId); }
    const showing = openBook();
    library.splice(library.indexOf(book), 1);
    bookIndex = library.indexOf(showing);
    return { bookId, title: book.title, file: book.file, fileDeleted: book.inLibrary !== false };
  },
  'page.move': ({ pageId, chapterId, position }) => {
    if (!chapterId) {
      const page = model.pages.find(item => item.id === pageId);
      model.pages = model.pages.filter(item => item !== page);
      model.pages.splice(Math.max(0, Math.min(position - 1, model.pages.length)), 0, page);
      return { pageId, number: model.pages.indexOf(page) + 1, ...showChapter(openBook(), openBook().chapterId) };
    }
    const target = openBook().chapters.find(chapter => chapter.id === chapterId);
    const page = model.pages.find(item => item.id === pageId);
    if (model.pages.length === 1) model.pages.push({ id: id(), blocks: [paragraph('')] });
    model.pages = model.pages.filter(item => item !== page);
    if (model.pageId === pageId) model.pageId = model.pages[0].id;
    target.pages.push(page);
    return { pageId, chapterId, number: target.pages.length, ...showChapter(openBook(), openBook().chapterId) };
  },
  'book.list': () => ({ books: library.map((book, index) => ({ bookId: book.bookId, title: book.title, protected: book.protected, current: index === bookIndex,
    file: book.file ?? '~/.config/Adam/libraries/project/' + book.bookId + '.librorum', inLibrary: book.inLibrary !== false, lastOpened: book.lastOpened ?? null })) }),
  'book.open': ({ bookId }) => { const book = library.find(item => item.bookId === bookId); return showChapter(book, book.chapterId); },
  'book.create': ({ title }) => { const chapter = newChapter('Chapter 1'); const book = { bookId: id(), title, protected: false, chapterId: chapter.id, chapters: [chapter] }; library.push(book); return showChapter(book, chapter.id); },
  'book.rename': ({ title }) => { openBook().title = title; return showChapter(openBook(), openBook().chapterId); },
  'book.unlock': ({ bookId, password }) => {
    const book = library.find(item => item.bookId === bookId);
    if (password !== book.password) throw Error('Wrong password');
    if (book.chapters.length) { book.locked = false; return showChapter(book, book.chapterId); }
    const chapter = newChapter('Entries');
    chapter.pages[0].blocks = [block('heading1', 'Unlocked'), paragraph('In this preview the password is “adam”.')];
    Object.assign(book, { locked: false, chapters: [chapter] });
    return showChapter(book, chapter.id);
  },
  'book.setPassword': ({ password, current }) => { const book = openBook(); if (book.protected && current !== book.password) throw Error('Wrong password'); Object.assign(book, { protected: true, password }); return showChapter(book, book.chapterId); },
  'book.removePassword': ({ current }) => { const book = openBook(); if (current !== book.password) throw Error('Wrong password'); book.protected = false; return showChapter(book, book.chapterId); },
  'book.lock': () => { const book = openBook(); showChapter(book, book.chapterId); book.locked = true; return { locked: true }; },
  'book.openFile': () => ({ cancelled: true }),
  'book.saveCopy': () => ({ saved: '~/Documents/' + openBook().title + '.librorum', protected: openBook().protected }),
  'book.sources': () => ({ books: library.filter((book) => book !== openBook()).map((book) => ({ bookId: book.bookId, title: book.title, protected: book.protected, current: false })) }),
  'book.assets': ({ bookId, password }) => {
    const book = library.find((item) => item.bookId === bookId);
    if (book.protected && password !== book.password) throw Error('Wrong password');
    return { importId: 'import-preview', book: { bookId, title: book.title, protected: book.protected },
      kinds: [{ kind: 'chapter', label: 'Chapters', items: book.chapters.map((chapter) => ({ id: chapter.id, label: chapter.title, detail: (chapter.pages?.length ?? 1) + ' pages' })) },
        { kind: 'secret', label: 'Saved logins and secrets', items: [{ id: 'Tracker login', label: 'Tracker login', detail: 'login · https://tracker.example', conflict: { with: 'Tracker login', options: ['replace', 'copy', 'skip'], why: 'this book already has one by that name or id' } }] },
        { kind: 'settings', label: 'Settings', items: [{ id: 'workspace-config', label: 'Workspace settings' }] }],
      notImported: 'Not imported: the journal, the voice transcript and memory, run logs, results, recordings and sharing grants.',
      note: 'Contracts, utilities, triggers, connections and MCP servers arrive switched off; approve or connect them here again.' };
  },
  'book.import': ({ items }) => ({ imported: items, skipped: [], broughtAlong: [], missing: [] }),
  'book.importCancel': () => ({ cancelled: true }),
  'document.export': ({ what, format }) => ({ saved: '~/Documents/' + openBook().title + ' (' + what + ').' + { markdown: 'md', html: 'html', pdf: 'pdf' }[format], format, what }),
  'canvas.save': ({ baseRevision, canvas }) => {
    if (baseRevision !== model.revision || openBook().locked || (canvas.chapterId && canvas.chapterId !== openBook().chapterId)) throw Error('Revision conflict. Reload current canvas.');
    const { book, chapters, bookId, chapterId, locked, ...doc } = canvas;
    model = structuredClone({ ...doc, revision: baseRevision + 1 });
    keep();
    return view();
  },
  'canvas.measure': (layout) => { window.__mockAdam.geometry = layout; return { authority: layout.revision === model.revision, revision: layout.revision }; },
  'canvas.geometry': () => ({ viewId: 'primary', revision: model.revision, measured: false }),
  'sources.list': () => sources,
  'sources.snapshot': ({ sourceId }) => { window.__mockAdam.snapshots++; return { entries: entries[sourceId] ?? [], cursor: 1, status: { state: 'ready' } }; },
  'sources.action': () => ({ title: 'Sample', body: 'Mock content' }),
  'content.read': () => ({ title: 'Sample', body: 'Mock content' }),
  'changes.search': () => [],
  'workspace.open': () => ({}),
  'agent.status': ({ runId } = {}) => runId ? agentRuns.find(r => r.runId === runId) : { runs: agentRuns },
  'agent.dispatch': ({ prompt }) => {
    const r = { id: id(), runId: id(), label: prompt ?? 'Run', runState: 'running', status: 'running' };
    agentRuns.push(r); entries['workspace.processes'].push(r);
    setTimeout(() => emit({ type: 'sources.changed' }), 50);
    return r;
  },
  'terminal.open': () => { const sessionId = id(); sessions.set(sessionId, ''); return { sessionId }; },
  'terminal.read': ({ sessionId }) => ({ data: sessions.get(sessionId) ?? '$ mock shell\r\n', cursor: 0 }),
  'terminal.write': () => ({}),
  'terminal.resize': () => ({}),
  'terminal.stop': ({ sessionId }) => { sessions.delete(sessionId); return {}; },
  'browser.open': () => ({ viewId: id() }),
  'browser.bounds': () => ({}),
  'browser.close': () => ({}),
  'browser.devtools': () => ({}),
  'voice.status': () => ({ published: true }),
  'sessions.hosts': () => ({ hosts: [] }),
  'voice.dispatch': ({ assignment }) => {
    const dispatchId = 'voice-tool-' + id();
    setTimeout(() => agentNotes.push('ADAM_RESULT ' + JSON.stringify({ dispatchId, output: 'Mock result for: ' + assignment })), 800);
    return { dispatchId, state: 'running' };
  },
  'widget.create': ({ title, spec, column = 1, top = 0, panelId }) => {
    const pid = panelId || 'panel.widget.' + id();
    model.panels.push({ id: pid, kind: 'widget', config: { title, spec }, placement: { kind: 'page', pageId: model.pageId, column, top } });
    const values = Object.fromEntries(spec.elements.filter(e => e.key && ['field', 'select', 'choice', 'checklist'].includes(e.kind))
      .map(e => [e.key, e.kind === 'checklist' ? e.items.filter(i => i.done).map(i => i.id) : e.value ?? (e.kind === 'field' ? '' : null)]));
    entries['workspace.widgets'].push({ id: pid, kind: 'widget', title, values, status: '', progress: {}, rows: {}, text: {}, responses: [], updatedAt: new Date().toISOString() });
    model.revision++;
    setTimeout(() => { emit({ type: 'canvas.updated', payload: { revision: model.revision } }); emit({ type: 'sources.changed', payload: { sourceId: 'workspace.widgets' } }); }, 0);
    return { panelId: pid, pageId: model.pageId };
  },
  'widget.set': ({ panelId, values, progress, rows, text, status }) => {
    const entry = entries['workspace.widgets'].find(e => e.id === panelId);
    if (!entry) throw Error('Unknown widget');
    if (values) entry.values = { ...entry.values, ...values };
    if (progress) entry.progress = { ...entry.progress, ...progress };
    if (rows) entry.rows = { ...entry.rows, ...rows };
    if (text) entry.text = { ...entry.text, ...text };
    if (status !== undefined) entry.status = status;
    entry.updatedAt = new Date().toISOString();
    setTimeout(() => emit({ type: 'sources.changed', payload: { sourceId: 'workspace.widgets' } }), 0);
    return { panelId, updatedAt: entry.updatedAt };
  },
  'widget.replace': ({ panelId, title, spec }) => {
    const panel = model.panels.find(p => p.id === panelId);
    if (!panel) throw Error('Unknown widget');
    if (title !== undefined) panel.config.title = title;
    if (spec) panel.config.spec = spec;
    model.revision++;
    setTimeout(() => emit({ type: 'canvas.updated', payload: { revision: model.revision } }), 0);
    return { panelId };
  },
  'widget.read': ({ panelId }) => ({ ...model.panels.find(p => p.id === panelId)?.config, ...entries['workspace.widgets'].find(e => e.id === panelId) }),
  'widget.list': () => model.panels.filter(p => p.kind === 'widget').map(p => ({ ...p.config, ...entries['workspace.widgets'].find(e => e.id === p.id) })),
  'widget.close': ({ panelId }) => {
    model.panels = model.panels.filter(p => p.id !== panelId);
    entries['workspace.widgets'] = entries['workspace.widgets'].filter(e => e.id !== panelId);
    model.revision++;
    setTimeout(() => emit({ type: 'canvas.updated', payload: { revision: model.revision } }), 0);
    return { closed: panelId };
  },
  'widget.await': ({ panelId, since, timeoutMs = 20000 }) => new Promise(resolve => {
    const find = () => entries['workspace.widgets'].filter(e => !panelId || e.id === panelId)
      .flatMap(e => (e.responses ?? []).map(r => ({ panelId: e.id, ...r })))
      .filter(r => !since || Date.parse(r.at) >= Date.parse(since)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
    const first = find();
    if (first) return resolve({ response: first, timedOut: false });
    const started = Date.now();
    const timer = setInterval(() => {
      const next = find();
      if (next) { clearInterval(timer); resolve({ response: next, timedOut: false }); }
      else if (Date.now() - started > timeoutMs) { clearInterval(timer); resolve({ response: null, timedOut: true }); }
    }, 100);
  }),
  'widget.respond': ({ panelId, action, values }) => {
    const entry = entries['workspace.widgets'].find(e => e.id === panelId);
    const panel = model.panels.find(p => p.id === panelId);
    if (!entry || !panel) throw Error('Unknown widget');
    entry.values = { ...entry.values, ...values };
    if (action !== 'change') {
      entry.responses = [...(entry.responses ?? []), { action, values: entry.values, at: new Date().toISOString() }].slice(-10);
      agentNotes.push('ADAM_WIDGET ' + JSON.stringify({ panelId, title: panel.config.title, action, values: entry.values }));
    }
    setTimeout(() => emit({ type: 'sources.changed', payload: { sourceId: 'workspace.widgets' } }), 0);
    console.info('[mock-adam] widget.respond', panelId, action, values);
    return { recorded: true };
  },
  'canvas.selectionReport': (report) => { window.__mockAdam.selection = report.blocks.length ? report : null; return { recorded: true }; },
  'canvas.selection': () => window.__mockAdam.selection ?? null,
  'canvas.overview': () => ({ revision: model.revision, pageId: model.pageId, pages: model.pages.map(p => ({ id: p.id, blocks: p.blocks.map(b => ({ id: b.id, kind: b.kind, text: b.runs.map(r => r.text).join('') })) })), geometry: window.__mockAdam.geometry ?? null, selection: window.__mockAdam.selection ?? null }),
  'models.read': () => structuredClone(window.__mockAdam.models),
  'models.save': ({ routes, providers }) => {
    const m = window.__mockAdam.models;
    const o = providers?.openai;
    if (o?.baseUrl !== undefined) m.providers.openai.baseUrl = o.baseUrl;
    if (o?.apiKey) m.providers.openai.hasKey = o.apiKey !== '-';
    for (const [role, route] of Object.entries(routes ?? {})) {
      if (route.provider === 'openai' && !m.providers.openai.hasKey) throw Error('Set an API key before routing the ' + role + ' to the OpenAI-compatible endpoint');
      if (route.provider === 'openai' && !route.model) throw Error('Choose a model for the ' + role + ' on the OpenAI-compatible endpoint');
      m.routes[role] = { provider: route.provider, model: route.model };
    }
    return structuredClone(m);
  },
  'models.status': () => ({
    codex: { ready: true, detail: 'Signed in as you@example.com · pro' },
    claude: window.__mockAdam.claudeSignedIn ? { ready: true, detail: 'Signed in · max' } : { ready: false, detail: 'Not signed in', canSignIn: true },
    openai: window.__mockAdam.models.providers.openai.hasKey ? { ready: true, detail: 'Key set for ' + new URL(window.__mockAdam.models.providers.openai.baseUrl).host } : { ready: false, detail: 'No API key set' },
  }),
  'models.list': ({ provider }) => ({
    codex: [{ id: '', label: 'Codex default' }, { id: 'gpt-5-codex', label: 'GPT-5 Codex' }, { id: 'gpt-5', label: 'GPT-5' }],
    claude: [{ id: '', label: 'Claude Code default' }, { id: 'opus', label: 'Opus (latest)' }, { id: 'sonnet', label: 'Sonnet (latest)' }, { id: 'claude-fable-5-2', label: 'Claude Fable 5.2' }],
    openai: window.__mockAdam.models.providers.openai.hasKey ? [{ id: 'gpt-5', label: 'gpt-5' }, { id: 'gpt-5-mini', label: 'gpt-5-mini' }] : [],
  })[provider] ?? [],
  'models.test': async ({ provider, model }) => {
    await new Promise(r => setTimeout(r, 500));
    if (provider === 'claude' && !window.__mockAdam.claudeSignedIn) return { ok: false, ms: 60, detail: 'Claude reported an error: Failed to authenticate: run claude auth login' };
    if (provider === 'openai' && !window.__mockAdam.models.providers.openai.hasKey) return { ok: false, ms: 5, detail: 'The OpenAI-compatible API key is not set' };
    return { ok: true, ms: 840, model: model || '', detail: 'OK' };
  },
  'models.login': ({ provider }) => provider === 'claude' ? { terminal: 'claude auth login' } : { browser: true },
  'canvas.write': ({ markdown, after, replace }) => {
    const page = model.pages.find(p => p.id === model.pageId);
    // A small stand-in for the host's parser: headings, lists, images, maths and code fences.
    const inline = text => {
      const runs = [];
      const push = (value, marks = [], color) => { if (value) runs.push({ text: value, marks, ...(color && { color }) }); };
      let at = 0;
      for (const match of text.matchAll(/`([^`\n]+)`|\$(?![\s$\d])([^$\n]*?[^\s$])\$|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*)\*|\[([^\]\n]+)\]\{color=([a-z]+)\}/g)) {
        push(text.slice(at, match.index));
        if (match[1] !== undefined) push(match[1], ['code']);
        else if (match[2] !== undefined) push(match[2], ['math']);
        else if (match[3] !== undefined) push(match[3], ['bold']);
        else if (match[5] !== undefined) push(match[5], [], match[6]);
        else push(match[4], ['italic']);
        at = match.index + match[0].length;
      }
      push(text.slice(at));
      return runs;
    };
    const blocks = [];
    const make = (kind, runs, extra = {}) => blocks.push({ id: id(), kind, align: kind === 'math' ? 'center' : 'left', runs, ...extra });
    for (const [fence, section] of String(markdown).split(/^(```[^\n]*\n[\s\S]*?\n```[ \t]*$)/m).entries()) {
      if (fence % 2) {
        const [, lang, code] = section.match(/^```([^\n]*)\n([\s\S]*?)\n```/);
        make('code', [{ text: code, marks: [] }], lang.trim() ? { lang: lang.trim() } : {});
        continue;
      }
      for (const part of section.split(/\n\s*\n|\n(?=#|- |\$\$)|(?<=\$\$)\n/).map(text => text.trim()).filter(Boolean)) {
        const image = part.match(/^!\[([^\]]*)\]\((data:image\/.+)\)$/);
        const display = part.match(/^\$\$([\s\S]+)\$\$$/);
        if (image) blocks.push({ id: id(), kind: 'image', align: 'left', runs: [], src: image[2], alt: image[1] });
        else if (display) make('math', [{ text: display[1].trim(), marks: [] }]);
        else make(part.startsWith('## ') ? 'heading2' : part.startsWith('# ') ? 'heading1' : part.startsWith('- ') ? 'listItem' : 'paragraph', inline(part.replace(/^(#{1,6}|-)\s+/, '')));
      }
    }
    let index = page.blocks.length;
    while (index > 0 && !page.blocks[index - 1].runs.some(r => r.text)) index--;
    const anchor = page.blocks.findIndex(b => b.id === (after || replace));
    if (replace && anchor !== -1) page.blocks.splice(anchor, 1, ...blocks);
    else page.blocks.splice(after && anchor !== -1 ? anchor + 1 : index, 0, ...blocks);
    model.revision++;
    setTimeout(() => emit({ type: 'canvas.updated', payload: { revision: model.revision } }), 0);
    return { pageId: page.id, blockIds: blocks.map(b => b.id), revision: model.revision };
  },
  'panel.open': ({ sourceId, url, title, fields, column = 4, top = 0.5 }) => {
    const pid = 'panel.' + (url ? 'browser.' : 'source.') + id();
    model.panels.push(url ? { id: pid, kind: 'browser', config: { url }, placement: { kind: 'page', pageId: model.pageId, column, top } }
      : { id: pid, kind: 'source', config: { sourceId, title: title || sourceId, fields: fields ?? sources.find(s => s.id === sourceId)?.fields }, placement: { kind: 'page', pageId: model.pageId, column, top } });
    model.revision++;
    setTimeout(() => emit({ type: 'canvas.updated', payload: { revision: model.revision } }), 0);
    return { panelId: pid, pageId: model.pageId };
  },
  'ui.ack': () => ({}),
  'wallet.list': () => ({ protection: 'os-keyring', credentials: structuredClone(mockWallet) }),
  'wallet.save': ({ id: given, name, kind, username = '', allow = [] }) => {
    const item = { id: given ?? id(), name, kind, ...(username ? { username } : {}), allow, hasSecret: true, updatedAt: new Date().toISOString() };
    const at = mockWallet.findIndex(c => c.id === item.id);
    if (at === -1) mockWallet.push(item); else mockWallet[at] = item;
    return item;
  },
  'wallet.remove': ({ id: target }) => { mockWallet.splice(mockWallet.findIndex(c => c.id === target), 1); return {}; },
  'wallet.options': () => ({ ...mockWalletOptions }),
  'wallet.setOptions': ({ saveLogins }) => Object.assign(mockWalletOptions, { saveLogins: saveLogins === true }),
  'api.list': () => structuredClone(mockApis),
  'api.approve': ({ id: target, approved }) => { mockApis.apis.find(a => a.id === target).status = approved ? 'approved' : 'draft'; return {}; },
  'api.remove': ({ id: target }) => { mockApis.apis = mockApis.apis.filter(a => a.id !== target); mockApis.programs = mockApis.programs.filter(p => p.api !== target); return {}; },
  'program.enable': ({ id: target, enabled }) => {
    const program = mockApis.programs.find(p => p.id === target);
    if (enabled && mockApis.apis.find(a => a.id === program.api).status !== 'approved') throw Error('Approve the contract of API ' + program.api + ' first');
    program.status = enabled ? 'enabled' : 'draft';
    if (enabled) program.sourceId = 'workspace.program-' + program.id; else delete program.sourceId;
    return {};
  },
  'program.run': ({ id: target }) => { mockApis.programs.find(p => p.id === target).lastRun = { at: new Date().toISOString(), ok: true, entries: 14 }; return { ok: true }; },
  'program.remove': ({ id: target }) => { mockApis.programs = mockApis.programs.filter(p => p.id !== target); return {}; },
  'browser.sessions': () => [],
  'connections.list': () => structuredClone(mockConnections),
  'library.list': () => ({ libraries: [], requests: [] }),
  'connections.disconnect': ({ id: target }) => { Object.assign(mockConnections.find(c => c.id === target), { status: 'disconnected', live: false, sourceId: undefined, error: undefined }); return {}; },
  'connections.reconnect': ({ id: target }) => {
    const connection = mockConnections.find(c => c.id === target);
    if (connection.kind === 'maildir') throw Error('connections.reconnect: inbox could not reconnect: Give an absolute Maildir path with cur and new folders');
    Object.assign(connection, { status: 'connected', live: true, sourceId: 'workspace.' + target });
    return {};
  },
  'connections.remove': ({ id: target }) => { mockConnections.splice(mockConnections.findIndex(c => c.id === target), 1); return {}; },
  // A widget's own bindings, run here the way the host would: only the calls a widget may make.
  'widget.invoke': async ({ panelId, element, event, itemId }) => {
    const spec = model.panels.find(p => p.id === panelId).config.spec;
    const el = spec.elements[element];
    const item = (el.items ?? el.buttons ?? []).find(entry => String(entry.id) === itemId);
    const bound = item?.on?.[event] ?? el.on?.[event];
    const steps = [typeof bound === 'string' ? spec.methods[bound] : bound].flat();
    const lookup = path => path.split('.').reduce((at, key) => at?.[key], { item });
    for (const step of steps) {
      if (!step.call) continue;
      const args = Object.fromEntries(Object.entries(step.args ?? {}).map(([key, value]) => [key, typeof value === 'string' && value.startsWith('$') ? lookup(value.slice(1)) : value]).filter(([, value]) => value != null));
      await handlers[step.call](args);
    }
    return { ran: steps.length };
  },
  // The host's search, shaped the same: every word, any order, case ignored; with each page's
  // title and where the first word starts in the snippet.
  'canvas.search': ({ text = '', limit = 20 }) => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) throw Error('canvas.search: give text to look for, or kinds to list (for example ["heading1", "heading2"])');
    const plain = b => b.kind === 'image' ? (b.alt ?? '') : (b.runs ?? []).map(r => r.text).join('');
    const results = [];
    model.pages.forEach((page, index) => {
      const title = plain(page.blocks.find(b => b.kind.startsWith('heading') && plain(b)) ?? page.blocks.find(b => plain(b)) ?? { runs: [] }).slice(0, 120);
      for (const b of page.blocks) {
        const content = plain(b);
        const lower = content.toLowerCase();
        if (!content || !words.every(w => lower.includes(w))) continue;
        const at = lower.indexOf(words[0]);
        const start = Math.max(0, at - 60);
        const body = content.slice(start, at + 140);
        const lead = body.length - body.trimStart().length;
        results.push({ pageId: page.id, page: index + 1, title, blockId: b.id, kind: b.kind,
          text: (start ? '…' : '') + body.trim() + (content.length > at + 140 ? '…' : ''), at: Math.max(0, at - start - lead) + (start ? 1 : 0) });
      }
    });
    for (const panel of model.panels) {
      const name = String(panel.config?.title ?? panel.config?.url ?? panel.config?.sourceId ?? '');
      if (!name || !words.every(w => name.toLowerCase().includes(w))) continue;
      const index = model.pages.findIndex(p => p.id === panel.placement.pageId);
      results.push({ ...(index !== -1 ? { pageId: model.pages[index].id, page: index + 1 } : { pinned: true }), panelId: panel.id, kind: panel.kind + ' panel', text: name, at: Math.max(0, name.toLowerCase().indexOf(words[0])) });
    }
    const max = Math.max(1, Math.min(limit, 100));
    return { matches: results.length, pages: model.pages.length, currentPage: model.pages.findIndex(p => p.id === model.pageId) + 1, results: results.slice(0, max), ...(results.length > max ? { truncated: true } : {}) };
  },
  'canvas.goto': ({ pageId, page, blockId, panelId }) => {
    const panel = panelId && model.panels.find(p => p.id === panelId);
    if (panelId && !panel) throw Error('canvas.goto: unknown panel ' + panelId);
    const target = panel ? model.pages.find(p => p.id === (panel.placement.pageId ?? model.pageId)) : blockId ? model.pages.find(p => p.blocks.some(b => b.id === blockId)) : pageId ? model.pages.find(p => p.id === pageId) : model.pages[page - 1];
    if (!target) throw Error('Unknown page or block');
    model.pageId = target.id;
    model.revision++;
    setTimeout(() => {
      emit({ type: 'canvas.updated', payload: { revision: model.revision } });
      if (blockId || panelId) setTimeout(() => emit({ type: 'ui.highlight', eventId: id(), payload: { action: 'highlight', target: { canvasId: 'workspace', ...(panelId ? { panelId } : { blockId }) } } }), 150);
    }, 0);
    return { pageId: target.id, page: model.pages.indexOf(target) + 1, ...(blockId ? { blockId } : {}), ...(panelId ? { panelId } : {}) };
  },
  'context.list': () => ({ links: structuredClone(mockContext) }),
  'context.pick': ({ kind = 'files' }) => {
    const link = kind === 'directories'
      ? { id: 'c' + mockContext.length, path: '/home/user/project/docs', relative: 'docs', kind: 'directory', entries: 7, added: new Date().toISOString(), addedBy: 'user', missing: false }
      : { id: 'c' + mockContext.length, path: '/home/user/project/notes-' + mockContext.length + '.md', relative: 'notes-' + mockContext.length + '.md', kind: 'file', size: 2048, added: new Date().toISOString(), addedBy: 'user', missing: false };
    mockContext.push(link);
    return { added: [link], refreshed: [] };
  },
  'context.remove': ({ link }) => {
    const at = mockContext.findIndex(item => item.id === link);
    if (at < 0) throw Error('context.remove: no link ' + JSON.stringify(link) + ' in the context.');
    return { removed: mockContext.splice(at, 1)[0] };
  },
  'memory.summary': () => ({ notes: structuredClone(mockNotes), turns: mockNotes.turns, since: '2026-11-20T09:00:00Z', capacity: { turns: 3000, turnChars: 4000, notes: 100, noteChars: 600 } }),
  'memory.forget': ({ id: target }) => { mockNotes.splice(mockNotes.findIndex(n => n.id === target), 1); return {}; },
  'memory.clear': ({ what }) => { if (what !== 'notes') mockNotes.turns = 0; if (what !== 'history') mockNotes.length = 0; return {}; },
  'trigger.list': () => ({ triggers: structuredClone(mockTriggers), approved: ['workspace.news', 'workspace.inbox'], active: null,
    history: [{ at: '2026-11-29T09:12:00Z', triggerId: 'urgent-mail', outcome: 'finished', detail: 'Summarised on page 2.' }] }),
  'trigger.save': ({ id: given, name, sourceId, where = [], instruction }) => {
    if (!given || !instruction) throw Error('trigger.save: instruction says what the assistant should do when it fires');
    mockTriggers.push({ id: given, name, sourceId, on: ['add'], where, instruction, enabled: false });
    return {};
  },
  'trigger.enable': ({ id: target, enabled }) => { mockTriggers.find(t => t.id === target).enabled = enabled; return {}; },
  'trigger.remove': ({ id: target }) => { mockTriggers.splice(mockTriggers.findIndex(t => t.id === target), 1); return {}; },
  'permissions.read': () => ({ commands: { ...mockPermissions }, options: { voice: ['ask', 'allow', 'off'], worker: ['allow', 'ask', 'off'] } }),
  'permissions.set': ({ commands }) => { Object.assign(mockPermissions, commands); return handlers['permissions.read'](); },
  // A pretend subprocess: asks first, then prints a few lines and exits.
  'shell.run': ({ command, title }) => {
    const processId = 'shell.' + id();
    const proc = { processId, command, startedBy: 'voice', interactive: true, endsWith: 'call', state: mockPermissions.voice === 'allow' ? 'running' : 'awaiting-approval', output: '' };
    mockProcesses.set(processId, proc);
    model.panels.push({ id: 'panel.' + processId, kind: 'shell', config: { processId, title: title || command, command, startedBy: 'voice', interactive: true },
      placement: { kind: 'page', pageId: model.pageId, column: 4, top: .45 } });
    model.revision++;
    setTimeout(() => emit({ type: 'canvas.updated', payload: { revision: model.revision } }), 0);
    if (proc.state === 'running') mockRun(proc);
    return { processId, state: proc.state };
  },
  'shell.decide': ({ processId, approved }) => {
    const proc = mockProcesses.get(processId);
    proc.state = approved ? 'running' : 'declined';
    if (approved) mockRun(proc); else proc.reason = 'The user declined to run this command.';
    emit({ type: 'shell.changed', payload: { processId, state: proc.state } });
    return proc;
  },
  'shell.view': ({ processId, after = 0 }) => {
    const proc = mockProcesses.get(processId);
    if (!proc) throw Error('Unknown process ' + processId + '. Use shell.list.');
    const bytes = new TextEncoder().encode(proc.output).slice(after);
    return { ...proc, output: undefined, data: btoa(String.fromCharCode(...bytes)), next: after + bytes.length };
  },
  'shell.write': ({ processId, text }) => { const proc = mockProcesses.get(processId); proc.output += text.replace(/\r/g, '\r\n'); return {}; },
  'shell.keep': ({ processId }) => { const proc = mockProcesses.get(processId); proc.kept = true; proc.endsWith = 'book'; emit({ type: 'shell.changed', payload: { processId } }); return proc; },
  'shell.stop': ({ processId }) => { const proc = mockProcesses.get(processId); clearInterval(proc.timer); proc.state = 'stopped'; emit({ type: 'shell.changed', payload: { processId } }); return proc; },
  'shell.resize': () => ({}),
  'access.report': ({ agent = 'voice' } = {}) => {
    const voiceAgent = agent === 'voice';
    const denied = why => ({ permitted: false, why });
    const inside = { permitted: true, scope: '/home/you/project', via: 'the helper\'s own shell and file tools' };
    return { agent, description: voiceAgent ? 'The voice assistant: the helper model behind the voice, which holds the tools.' : 'A dispatched helper: one run in Adam\'s own process, completed by the provider routed for helpers (codex) with the workspace tools, working in the workspace folder.',
      canvas: { read: true, write: true, widgets: true, panels: true, appearance: true },
      files: voiceAgent ? { read: { ...inside, scope: 'any file your user account can read' }, create: inside, edit: inside }
        : { read: { ...inside, via: 'its provider\'s own file tools (codex)' }, create: { ...inside, via: 'its provider\'s own file tools (codex)' }, edit: { ...inside, via: 'its provider\'s own file tools (codex)' } },
      commands: voiceAgent ? { permitted: true, scope: 'run from /home/you/project', via: 'the helper\'s own shell' } : { permitted: true, scope: '/home/you/project', via: 'its provider\'s own shell (codex), inside that provider\'s sandbox and permission rules' },
      shell: mockPermissions[agent] === 'off' ? denied('Local commands are turned off for this agent in Settings, Access.') : { permitted: true, approval: mockPermissions[agent] === 'ask' ? 'the user approves each command in its shell widget' : 'none' },
      network: voiceAgent ? denied('The helper sandbox has no network.') : denied('Codex\'s sandbox gives its commands no network.'),
      sources: [
        { sourceId: 'workspace.processes', status: 'ready', available: true, read: true, subscribe: voiceAgent },
        { sourceId: 'workspace.git', status: 'unavailable', available: false, error: 'fatal: not a git repository', read: true, subscribe: voiceAgent },
        { sourceId: 'workspace.news', status: 'ready', available: true, read: true, subscribe: voiceAgent },
      ],
      connections: { manage: voiceAgent, kinds: ['feed', 'maildir', 'ci'] }, dispatch: voiceAgent,
      books: { list: true, renameThisBook: true, switch: denied('Only the user opens, creates, locks, unlocks, protects, copies or imports books, from the book menu in the footer. Changing the open book closes this one, with its voice call, helper runs and processes.') },
      tools: (voiceAgent ? ['write_canvas', 'read_source', 'watch_source', 'my_access'] : ['canvas.write', 'sources.snapshot', 'access.report']).map(tool => ({ tool, available: true, permitted: true })),
      notPermitted: [] };
  },
  'workspace.config': () => ({ ...workspaceConfig, themes: [...new Set([...builtInThemes, ...keptThemes.keys()])] }),
  'theme.list': () => ({ current: workspaceConfig.theme, themes: [...new Set([...builtInThemes, ...keptThemes.keys()])].map(name => ({ name, source: keptThemes.has(name) ? 'book' : 'built-in' })), pending: [...pendingThemes.keys()].map(name => ({ name, replaces: null })) }),
  'theme.read': async ({ name, pending } = {}) => pending ? { name, pending: true, css: pendingThemes.get(name) } : ({ name: name ?? workspaceConfig.theme, css: await themeText(name ?? workspaceConfig.theme) }),
  'theme.save': ({ name, css }) => { pendingThemes.set(name, css); setTimeout(() => emit({ type: 'theme.requested', payload: { name, replaces: null } }), 0); return { name, pending: true }; },
  'theme.approve': ({ name }) => { keptThemes.set(name, pendingThemes.get(name)); pendingThemes.delete(name); return { name, source: 'book' }; },
  'theme.decline': ({ name }) => { pendingThemes.delete(name); return { declined: name }; },
  'workspace.configure': ({ reset, ...patch }) => {
    if (patch.theme !== undefined && !builtInThemes.includes(patch.theme) && !keptThemes.has(patch.theme)) throw Error('No theme ' + patch.theme);
    workspaceConfig = { ...(reset ? configDefaults : workspaceConfig), ...patch };
    keep();
    setTimeout(() => emit({ type: 'workspace.config.changed', payload: { config: { ...workspaceConfig } } }), 0);
    return { ...workspaceConfig };
  },
};

// Subscriptions like the preload: a MessageChannel per subscription; the renderer gets the
// port with the id. Snapshot first, then diffed change frames whenever a source changes.
const mockSubscriptions = new Map();
let cursorSeq = 0;
function frameSubscriptions(sourceId) {
  for (const sub of mockSubscriptions.values()) {
    if (sub.sourceId !== sourceId) continue;
    const next = new Map((entries[sourceId] ?? []).map(e => [e.id, structuredClone(e)]));
    for (const [id, previous] of sub.known) {
      if (!next.has(id)) sub.port.postMessage({ kind: 'event', event: { type: 'source.entry.changed', cursor: 'c' + (++cursorSeq), subject: { kind: 'entry', sourceId, entryId: id }, payload: { op: 'remove', entryId: id } } });
      else if (JSON.stringify(previous) !== JSON.stringify(next.get(id))) sub.port.postMessage({ kind: 'event', event: { type: 'source.entry.changed', cursor: 'c' + (++cursorSeq), subject: { kind: 'entry', sourceId, entryId: id }, payload: { op: 'update', entry: next.get(id) } } });
    }
    for (const [id, entry] of next) if (!sub.known.has(id)) sub.port.postMessage({ kind: 'event', event: { type: 'source.entry.changed', cursor: 'c' + (++cursorSeq), subject: { kind: 'entry', sourceId, entryId: id }, payload: { op: 'add', entry } } });
    sub.known = next;
    sub.port.postMessage({ kind: 'checkpoint', cursor: 'c' + cursorSeq });
  }
}

window.adam = {
  subscribe(request) {
    const id = crypto.randomUUID();
    const sourceId = request.projectionSourceIds?.[0] ?? request.selector?.sourceIds?.[0];
    const channel = new MessageChannel();
    const sub = { sourceId, port: channel.port1, known: new Map((entries[sourceId] ?? []).map(e => [e.id, structuredClone(e)])) };
    mockSubscriptions.set(id, sub);
    channel.port1.start();
    setTimeout(() => {
      window.postMessage({ adamSubscription: id }, '*', [channel.port2]);
      channel.port1.postMessage({ kind: request.start?.mode === 'resume' ? 'reset' : 'snapshot', cursor: 'c' + cursorSeq,
        projections: { [sourceId]: structuredClone(entries[sourceId] ?? []) }, statuses: { [sourceId]: 'ready' } });
    }, 0);
    return Promise.resolve({ id });
  },
  async unsubscribe(id) { const sub = mockSubscriptions.get(id); if (sub) { sub.port.close(); mockSubscriptions.delete(id); } return { closed: !!sub }; },
  async call(name, args = {}) {
    const handler = handlers[name];
    if (!handler) { console.warn('[mock-adam] unhandled command', name, args); return {}; }
    return handler(args);
  },
  onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};
window.__mockAdam = { emit, forget: () => sessionStorage.removeItem(STORE), get model() { return model; }, entries, sources, agentNotes, subscriptions: mockSubscriptions, snapshots: 0,
  claudeSignedIn: false,
  voiceEvent: event => { for (const fn of voiceListeners) fn(event); },
  models: { routes: { worker: { provider: 'codex', model: 'gpt-5-codex' } },
    kinds: [{ id: 'codex', label: 'Codex' }, { id: 'claude', label: 'Claude' }, { id: 'openai', label: 'OpenAI-compatible endpoint' }],
    providers: { openai: { baseUrl: 'https://api.openai.com/v1', hasKey: false } } } };
// A stand-in voice bridge so the card's status log can be seen: no call is possible here.
const voiceListeners = new Set();
window.voice = {
  account: async () => true, login: async () => {}, settings: async () => ({ saved: structuredClone(voiceSettings), voices: ['cedar', 'marin', 'juniper', 'ember'], defaultVoice: 'cedar' }),
  saveSettings: async settings => { voiceSettings = structuredClone(settings); console.info('[mock-adam] voice settings', settings); }, runtime: async () => 'mock',
  observe: async () => {}, stop: async () => {},
  start: async () => { throw Error('Voice calls need the desktop app'); },
  onEvent(fn) { voiceListeners.add(fn); return () => voiceListeners.delete(fn); },
};
// Drives the voice widget's line as a call would, so the listening eye can be seen here:
// __mockAdam.voice.listen() starts a pretend call that is listening (the eye opens), speak(ms)
// has the assistant speak for a while (the waveform) and fall silent again, think(true) marks a
// helper working, work(id) has Adam work on a block or panel (an effect on it), mute(true)
// mutes the pretend microphone, end() ends the pretend call. Clicks on the page are the user's own.
const mockVoice = (() => {
  let ticker = null, speakingUntil = 0, phase = 0, muted = false;
  const probe = () => document.querySelector('.voice-control')?.voiceProbe;
  const frame = () => {
    const out = new Float32Array(512);
    phase += 1;
    for (let i = 0; i < out.length; i++) out[i] = (Math.sin((i + phase * 40) / 9) * .5 + Math.sin((i + phase * 17) / 23) * .5) * .12 * (.6 + .4 * Math.sin(phase / 5));
    return out;
  };
  const tick = () => {
    const speaking = performance.now() < speakingUntil;
    probe()?.audio(speaking ? frame() : null, speaking ? 'Speaking' : muted ? 'Muted' : 'Listening');
  };
  const listen = () => { if (!ticker) ticker = setInterval(tick, 25); tick(); };
  return {
    listen,
    speak(ms = 1800) { listen(); speakingUntil = performance.now() + ms; },
    think(on = true) { probe()?.work(on); },
    mute(on = true) { muted = on; tick(); },
    work(id) {
      const target = id?.startsWith('panel.') ? { panelId: id } : { blockId: id ?? model.pages.find(page => page.id === model.pageId)?.blocks[0]?.id };
      emit({ type: 'ui.highlight', id: crypto.randomUUID(), payload: { effect: 'highlight', target } });
    },
    end() { clearInterval(ticker); ticker = null; speakingUntil = 0; muted = false; probe()?.end(); },
    get state() { const node = document.querySelector('.voice-control'); return { eye: node?.dataset.eye, look: node?.dataset.eyeLook, pupil: node?.dataset.pupil }; },
  };
})();
window.__mockAdam.voice = mockVoice;
const demoLines = ['User transcript final', 'Heard a request', 'Helper is working', 'Tool · workspace_layout', 'Tool · write_canvas', 'Helper answered · The timeline is on the canvas now.'];
demoLines.forEach((label, index) => setTimeout(() => window.__mockAdam.voiceEvent({ kind: 'mark', label }), 1500 + index * 900));
console.info('[mock-adam] window.adam mocked for Vite dev');
