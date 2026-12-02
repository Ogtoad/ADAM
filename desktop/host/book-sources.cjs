// Sources kept in the book: records that an agent, or a script an agent or the user runs, hands
// to Adam to keep (source.put). This is how a connector delivers what it fetched (mail, orders,
// readings): straight into the book, with no folder of files in between for Adam to pick up.
//
//   - A source is made by the first put to its name and is then workspace.<name> like any other:
//     panels, widgets and triggers follow it, and its changes are signals.
//   - An entry is { id, ...fields } with plain values; `content` (text, such as a message body)
//     is kept with the book's files and the entry carries a reference to it (body), read with
//     content.read like a mail body or a diff.
//   - `state` is the connector's own small record (how far it has read), kept with the source,
//     so a script needs no file of its own to remember where it was.
//   - Everything is in the book: the definitions (a document), the entries (the live store) and
//     the contents (kept files under sources/). Nothing is written beside it.
const crypto = require('node:crypto');
const { randomUUID } = crypto;

const NAME = /^[a-z][a-z0-9-]{0,39}$/;
const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const LIMITS = { perCall: 500, entries: 5000, id: 200, text: 4000, fields: 40, content: 2 * 1024 * 1024, state: 16 * 1024, title: 120 };
const RESERVED_FIELDS = new Set(['id', 'kind', 'body', 'content']);
const BODY = 'source.body';
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One entry as given, checked: { id, fields, content? }.
function checkEntry(entry, where) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw Error(where + ' must be an object with an id');
  if (typeof entry.id !== 'string' || !entry.id || entry.id.length > LIMITS.id) throw Error(where + ' needs an id: a text of 1 to ' + LIMITS.id + ' characters that names this record for good');
  const fields = {};
  for (const [key, value] of Object.entries(entry)) {
    if (key === 'id' || key === 'content') continue;
    if (RESERVED_FIELDS.has(key) || !FIELD.test(key)) throw Error(where + ': ' + JSON.stringify(key) + ' is not a field name (letters, digits and _, starting with a letter; id, kind, body and content are taken)');
    if (value === null || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) fields[key] = value;
    else if (typeof value === 'string' && value.length <= LIMITS.text) fields[key] = value;
    else throw Error(where + ': field ' + key + ' must be text of up to ' + LIMITS.text + ' characters, a number, true, false or null (long text goes in content)');
  }
  if (Object.keys(fields).length > LIMITS.fields) throw Error(where + ' has more than ' + LIMITS.fields + ' fields');
  if (entry.content !== undefined && (typeof entry.content !== 'string' || Buffer.byteLength(entry.content) > LIMITS.content))
    throw Error(where + ': content must be text of up to ' + LIMITS.content / 1024 / 1024 + ' MB');
  return { id: entry.id, fields, content: entry.content };
}

