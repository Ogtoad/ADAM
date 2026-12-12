const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DEFAULTS, DEFAULT_KEYS, INPUT, createWorkspaceConfig, registerWorkspaceConfig } = require('./workspace-config.cjs');
const { Commands } = require('../access/commands.cjs');

function stateDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-config-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return dir;
}

test('a change is validated, stored, announced and survives a restart', (t) => {
  const dir = stateDir(t);
  const events = [];
  const config = createWorkspaceConfig({ stateDir: dir, notify: (event) => events.push(event) });
  assert.deepEqual(config.read(), DEFAULTS);
  assert.deepEqual(config.set({ lineHeight: 1.4, font: 'sans', fontSize: 18 }), { ...DEFAULTS, lineHeight: 1.4, font: 'sans', fontSize: 18 });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'workspace.config.changed');
  assert.equal(events[0].payload.config.lineHeight, 1.4);
  assert.throws(() => config.set({ lineHeight: 9 }), /lineHeight must be/);
  assert.throws(() => config.set({ columns: 2 }), /Unknown workspace setting columns/, 'a page has no columns');
  assert.equal('columns' in DEFAULTS || 'autoColumns' in DEFAULTS || 'pageWidth' in DEFAULTS || 'pageMargin' in DEFAULTS || 'stretchLines' in DEFAULTS, false);
  assert.throws(() => config.set({ font: 'comic' }), /font must be one of/);
  assert.throws(() => config.set({ colour: 'red' }), /Unknown workspace setting/);
  assert.equal(events.length, 1, 'a rejected change announces nothing');
  assert.equal(createWorkspaceConfig({ stateDir: dir }).read().lineHeight, 1.4);
  assert.deepEqual(config.reset(), DEFAULTS);
});

test('a damaged file falls back to defaults key by key', (t) => {
  const dir = stateDir(t);
  fs.writeFileSync(path.join(dir, 'workspace-config.json'), JSON.stringify({ lineHeight: 40, font: 'mono', extra: 1 }));
  assert.deepEqual(createWorkspaceConfig({ stateDir: dir }).read(), { ...DEFAULTS, font: 'mono' });
  fs.writeFileSync(path.join(dir, 'workspace-config.json'), 'not json');
  assert.deepEqual(createWorkspaceConfig({ stateDir: dir }).read(), DEFAULTS);
});

test('the configure command changes only what it is given and can reset', async (t) => {
  const config = createWorkspaceConfig({ stateDir: stateDir(t) });
  const commands = new Commands();
  registerWorkspaceConfig({ add: (...args) => commands.add(...args), config });
  const principal = { id: 'agent', grants: new Set(['workspace.config', 'workspace.configure']) };
  assert.equal((await commands.call('workspace.configure', { lineHeight: 1.6, justify: true }, principal)).lineHeight, 1.6);
  assert.equal((await commands.call('workspace.configure', { lineHeight: 1.4 }, principal)).justify, true);
  assert.deepEqual(await commands.call('workspace.configure', { reset: true, lineHeight: 1.4 }, principal), { ...DEFAULTS, lineHeight: 1.4 });
  await assert.rejects(commands.call('workspace.configure', { columns: 2 }, principal), /Unknown argument columns/);
  assert.deepEqual(await commands.call('workspace.configure', { reset: true }, principal), DEFAULTS);
  await assert.rejects(commands.call('workspace.configure', { fontSize: 'big' }, principal), /Invalid/);
  // Reading also says which values the fixed lists take, so Settings offers the host's own lists.
  const { choices, ...read } = await commands.call('workspace.config', {}, principal);
  assert.deepEqual(read, DEFAULTS);
  assert.deepEqual(choices, { fonts: ['serif', 'sans', 'mono'], densities: ['regular', 'compact'], scrollAdjusts: ['size', 'padding'], maxSpellLanguages: 5 });
});

