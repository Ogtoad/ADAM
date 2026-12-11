// Themes: one stylesheet that restyles Adam through its tokens, role classes and states
// (renderer/DESIGN.md, "Theme contract"). Built-in themes are files in renderer/themes/; a book
// may keep its own (a team's) among its kept files under themes/, and one of those wins over a
// built-in of the same name. workspace.config.theme names the theme in use; the page and every
// widget frame load its text after their own stylesheets.
//
// A theme restyles the whole application, the approval buttons and warnings included, so one an
// agent writes is not usable as it arrives: it waits (under themes/pending/) until the user has
// looked at it and approved it in Settings. Only the user approves, declines or removes.
const fs = require('node:fs');
const path = require('node:path');

const BUILT_IN = path.join(__dirname, 'themes');
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
// The theme a new book starts in.
const DEFAULT = '1930s';
const MAX_BYTES = 2 * 1024 * 1024;   // room for an embedded font or two
const DENSITIES = ['regular', 'compact'];

const checkName = (name) => {
  if (typeof name !== 'string' || !NAME.test(name)) throw Error('A theme name is lowercase letters, digits and hyphens (up to 40), such as 1930s or dark; got ' + JSON.stringify(name));
  return name;
};

// The palettes a theme sheet offers: the names of its :root.palette-<name> blocks, in the order
// they first appear. A palette is another set of token values for the same rules; the sheet's own
// :root values are its default palette, which has no name.
const PALETTE = /\.palette-([a-z0-9][a-z0-9-]{0,39})(?![a-z0-9-])/g;
const palettesOf = (css) => [...new Set([...String(css).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(PALETTE)].map((match) => match[1]))];