// sources: the live store (sources/index.js). doc: the book document holding the definitions.
// files: the book's kept files under sources/. taken(sourceId): whether another kind of source
// (a built-in one, a connection, a program) already has that id.
function createBookSources({ sources, workspaceId, scope, doc, files, taken = () => false, now = () => new Date().toISOString() }) {
  let known = {};   // name -> { title?, by, created, state? }
  try { const stored = doc.read(); if (stored && typeof stored === 'object' && !Array.isArray(stored)) known = stored; } catch {}
  const live = new Map();   // name -> unregister
  const idOf = (name) => workspaceId + '.' + name;
  const fileOf = (name, entryId) => name + '/' + sha(entryId);
  const save = () => doc.write(known);
  // The fields a source declares are the ones its records have been given, so a panel or a
  // widget can name them (and is told when it names one that was never there).
  const declared = (name) => ({ record: { required: [], optional: [...new Set([...(known[name]?.fields ?? []), 'body'])] } });
  const activate = (name) => {
    if (live.has(name)) return;
    live.set(name, sources.registerSource({ id: idOf(name), scope, schemaId: 'book-source/v1', fields: declared(name),
      validateEntry: (item) => Boolean(item) && typeof item.id === 'string' && item.kind === 'record' }));
  };
  // Field names first seen in this put join the declaration, for good.
  const learn = (name, given) => {
    const before = new Set(known[name].fields ?? []);
    const next = new Set(before);
    for (const entry of given) for (const key of Object.keys(entry.fields)) next.add(key);
    if (next.size === before.size) return false;
    known[name].fields = [...next].sort();
    const source = sources.sources.get(idOf(name));
    if (source) source.fields = declared(name);
    return true;
  };
  for (const name of Object.keys(known)) {
    if (!NAME.test(name)) { delete known[name]; continue; }
    if (!known[name].fields) {
      const seen = new Set();
      for (const entry of sources.entries(idOf(name))) for (const key of Object.keys(entry)) if (!RESERVED_FIELDS.has(key)) seen.add(key);
      known[name].fields = [...seen].sort();
    }
    try { activate(name); } catch {}
  }
  const named = (name, what) => {
    if (typeof name !== 'string' || !NAME.test(name)) throw Error(what + ': source must be a short lowercase name (letters, digits and hyphens, starting with a letter), such as orders or loopia-mail');
    return name;
  };
  const existing = (name, what) => {
    named(name, what);
    if (!known[name]) throw Error(what + ': no source named ' + name + ' is kept in this book. Kept sources: ' + (Object.keys(known).join(', ') || 'none; source.put makes one'));
    return known[name];
  };
  const describe = (name) => ({ source: name, sourceId: idOf(name), ...(known[name].title ? { title: known[name].title } : {}),
    fields: known[name].fields ?? [], entries: sources.entries(idOf(name)).length, state: known[name].state ?? null, by: known[name].by, created: known[name].created });

  return {
    list: () => Object.keys(known).map(describe),
    info: (name) => { existing(name, 'source.info'); return describe(name); },
    // Add or update entries (by id), remove some, or replace the whole set; set the state.
    put({ source, title, entries = [], remove = [], replace = false, state }, by = 'user') {
      const name = named(source, 'source.put');
      if (!Array.isArray(entries) || !Array.isArray(remove) || entries.length + remove.length > LIMITS.perCall)
        throw Error('source.put: entries and remove are lists of at most ' + LIMITS.perCall + ' items together in one call; send more in further calls');
      if (title !== undefined && (typeof title !== 'string' || title.length > LIMITS.title)) throw Error('source.put: title must be text of up to ' + LIMITS.title + ' characters');
      if (typeof replace !== 'boolean') throw Error('source.put: replace must be true or false');
      if (state !== undefined && (state === null || typeof state !== 'object' || Array.isArray(state) || Buffer.byteLength(JSON.stringify(state)) > LIMITS.state))
        throw Error('source.put: state must be an object of up to ' + LIMITS.state / 1024 + ' KB (what the connector needs to carry on where it stopped)');
      const given = entries.map((entry, index) => checkEntry(entry, 'source.put: entries[' + index + ']'));
      if (new Set(given.map((entry) => entry.id)).size !== given.length) throw Error('source.put: two entries have the same id');
      if (remove.some((id) => typeof id !== 'string' || !id)) throw Error('source.put: remove is a list of entry ids');
      if (!known[name] && taken(idOf(name))) throw Error('source.put: the name ' + name + ' is taken by another source (' + idOf(name) + '). Choose another name');
      const fresh = !known[name];
      if (fresh) known[name] = { by, created: now() };
      activate(name);
      const sourceId = idOf(name);
      const current = new Map(sources.entries(sourceId).map((entry) => [entry.id, entry]));
      const changes = [];
      const drop = new Set(remove);
      if (replace) for (const id of current.keys()) if (!given.some((entry) => entry.id === id)) drop.add(id);
      const counted = { added: 0, updated: 0, removed: 0 };
      for (const entry of given) {
        drop.delete(entry.id);
        const before = current.get(entry.id);
        // Content given: kept with the book. Not given: what was kept before stays.
        let body = before?.body;
        if (entry.content !== undefined) {
          const revision = sha(entry.content).slice(0, 16);
          if (body?.revision !== revision) files.write(fileOf(name, entry.id), entry.content);
          body = { kind: BODY, id: name + '/' + sha(entry.id), revision };
        }
        const next = { id: entry.id, kind: 'record', ...entry.fields, ...(body ? { body } : {}) };
        if (before && same(before, next)) continue;
        changes.push({ op: before ? 'update' : 'add', entry: next });
        counted[before ? 'updated' : 'added'] += 1;
      }
      for (const id of drop) {
        if (!current.has(id)) continue;
        changes.push({ op: 'remove', entryId: id });
        counted.removed += 1;
      }
      const total = current.size + counted.added - counted.removed;
      if (total > LIMITS.entries) {
        if (fresh) { live.get(name)?.(); live.delete(name); delete known[name]; }
        throw Error('source.put: a source holds at most ' + LIMITS.entries + ' entries and this would make ' + total + '. Remove old ones in the same call (remove: [ids]) or send replace: true with the set to keep');
      }
      const learned = learn(name, given);
      if (changes.length) sources.apply(sourceId, { batchId: randomUUID(), changes });
      for (const change of changes) if (change.op === 'remove') files.remove(fileOf(name, change.entryId));
      if (title !== undefined) known[name].title = title;
      if (state !== undefined) known[name].state = state;
      if (fresh || learned || title !== undefined || state !== undefined) save();
      return { ...describe(name), ...counted };
    },
    // Forget a source and everything kept for it.
    drop(name) {
      existing(name, 'source.drop');
      const sourceId = idOf(name);
      const entries = sources.entries(sourceId);
      if (entries.length) sources.apply(sourceId, { batchId: randomUUID(), changes: entries.map((entry) => ({ op: 'remove', entryId: entry.id })) });
      files.removePrefix(name + '/');
      live.get(name)?.();
      live.delete(name);
      delete known[name];
      save();
      return { dropped: name, entries: entries.length };
    },
    // The text an entry's body refers to, or undefined when the reference is not one of these.
    content(ref) {
      if (ref?.kind !== BODY || typeof ref.id !== 'string') return undefined;
      const [name] = ref.id.split('/');
      if (!known[name]) throw Error('That source is no longer kept in this book');
      const entry = sources.entries(idOf(name)).find((item) => item.body?.id === ref.id);
      if (!entry) throw Error('That entry is no longer in the source');
      if (ref.revision && entry.body.revision !== ref.revision) throw Error('The content has changed since; read the source again for the current reference');
      return files.read(ref.id).toString('utf8');
    },
    has: (name) => Boolean(known[name]),
    close() { for (const unregister of live.values()) unregister(); live.clear(); },
  };
}