test('spelling: the checker gets the book\'s choice at once and at every change; an unknown language is refused', (t) => {
  const dir = stateDir(t);
  const applied = [];
  const spelling = { available: () => ['en-GB', 'en-US', 'sv'], apply: (choice) => applied.push(choice) };
  const config = createWorkspaceConfig({ stateDir: dir, spelling });
  assert.deepEqual(applied, [{ spellcheck: true, spellLanguages: [] }], 'given when the book opens');
  assert.deepEqual(config.set({ spellLanguages: ['sv', 'en-GB'] }).spellLanguages, ['sv', 'en-GB']);
  assert.deepEqual(applied.at(-1), { spellcheck: true, spellLanguages: ['sv', 'en-GB'] });
  config.set({ spellcheck: false });
  assert.deepEqual(applied.at(-1), { spellcheck: false, spellLanguages: ['sv', 'en-GB'] });
  assert.throws(() => config.set({ spellLanguages: ['tlh'] }), /No spelling dictionary for tlh\. Languages: en-GB, en-US, sv/);
  assert.throws(() => config.set({ spellLanguages: 'sv' }), /spellLanguages must be a list/);
  assert.throws(() => config.set({ spellLanguages: ['sv', 'sv'] }), /different language codes/);
  assert.equal(applied.length, 3, 'a refused change reaches no checker');
  assert.deepEqual(config.spellLanguagesAvailable(), ['en-GB', 'en-US', 'sv']);
  config.set({ ctrlScrollAdjusts: 'padding' });
  const reset = config.reset();
  assert.deepEqual([reset.spellcheck, reset.spellLanguages, reset.ctrlScrollAdjusts], [false, ['sv', 'en-GB'], 'padding']);
  const reopened = [];
  createWorkspaceConfig({ stateDir: dir, spelling: { ...spelling, apply: (choice) => reopened.push(choice) } });
  assert.deepEqual(reopened, [{ spellcheck: false, spellLanguages: ['sv', 'en-GB'] }], 'kept with the book');
});

test('key bindings are kept by action, and refused when unknown, malformed, typed with or given twice', async (t) => {
  const config = createWorkspaceConfig({ stateDir: stateDir(t) });
  assert.deepEqual(config.read().keys, {});
  assert.equal(config.read().layoutKey, 'auto');
  const set = config.set({ keys: { undo: ['Mod+Z'], redo: [], search: ['Mod+Shift+F', 'F3'] }, layoutKey: 'alt' });
  assert.deepEqual(set.keys, { redo: [], search: ['Mod+Shift+F', 'F3'] }, 'an action given its default keys is not stored');
  // Only the actions named change; a binding is kept in its one spelling.
  assert.deepEqual(config.set({ keys: { talk: ['shift+mod+t', 'Mod+Shift+T'] } }).keys, { redo: [], search: ['Mod+Shift+F', 'F3'], talk: ['Mod+Shift+T'] });
  config.set({ keys: { talk: ['F9'] } });
  // A key one types with, the clipboard's keys, a modifier alone, and a key another action has
  // (its default included) are refused by name.
  assert.throws(() => config.set({ keys: { bold: ['e'] } }), /keys: E needs Ctrl, Alt or the Command key/);
  assert.throws(() => config.set({ keys: { bold: ['Shift+E'] } }), /needs Ctrl/);
  assert.throws(() => config.set({ keys: { bold: ['Mod+C'] } }), /belongs to copy/);
  assert.throws(() => config.set({ keys: { bold: ['Mod+Shift'] } }), /keys must give/);
  assert.throws(() => config.set({ keys: { italic: ['Mod+Z'] } }), /Mod\+Z to two actions: undo and italic/);
  assert.throws(() => config.set({ keys: { italic: ['Shift+Mod+P'] } }), /Mod\+Shift\+P to two actions/);
  assert.deepEqual(config.set({ keys: { italic: ['Mod+Z'], undo: ['Alt+Z'] } }).keys.italic, ['Mod+Z'], 'a key is moved by giving its old action others in the same change');
  config.set({ keys: { italic: ['Mod+I'], undo: ['Mod+Z'] } });
  const renderer = await import('../ui/keys.mjs');
  assert.deepEqual(DEFAULT_KEYS, { ...renderer.DEFAULT_KEYS }, 'the host and the window agree on the default keys');
  assert.equal(set.layoutKey, 'alt');
  assert.throws(() => config.set({ keys: { undo: ['Mod+Z'], redo: ['Mod+Z'] } }), /to two actions/);
  assert.throws(() => config.set({ keys: { fly: [] } }), /keys must give/);
  assert.throws(() => config.set({ keys: { undo: ['Mod+ Z'] } }), /keys must give/);
  assert.throws(() => config.set({ keys: { undo: ['F1', 'F2', 'F3', 'F4'] } }), /keys must give/);
  assert.throws(() => config.set({ layoutKey: 'hyper' }), /layoutKey must be one of/);
  assert.throws(() => config.set({ sizeKey: 'alt' }), /must be different keys/, 'the size key is not the layout key');
  assert.equal(config.set({ sizeKey: 'meta' }).sizeKey, 'meta');
  assert.equal(config.set({ sizeKey: 'auto' }).sizeKey, 'auto');
  assert.deepEqual(config.read().keys, set.keys, 'a refused change changes nothing');
  assert.deepEqual(config.set({ wheelTurnsPages: false, voiceInput: 'hold' }).voiceInput, 'hold');
  assert.throws(() => config.set({ voiceInput: 'shout' }), /voiceInput must be one of/);
  assert.throws(() => config.set({ globalTalk: 'always' }), /globalTalk must be one of/);
  assert.throws(() => config.set({ wheelTurnsPages: 'no' }), /wheelTurnsPages/);
  assert.deepEqual(config.reset(), { ...DEFAULTS, keys: set.keys, layoutKey: 'alt', wheelTurnsPages: false, voiceInput: 'hold' }, 'resetting the look keeps the keys and the behaviour');
  config.set({ wheelTurnsPages: true, voiceInput: 'open' });
  assert.deepEqual(config.set({ keys: DEFAULT_KEYS, layoutKey: 'auto' }), DEFAULTS, 'every action back at its default keys stores none');
});