// What a theme may say: values for tokens, and rules whose selectors name only role classes
// (h-*, is-*), the theme, density and palette classes, element types, states (:hover, [aria-…], …) and
// the root. Never a surface's own class or id, never anything fetched. Returns the problems.
function lintTheme(css) {
  const problems = [];
  // Read as the browser reads it: comments out, then CSS escapes (\75rl is url, .\66oo is .foo)
  // resolved, so nothing below can be spelt past.
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\\([0-9a-fA-F]{1,6})\s?|\\([^\n])/g, (_all, hex, char) => (hex ? String.fromCodePoint(Math.min(parseInt(hex, 16) || 0xfffd, 0x10ffff)) : char));
  if (/@import\b/i.test(text)) problems.push('@import is not allowed: a theme is one stylesheet');
  for (const [, inner] of text.matchAll(/url\(\s*([^)]*)\)/gi))
    if (!/^["']?data:/i.test(inner.trim())) problems.push('url(' + inner.trim().slice(0, 40) + ') is not allowed: embed files as data: URLs');
  // Outside the embedded data: URLs, nothing names a place to fetch from and nothing can end the
  // style element the sheet is placed in.
  const rest = text.replace(/url\(\s*["']?data:[^)]*\)/gi, 'url()');
  if (/\b(-webkit-)?image-set\s*\(|\bsrc\s*\(/i.test(rest)) problems.push('image-set() and src() are not allowed: embed files as data: URLs in url()');
  if (/[a-z][a-z0-9+.-]*:\/\//i.test(rest)) problems.push('An address (scheme://…) is not allowed: a theme fetches nothing');
  if (rest.includes('<')) problems.push('"<" is not allowed in a theme');
  // Every selector: the text before a "{" that is not an at-rule or a keyframe step.
  for (const [, prelude] of text.matchAll(/(?:^|[;{}])\s*([^;{}@]+?)\s*\{/g)) {
    if (/^(from|to|[\d.]+%)(\s*,\s*(from|to|[\d.]+%))*$/.test(prelude)) continue;
    for (const selector of prelude.split(',').map((part) => part.trim()).filter(Boolean)) {
      for (const [, name] of selector.matchAll(/\.([A-Za-z0-9_-]+)/g))
        if (!/^(h-|is-|theme-|density-|palette-)/.test(name)) problems.push(selector + ': .' + name + ' is a surface class; style its role class instead');
      if (/#[A-Za-z]/.test(selector.replace(/\[[^\]]*\]/g, ''))) problems.push(selector + ': ids are not allowed');
      for (const [, attribute] of selector.matchAll(/\[\s*([A-Za-z-]+)/g))
        if (!/^(aria-|open$|disabled$|hidden$|type$|role$)/.test(attribute)) problems.push(selector + ': [' + attribute + '] is not a state');
    }
  }
  return problems;
}

// files: the book's kept files seen from inside themes/ (within(kept, 'themes/')), or null.
function createThemes({ files = null, builtIn = BUILT_IN } = {}) {
  const builtIns = () => fs.readdirSync(builtIn).filter((file) => file.endsWith('.css')).map((file) => file.slice(0, -4)).filter((name) => NAME.test(name));
  const kept = () => (files ? files.list().map((item) => item.path).filter((file) => file.endsWith('.css')).map((file) => file.slice(0, -4)).filter((name) => NAME.test(name)) : []);
  const list = () => {
    const book = new Set(kept());
    const names = [...new Set([...builtIns(), ...book])].sort((a, b) => (a === DEFAULT ? -1 : b === DEFAULT ? 1 : a.localeCompare(b)));
    return names.map((name) => ({ name, source: book.has(name) ? 'book' : 'built-in', palettes: palettesOf(readQuietly(name)) }));
  };
  const readQuietly = (name) => { try { return read(name); } catch { return ''; } };
  const palettes = (name) => palettesOf(readQuietly(name));
  const has = (name) => NAME.test(String(name)) && list().some((theme) => theme.name === name);
  const read = (name) => {
    checkName(name);
    if (files?.exists(name + '.css')) return files.read(name + '.css').toString('utf8');
    const file = path.join(builtIn, name + '.css');
    if (!fs.existsSync(file)) throw Error('No theme ' + name + '. Themes: ' + list().map((theme) => theme.name).join(', '));
    return fs.readFileSync(file, 'utf8');
  };
  const save = (name, css) => {
    checkName(name);
    if (!files) throw Error('Themes can be kept only in an open book');
    if (typeof css !== 'string' || !css.trim()) throw Error('css must be the theme stylesheet');
    if (Buffer.byteLength(css) > MAX_BYTES) throw Error('A theme is at most ' + MAX_BYTES / 1024 / 1024 + ' MB, fonts included');
    const problems = lintTheme(css);
    if (problems.length) throw Error('This theme does not keep to the theme contract (DESIGN.md): ' + problems.slice(0, 8).join('; '));
    files.write(name + '.css', css);
    return { name, source: 'book' };
  };
  // A theme an agent offers: checked like any other, then kept apart until the user decides.
  const checked = (name, css) => {
    checkName(name);
    if (!files) throw Error('Themes can be kept only in an open book');
    if (typeof css !== 'string' || !css.trim()) throw Error('css must be the theme stylesheet');
    if (Buffer.byteLength(css) > MAX_BYTES) throw Error('A theme is at most ' + MAX_BYTES / 1024 / 1024 + ' MB, fonts included');
    const problems = lintTheme(css);
    if (problems.length) throw Error('This theme does not keep to the theme contract (DESIGN.md): ' + problems.slice(0, 8).join('; '));
  };
  const waiting = (name) => 'pending/' + name + '.css';
  const pending = () => (files ? files.list().map((item) => item.path).filter((file) => /^pending\/[a-z0-9][a-z0-9-]{0,39}\.css$/.test(file))
    .map((file) => file.slice(8, -4)).sort().map((name) => ({ name, replaces: has(name) ? (kept().includes(name) ? 'book' : 'built-in') : null })) : []);
  const request = (name, css) => {
    checked(name, css);
    files.write(waiting(name), css);
    return { name, pending: true };
  };
  const readPending = (name) => {
    checkName(name);
    if (!files?.exists(waiting(name))) throw Error('No theme ' + name + ' is waiting for approval');
    return files.read(waiting(name)).toString('utf8');
  };
  const approve = (name) => {
    const css = readPending(name);
    checked(name, css);
    files.write(name + '.css', css);
    files.remove(waiting(name));
    return { name, source: 'book' };
  };
  const decline = (name) => {
    readPending(name);
    files.remove(waiting(name));
    return { declined: name };
  };
  const remove = (name) => {
    checkName(name);
    if (!files?.exists(name + '.css')) throw Error('No theme ' + name + ' kept in this book' + (has(name) ? ' (built-in themes cannot be removed)' : ''));
    files.remove(name + '.css');
    return { removed: name };
  };
  return { list, has, read, palettes, save, remove, pending, request, readPending, approve, decline };
}

// current(): the theme name in effect (from the workspace config).
function registerThemes({ add, themes, current, setCurrent, notify = () => {} }) {
  const str = { type: 'string' };
  add('theme.list', {}, [], () => ({ current: current(), themes: themes.list(), pending: themes.pending() }),
    'The themes this workspace can use: built-in ones and the book\'s own, each with its palettes (other colourings of the same theme; none named is its default), and which is in effect. pending: themes offered and waiting for the user\'s approval, which cannot be chosen yet. Switch with workspace.configure { theme, palette }.');
  add('theme.read', { name: str, pending: { type: 'boolean' } }, [], ({ name, pending } = {}) => {
    if (pending) return { name, pending: true, css: themes.readPending(name) };
    const wanted = name ?? current();
    try { return { name: wanted, css: themes.read(wanted) }; }
    catch (error) { if (name !== undefined) throw error; return { name: DEFAULT, css: themes.read(DEFAULT) }; }
  }, 'The stylesheet of a theme (the one in effect if no name is given).');
  add('theme.save', { name: str, css: str }, ['name', 'css'], ({ name, css }) => {
    const offered = themes.request(name, css);
    notify({ type: 'theme.requested', payload: { name, replaces: themes.pending().find((item) => item.name === name)?.replaces ?? null } });
    return { ...offered, note: 'The theme is kept and waits for the user: it restyles the whole application, so they approve it in Settings, Canvas before it can be chosen. Tell them it is there; do not try to switch to it until theme.list shows it under themes.' };
  }, 'Offer a theme for this book: one stylesheet that sets token values (tokens.css names) and styles role classes (h-*, is-*) and their states, never a surface\'s own class, with any font embedded as a data: URL. Palettes are further :root.palette-<name> { … } blocks of token values; the :root values are the default palette. It is checked against that contract, then waits for the user to approve it in Settings, Canvas; until then it is listed under pending and cannot be chosen.');
  // The user's alone: no agent tool list holds these.
  add('theme.approve', { name: str }, ['name'], ({ name }) => {
    const approved = themes.approve(name);
    if (name === current()) notify({ type: 'workspace.theme.changed', payload: { name } });
    notify({ type: 'theme.decided', payload: { name, approved: true } });
    return approved;
  }, 'Approve a theme that is waiting, making it one of this book\'s themes. For the user only.');
  add('theme.decline', { name: str }, ['name'], ({ name }) => { const result = themes.decline(name); notify({ type: 'theme.decided', payload: { name, approved: false } }); return result; },
    'Decline and discard a theme that is waiting. For the user only.');
  add('theme.remove', { name: str }, ['name'], ({ name }) => {
    const removed = themes.remove(name);
    if (name === current()) {
      if (themes.has(name)) notify({ type: 'workspace.theme.changed', payload: { name } });
      else setCurrent(DEFAULT);
    }
    return removed;
  }, 'Remove a theme kept in this book. Built-in themes stay. For the user only.');
}

module.exports = { BUILT_IN, NAME, DEFAULT, DENSITIES, lintTheme, palettesOf, createThemes, registerThemes, checkName };