function registerBookSources({ add, bookSources, authorOf = () => 'user' }) {
  const str = { type: 'string' };
  add('source.put',
    { source: str, title: str, entries: { type: 'array', items: { type: 'object' } }, remove: { type: 'array', items: str }, replace: { type: 'boolean' }, state: { type: 'object' } },
    ['source'],
    (args, principal) => bookSources.put(args, authorOf(principal)),
    'Keep records in the book as a live source, made by the first put to its name (a short lowercase name such as orders or loopia-mail; it becomes the source workspace.<name>). This is how data that a connector or script fetched is delivered: into the book, never into files for Adam to pick up. entries: up to ' + LIMITS.perCall + ' per call, each { id, ...fields } where id names the record for good and fields are short text, numbers, true/false or null; an entry with a known id is updated, a new one added. content on an entry is its long text (a message body, up to ' + LIMITS.content / 1024 / 1024 + ' MB), kept in the book and read with content.read through the entry\'s body reference. remove: ids to take out. replace: true makes the given entries the whole set. state: a small object the connector keeps with the source to carry on where it stopped (a cursor, the last id seen); read it back with source.info. A source holds at most ' + LIMITS.entries + ' entries. Returns the sourceId, how many entries it now holds, how many were added, updated and removed, and the state.');
  add('source.info', { source: str }, [], ({ source }) => (source === undefined ? bookSources.list() : bookSources.info(source)),
    'What the book keeps for one of its own sources (made with source.put): its sourceId, title, number of entries and state (the connector\'s own record of where it stopped). Without source: all of them. Read the entries themselves with sources.snapshot.');
  add('source.drop', { source: str }, ['source'], ({ source }) => bookSources.drop(source),
    'Forget a source kept in the book, with all its entries and their contents. For the user only.');
}

module.exports = { LIMITS, NAME, createBookSources, registerBookSources };