test('the global talk key is given the book\'s choice and its talk keys, at once and at every change', (t) => {
  const applied = [];
  const config = createWorkspaceConfig({ stateDir: stateDir(t), globalTalk: { apply: (choice) => applied.push(choice), status: () => ({ mode: applied.at(-1).globalTalk }) } });
  assert.deepEqual(applied, [{ globalTalk: 'off', keys: {} }]);
  config.set({ globalTalk: 'toggle', keys: { talk: ['Mod+Shift+T'] } });
  assert.deepEqual(applied.at(-1), { globalTalk: 'toggle', keys: { talk: ['Mod+Shift+T'] } });
  assert.deepEqual(config.globalTalkStatus(), { mode: 'toggle' });
  assert.equal(config.reset().globalTalk, 'toggle', 'resetting the look leaves it');
});

test('the keys, the wheel, the microphone and the talk key are the person\'s at this computer: kept apart from the book, the same in every book, and taken once from a book that has them when the computer has none', () => {
  const books = { a: new Map(), b: new Map() };
  const docOf = (book) => ({ read: () => { if (!books[book].has('c')) throw Error('none'); return books[book].get('c'); }, write: (value) => books[book].set('c', value) });
  let mine = null;
  const input = { read: () => mine, write: (values) => { mine = values; } };
  // A book from before keeps its keys and the microphone in the book: the computer has none yet, so it takes them.
  books.a.set('c', { lineHeight: 1.4, keys: { search: ['Mod+K'] }, voiceInput: 'hold', globalTalk: 'hold' });
  const a = createWorkspaceConfig({ doc: docOf('a'), input });
  assert.deepEqual(a.read().keys, { search: ['Mod+K'] });
  assert.deepEqual([mine.voiceInput, mine.globalTalk, mine.keys], ['hold', 'hold', { search: ['Mod+K'] }]);
  // A change goes to the computer, and the book keeps only its own.
  a.set({ layoutKey: 'alt', sizeKey: 'ctrl', lineHeight: 1.6 });
  assert.equal(mine.layoutKey, 'alt');
  assert.equal(books.a.get('c').lineHeight, 1.6);
  for (const key of INPUT) assert.equal(books.a.get('c')[key], undefined, key + ' is not the book\'s');
  // Another book, with keys of its own from before: the computer's are the ones that count.
  books.b.set('c', { lineHeight: 1.8, keys: { search: ['Mod+J'] }, voiceInput: 'open' });
  const b = createWorkspaceConfig({ doc: docOf('b'), input });
  assert.deepEqual([b.read().keys, b.read().voiceInput, b.read().layoutKey, b.read().lineHeight], [{ search: ['Mod+K'] }, 'hold', 'alt', 1.8]);
  // A change of the look alone does not write the computer's settings.
  let writes = 0;
  const counted = createWorkspaceConfig({ doc: docOf('b'), input: { read: () => mine, write: (values) => { writes++; mine = values; } } });
  counted.set({ lineHeight: 1.3 });
  assert.equal(writes, 0);
});
