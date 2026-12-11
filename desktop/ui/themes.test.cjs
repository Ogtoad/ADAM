const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createThemes, lintTheme, BUILT_IN } = require('./themes.cjs');
const { folderFiles } = require('../books/librorum-file.cjs');
const { createWorkspaceConfig } = require('../app/workspace-config.cjs');
const { frameDocument } = require('../widgets/widget-frame.cjs');

const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'themes-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })); return dir; };

test('the built-in themes are the files in renderer/themes, the default first, and each keeps to the contract', () => {
  const themes = createThemes();
  const names = themes.list().map((theme) => theme.name);
  assert.equal(names[0], '1930s', 'the default theme leads the list');
  for (const name of ['dark', '1930s', 'plain']) assert(names.includes(name), name);
  for (const file of fs.readdirSync(BUILT_IN).filter((name) => name.endsWith('.css')))
    assert.deepEqual(lintTheme(fs.readFileSync(path.join(BUILT_IN, file), 'utf8')), [], file);
});

test('a theme may style roles, states and tokens, never a surface class, an id or anything fetched', () => {
  assert.deepEqual(lintTheme(':root { --ink: #fff; } :root .h-button:is(:hover, :focus-visible), .h-tab[aria-selected="true"] { color: var(--ink); } @keyframes x { from { opacity: 0; } to { opacity: 1; } } @media (prefers-reduced-motion: reduce) { .is-busy { cursor: progress; } }'), []);
  assert.match(lintTheme('.panel-head { color: red; }').join(), /surface class/);
  assert.match(lintTheme('#canvas { color: red; }').join(), /ids are not allowed/);
  assert.match(lintTheme('.h-card { background: url(https://example.com/x.png); }').join(), /embed files/);
  assert.match(lintTheme('@import "x.css";').join(), /@import/);
  assert.match(lintTheme('.h-card[data-kind="x"] { color: red; }').join(), /not a state/);
  assert.deepEqual(lintTheme('@font-face { font-family: "T"; src: url(data:font/woff2;base64,AAAA) format("woff2"); }'), []);
});

