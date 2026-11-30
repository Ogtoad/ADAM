// How the workspace looks: column count, typefaces, sizes and text formatting. Stored per
// workspace, changed from the settings dialog or by an agent, and applied live by the renderer.
const fs = require('node:fs');
const path = require('node:path');

const { NAME: THEME_NAME, DEFAULT: DEFAULT_THEME, DENSITIES } = require('./themes.cjs');

const FONTS = ['serif', 'sans', 'mono'];
const SCROLL_ADJUSTS = ['size', 'padding'];
const DEFAULTS = Object.freeze({
  columns: 4,
  font: 'serif',
  headingFont: 'serif',
  fontSize: 16,
  lineHeight: 1.58,
  paragraphSpacing: 0.78,
  headingScale: 1,
  justify: false,
  hyphenate: true,
  // Layout containers, adjusted by Ctrl+scroll (or here). Margins and gaps are multiples of the
  // normal, window-relative spacing, so 1 keeps the default look at every window size.
  pageWidth: 100,       // percent of the window the page area may use, centred
  pageMargin: 1,        // side margin of the page area
  columnGap: 1,         // gap between columns
  columnPadding: 0,     // inner padding of every column, in pixels
  // What Ctrl+scroll over a container changes: 'size' (page width, column gap, panel height)
  // or 'padding' (page margin, column padding, panel padding).
  ctrlScrollAdjusts: 'size',
  // The theme stylesheet in use (themes.cjs: built-in or kept in the book), and how dense the
  // interface is.
  theme: DEFAULT_THEME,
  density: 'regular',
});
const number = (min, max, integer = false) => (value, key) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
    throw Error(key + ' must be ' + (integer ? 'a whole number' : 'a number') + ' from ' + min + ' to ' + max);
  return value;
};
const choice = (options) => (value, key) => {
  if (!options.includes(value)) throw Error(key + ' must be one of: ' + options.join(', '));
  return value;
};
const flag = (value, key) => {
  if (typeof value !== 'boolean') throw Error(key + ' must be true or false');
  return value;
};
const RULES = {
  columns: number(1, 6, true),
  font: choice(FONTS),
  headingFont: choice(FONTS),
  fontSize: number(11, 28),
  lineHeight: number(1.1, 2.2),
  paragraphSpacing: number(0, 2.5),
  headingScale: number(0.7, 1.6),
  justify: flag,
  hyphenate: flag,
  pageWidth: number(40, 100),
  pageMargin: number(0, 4),
  columnGap: number(0, 4),
  columnPadding: number(0, 80),
  ctrlScrollAdjusts: choice(SCROLL_ADJUSTS),
  theme: (value, key) => {
    if (typeof value !== 'string' || !THEME_NAME.test(value)) throw Error(key + ' must be a theme name (lowercase letters, digits and hyphens), such as dark or 1930s');
    return value;
  },
  density: choice(DENSITIES),
};

// Keep what validates and fall back to the default for the rest, so an old or hand-edited
// file never stops the workspace from opening.
function sanitize(input) {
  const result = { ...DEFAULTS };
  for (const [key, rule] of Object.entries(RULES)) {
    if (input?.[key] === undefined) continue;
    try { result[key] = rule(input[key], key); } catch {}
  }
  return result;
}

function merge(current, patch) {
  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(RULES, key)) throw Error('Unknown workspace setting ' + key);
    next[key] = RULES[key](value, key);
  }
  return next;
}

// themes: the theme store (themes.cjs), to refuse a theme that does not exist. A stored name
// whose theme went away is kept; the page then falls back to the default theme.
function createWorkspaceConfig({ stateDir, doc, notify = () => {}, themes = null }) {
  const store = require('./librorum-file.cjs').documentOf({ doc, file: stateDir && path.join(stateDir, 'workspace-config.json') });
  let current;
  try { current = sanitize(store.read()); }
  catch { current = { ...DEFAULTS }; }
  const write = (next) => {
    store.write(next);
    current = next;
    notify({ type: 'workspace.config.changed', payload: { config: { ...current } } });
    return { ...current };
  };
  return {
    read: () => ({ ...current }),
    set: (patch) => {
      if (themes && patch.theme !== undefined && patch.theme !== current.theme && !themes.has(patch.theme))
        throw Error('No theme ' + patch.theme + '. Themes: ' + themes.list().map((theme) => theme.name).join(', '));
      return write(merge(current, patch));
    },
    reset: () => write({ ...DEFAULTS }),
  };
}

function registerWorkspaceConfig({ add, config, themes = null }) {
  const num = { type: 'number' };
  const int = { type: 'integer' };
  const bool = { type: 'boolean' };
  const font = { type: 'string', enum: FONTS };
  add('workspace.config', {}, [], () => ({ ...config.read(), ...(themes ? { themes: themes.list().map((theme) => theme.name) } : {}) }),
    'Read how the workspace is set up for reading and writing: number of columns, body and heading typeface, font size in pixels, line height, paragraph spacing, heading scale, justification and hyphenation, the layout containers (page width, page margin, column gap, column padding, what Ctrl+scroll adjusts), the theme and the density. themes lists the theme names that can be chosen.');
  add(
    'workspace.configure',
    { columns: int, font, headingFont: font, fontSize: num, lineHeight: num, paragraphSpacing: num, headingScale: num,
      justify: bool, hyphenate: bool, pageWidth: num, pageMargin: num, columnGap: num, columnPadding: num,
      ctrlScrollAdjusts: { type: 'string', enum: SCROLL_ADJUSTS }, theme: { type: 'string' }, density: { type: 'string', enum: DENSITIES }, reset: bool },
    [],
    ({ reset, ...patch }) => {
      if (reset) config.reset();
      return Object.keys(patch).length || !reset ? config.set(patch) : config.read();
    },
    'Change how the workspace looks, live. Give only what should change: columns (1 to 6), font and headingFont (serif, sans or mono), fontSize in pixels (11 to 28), lineHeight (1.1 to 2.2), paragraphSpacing in em (0 to 2.5), headingScale (0.7 to 1.6, 1 is normal), justify, hyphenate; pageWidth in percent of the window (40 to 100), pageMargin and columnGap as multiples of the normal spacing (0 to 4, 1 is normal), columnPadding in pixels (0 to 80), ctrlScrollAdjusts (size or padding: whether Ctrl+scroll over a container changes its size or its padding); theme (a theme name from workspace.config themes, such as dark or 1930s: the whole look, applied to the page and to widgets); density (regular or compact: the spacing and control height of the interface). reset: true restores the defaults first. Returns the settings now in effect.',
  );
}

module.exports = { DEFAULTS, FONTS, SCROLL_ADJUSTS, DENSITIES, sanitize, merge, createWorkspaceConfig, registerWorkspaceConfig };
