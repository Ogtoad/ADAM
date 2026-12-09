// Search the open book under the same grants as the feature that owns each record.
// Resource lists contribute display metadata only. In particular, wallet values, connection
// commands, request headers and API definitions never enter the searchable text.
const scopes = ['pages', 'resources', 'sessions', 'conversation', 'changes', 'results'];
const catalogs = [
  { tool: 'sources.list', kind: 'source', rows: value => value },
  { tool: 'connections.list', kind: 'connection', rows: value => value },
  { tool: 'theme.list', kind: 'theme', rows: value => value.themes, key: 'name' },
  { tool: 'library.list', kind: 'library', rows: value => value.libraries, key: 'library' },
  { tool: 'api.list', kind: 'api', rows: value => value.apis },
  { tool: 'api.list', kind: 'program', rows: value => value.programs },
  { tool: 'wallet.names', kind: 'credential', key: 'name', rows: value => value },
];
const titleOf = row => row.title || row.label || row.name || row.id;
const snippet = (text, at) => text.slice(Math.max(0, at - 60), at + 160);

function registerBookSearch({ add, invoke, allowed, memory, sessions, results, redact, bookId, readBookItem }) {
  add('book.search', { text: { type: 'string', maxLength: 200 }, scopes: { type: 'array' }, limit: { type: 'integer' } },
    ['text'], async ({ text, scopes: selected = ['pages'], limit = 50 }, caller) => {
      const terms = text.trim().toLowerCase().split(/\s+/);
      if (!terms[0] || !selected.length || selected.some(scope => !scopes.includes(scope))) throw Error('Choose a search scope and enter some text.');
      if (limit < 1 || limit > 200) throw Error('Search limit must be from 1 to 200.');
      const hits = [];
      const addHit = (kind, id, label, content, extra = {}) => {
        if (id == null) return;
        const safe = redact(String(content ?? '')), title = redact(String(label ?? id));
        const haystack = (title + ' ' + safe).toLowerCase();
        if (!terms.every(term => haystack.includes(term))) return;
        hits.push({ kind, label: title, text: snippet(safe, Math.max(0, safe.toLowerCase().indexOf(terms[0]))),
          ref: { bookId: bookId(), kind, id, ...extra } });
      };
      const can = tool => allowed(caller, tool);
      const read = (tool, args = {}) => invoke(caller, tool, args);
      let matches = 0;
      if (selected.includes('pages') && can('canvas.search')) {
        const pages = await read('canvas.search', { text, limit });
        matches += pages.matches - pages.results.length;
        for (const hit of pages.results) hits.push({ ...hit, ref: { bookId: bookId(), kind: hit.blockId ? 'block' : 'panel',
          id: hit.logicalId ?? hit.blockId ?? hit.panelId, ...(hit.chapterId && { chapterId: hit.chapterId }), offset: hit.offset ?? 0 } });
      }
      if (selected.includes('resources')) {
        const lists = new Map();
        for (const catalog of catalogs) {
          if (!can(catalog.tool)) continue;
          if (!lists.has(catalog.tool)) lists.set(catalog.tool, await read(catalog.tool));
          for (const row of catalog.rows(lists.get(catalog.tool))) {
            const id = row[catalog.key ?? 'id'];
            addHit(catalog.kind, id, titleOf(row) ?? id, [id, row.kind, row.status, row.description].filter(v => typeof v === 'string').join(' '));
          }
        }
      }
      if (selected.includes('sessions') && can('agent.sessions')) {
        for (const run of sessions.searchable(caller)) addHit('session', run.runId, run.prompt.slice(0, 120), [run.prompt, run.output, run.error].filter(Boolean).join('\n'));
      }
      if (selected.includes('conversation') && can('memory.recall')) {
        for (const row of memory.searchable()) addHit(row.kind, row.id, row.role || 'Note', row.text);
      }
      if (selected.includes('changes') && can('changes.search')) {
        for (const event of await read('changes.search', { text: terms[0], limit: 1000 })) {
          addHit('change', event.eventId, event.type, [event.utcTime, event.summary, JSON.stringify(event.subject),
            JSON.stringify(event.payload)].filter(Boolean).join(' '));
        }
      }
      if (selected.includes('results') && can('result.read')) {
        for (const result of results.searchable(caller)) addHit('result', result.id, result.id, result.text);
      }
      // A single busy scope must not hide an exact title match in another scope.
      const phrase = text.trim().toLowerCase();
      const rank = hit => {
        const label = String(hit.label ?? hit.title ?? '').toLowerCase();
        if (label === phrase) return 3;
        if (label.includes(phrase)) return 2;
        return hit.text.toLowerCase().includes(phrase) ? 1 : 0;
      };
      if (selected.length > 1) hits.sort((a, b) => rank(b) - rank(a));
      return { results: hits.slice(0, limit), matches: matches + hits.length };
    }, 'Search this book. Scopes are pages (default), resources, sessions, conversation, changes and results. Hits carry references for book.readHit.');
  add('book.readHit', { ref: { type: 'object' } }, ['ref'], async ({ ref }, caller) => {
    if (ref.bookId !== bookId()) throw Error('This search result belongs to a different book.');
    const read = (tool, args) => {
      if (!allowed(caller, tool)) throw Error('No permission for ' + tool);
      return invoke(caller, tool, args);
    };
    const catalog = catalogs.find(item => item.kind === ref.kind);
    let value;
    if (catalog) {
      const row = catalog.rows(await read(catalog.tool, {})).find(row => row[catalog.key ?? 'id'] === ref.id);
      if (row) {
        value = { id: ref.id, title: titleOf(row), kind: row.kind, description: row.description, status: row.status };
        if (ref.kind === 'source' && allowed(caller, 'sources.snapshot')) value.snapshot = await read('sources.snapshot', { sourceId: ref.id });
      }
    } else if (ref.kind === 'block' || ref.kind === 'panel') {
      if (allowed(caller, 'content.read')) value = await read('content.read', { ref });
      else if (caller.kind !== 'client' && allowed(caller, 'page.read')) value = readBookItem(ref);
    } else if (ref.kind === 'session') {
      value = await read('agent.sessions', { runId: ref.id });
    } else if (ref.kind === 'change') {
      value = (await read('changes.search', { text: ref.id })).find(event => event.eventId === ref.id);
    } else if (['note', 'turn'].includes(ref.kind) && allowed(caller, 'memory.recall')) {
      value = memory.readRecord(ref.kind, ref.id);
    } else if (ref.kind === 'result' && results.mayFind(ref.id, caller)) {
      value = await read('result.read', { resultId: ref.id });
    }
    if (!value) throw Error('This record is unavailable.');
    return value;
  }, 'Read an authorized search result in this book without moving the current view.');
}
module.exports = { registerBookSearch };