test('a book keeps its own themes, which win over a built-in of the same name; built-ins cannot be removed', (t) => {
  const files = folderFiles(temp(t));
  const themes = createThemes({ files });
  assert.throws(() => themes.save('Team Theme', ':root{}'), /lowercase letters/);
  assert.throws(() => themes.save('team', '.menu { color: red; }'), /theme contract/);
  assert.deepEqual(themes.save('team', ':root { --ink: #eee; }'), { name: 'team', source: 'book' });
  assert.deepEqual(themes.list().find((theme) => theme.name === 'team'), { name: 'team', source: 'book', palettes: [] });
  themes.save('dark', ':root { --ink: #ddd; }');
  assert.match(themes.read('dark'), /#ddd/);
  assert.equal(themes.list().find((theme) => theme.name === 'dark').source, 'book');
  themes.remove('dark');
  assert.doesNotMatch(themes.read('dark'), /#ddd/);
  assert.throws(() => themes.remove('1930s'), /built-in themes cannot be removed/);
  assert.throws(() => themes.read('../tokens'), /lowercase letters/);
});

test('the workspace config names the theme and the density, and refuses a theme that does not exist', (t) => {
  const themes = createThemes({ files: folderFiles(temp(t)) });
  const config = createWorkspaceConfig({ stateDir: temp(t), themes });
  assert.equal(config.read().theme, '1930s', 'a new book starts in the default theme');
  assert.equal(config.read().density, 'regular');
  assert.equal(config.set({ theme: 'plain', density: 'compact' }).theme, 'plain');
  assert.throws(() => config.set({ theme: 'nope' }), /No theme nope\. Themes: 1930s/);
  assert.throws(() => config.set({ theme: '../x' }), /theme name|No theme/);
  assert.throws(() => config.set({ density: 'roomy' }), /density must be one of/);
});

test('a theme offers palettes as :root.palette-<name> blocks; the config takes one of its own, and another theme starts in its default colouring', (t) => {
  const { palettesOf } = require('./themes.cjs');
  const sheet = ':root { --ink: #eee; }\n/* .palette-notme in a comment */\n:root.palette-olive { --ink: #dde; }\n:root.palette-olive .h-button { color: var(--ink); }\n:root.palette-dusk-2 { --ink: #ccd; }';
  assert.deepEqual(palettesOf(sheet), ['olive', 'dusk-2']);
  assert.deepEqual(lintTheme(sheet), [], 'palette classes are the theme\'s to use');
  const files = folderFiles(temp(t));
  const themes = createThemes({ files });
  themes.save('team', sheet);
  assert.deepEqual(themes.list().find((theme) => theme.name === 'team').palettes, ['olive', 'dusk-2']);
  assert.deepEqual(themes.list().find((theme) => theme.name === 'plain').palettes, []);
  assert.deepEqual(themes.palettes('spool'), ['olive'], 'the built-in spool has its olive palette');
  const config = createWorkspaceConfig({ stateDir: temp(t), themes });
  assert.equal(config.read().palette, '', 'a book starts in the theme\'s default colouring');
  assert.equal(config.set({ theme: 'team', palette: 'olive' }).palette, 'olive');
  assert.equal(config.set({ density: 'compact' }).palette, 'olive', 'other changes keep it');
  assert.throws(() => config.set({ palette: 'rose' }), /The theme team has no palette rose\. Palettes: olive, dusk-2/);
  assert.throws(() => config.set({ palette: 'Olive!' }), /palette must be the name/);
  assert.equal(config.set({ theme: 'plain' }).palette, '', 'another theme starts in its own colouring');
  assert.throws(() => config.set({ palette: 'olive' }), /The theme plain has no palettes/);
  assert.equal(config.set({ theme: 'team', palette: 'dusk-2' }).palette, 'dusk-2', 'a theme and its palette in one change');
  assert.equal(config.set({ palette: '' }).palette, '');
});

test('a widget frame carries the theme in effect after its own styles, with its classes on <html>', () => {
  const doc = frameDocument({ panelId: 'p', html: '<p class="h-title">x</p>', script: 'root.textContent = 1;', theme: { name: '1930s', css: ':root { --ink: #abcdef; }', density: 'compact' } });
  assert.match(doc, /<html class="theme-1930s density-compact">/);
  assert(doc.indexOf('.h-title') < doc.indexOf('--ink: #abcdef'), 'the theme comes after the shared classes');
  assert.match(doc, /message\.type === 'theme'/);
  assert.match(frameDocument({ panelId: 'p', html: '', script: 'x' }), /<html class="">/);
  assert.match(frameDocument({ panelId: 'p', html: '', script: 'x', theme: { name: 'spool', css: '', palette: 'olive', density: 'regular' } }), /<html class="theme-spool palette-olive density-regular">/);
});

test('a theme an agent offers waits for the user: it cannot be chosen until approved, and only the user decides', async (t) => {
  const { Commands } = require('../access/commands.cjs');
  const { registerThemes } = require('./themes.cjs');
  const { createWorkspaceConfig } = require('../app/workspace-config.cjs');
  const files = folderFiles(temp(t));
  const themes = createThemes({ files });
  const store = new Map();
  const config = createWorkspaceConfig({ doc: { read: () => { if (!store.has('c')) throw Error('none'); return store.get('c'); }, write: (value) => store.set('c', value) }, themes });
  const commands = new Commands();
  const events = [];
  registerThemes({ add: (...args) => commands.add(...args), themes, current: () => config.read().theme, setCurrent: theme => config.set({ theme }), notify: (event) => events.push(event) });
  const user = { id: 'local-owner', grants: new Set(commands.handlers.keys()) };
  const { workerTools } = require('../app/workspace.cjs');
  const { VOICE_COMMANDS } = require('../agents/voice/voice-tools.cjs');
  const agent = { id: 'agent', grants: new Set(['theme.list', 'theme.read', 'theme.save']) };

  await assert.rejects(commands.call('theme.save', { name: 'team', css: '.menu { color: red; }' }, agent), /theme contract/);
  const offered = await commands.call('theme.save', { name: 'team', css: ':root { --ink: #eee; }' }, agent);
  assert.deepEqual([offered.name, offered.pending], ['team', true]);
  assert.match(offered.note, /approve it in Settings/);
  assert.equal(events.at(-1).type, 'theme.requested');
  let listed = await commands.call('theme.list', {}, agent);
  assert.deepEqual(listed.pending, [{ name: 'team', replaces: null }]);
  assert(!listed.themes.some((theme) => theme.name === 'team'), 'not among the usable themes');
  assert.throws(() => config.set({ theme: 'team' }), /No theme team/, 'and it cannot be switched to');
  await assert.rejects(commands.call('theme.approve', { name: 'team' }, agent), /No permission for theme.approve/);
  // An offer to replace a theme in use leaves the one in use as it is until approved.
  await commands.call('theme.save', { name: 'dark', css: ':root { --ink: #123456; }' }, agent);
  assert.doesNotMatch(themes.read('dark'), /#123456/);
  assert.deepEqual((await commands.call('theme.list', {}, agent)).pending.find((item) => item.name === 'dark'), { name: 'dark', replaces: 'built-in' });
  assert.match((await commands.call('theme.read', { name: 'team', pending: true }, user)).css, /#eee/);

  assert.deepEqual(await commands.call('theme.approve', { name: 'team' }, user), { name: 'team', source: 'book' });
  listed = await commands.call('theme.list', {}, agent);
  assert(listed.themes.some((theme) => theme.name === 'team') && !listed.pending.some((item) => item.name === 'team'));
  assert.equal(config.set({ theme: 'team' }).theme, 'team');
  assert.deepEqual(await commands.call('theme.decline', { name: 'dark' }, user), { declined: 'dark' });
  assert.doesNotMatch(themes.read('dark'), /#123456/);
  await assert.rejects(commands.call('theme.approve', { name: 'dark' }, user), /No theme dark is waiting/);
  await commands.call('theme.remove', { name: 'team' }, user);
  assert.equal(config.read().theme, '1930s');
  // No agent tool list holds the user's decisions.
  const { publicTools } = require('../app/workspace.cjs');
  for (const list of [workerTools, publicTools, Object.values(VOICE_COMMANDS)])
    for (const operation of ['theme.approve', 'theme.decline', 'theme.remove']) assert(!list.includes(operation), operation + ' is for the user only');
});

test('the theme contract cannot be spelt past with CSS escapes, image-set, an address or markup', () => {
  assert.match(lintTheme('.h-a { background: \\75rl(https://example.com/x); }').join(), /embed files|address/);
  assert.match(lintTheme('.h-a { background: image-set("https://example.com/x" 1x); }').join(), /image-set/);
  assert.match(lintTheme('@\\69mport "https://example.com/x.css";').join(), /@import/);
  assert.match(lintTheme('.\\66ooter-approve { display: none; }').join(), /surface class/);
  assert.match(lintTheme('.h-button::after { content: "<</style/style><script>1</script>"; }').join(), /"<" is not allowed/);
  assert.deepEqual(lintTheme('.h-link::after { content: "\\2198"; }'), [], 'an escaped character in a string is fine');
});
