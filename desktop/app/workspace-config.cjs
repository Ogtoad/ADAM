// How the workspace looks: column count, typefaces, sizes and text formatting. Stored per
// workspace, changed from the settings dialog or by an agent, and applied live by the renderer.
const path = require('node:path');

const { NAME: THEME_NAME, DEFAULT: DEFAULT_THEME, DENSITIES } = require('../ui/themes.cjs');

const FONTS = ['serif', 'sans', 'mono'];
const SCROLL_ADJUSTS = ['size', 'padding'];
// Key bindings (renderer/keys.mjs): the actions that can be bound, how a binding is written
// (Mod+Shift+P; Mod is Cmd on macOS and Ctrl elsewhere), and the key held to move and resize.
const KEY_ACTIONS = ['search', 'goto', 'processes', 'settings', 'undo', 'redo', 'bold', 'italic', 'underline', 'table.add-row', 'table.add-column', 'table.delete-row', 'table.delete-column', 'chapter.rename', 'talk'];
const KEY_BINDING = /^((?:(?:Mod|Ctrl|Meta|Alt|Shift)\+)*)(\S{1,16})$/;
const KEY_MODIFIERS = ['Mod', 'Ctrl', 'Meta', 'Alt', 'Shift'];
const MAX_BINDINGS = 3;
// The keys an action has unless the book says otherwise (renderer/keys.mjs DEFAULT_KEYS; a test
// holds the two equal). Only what differs from these is stored.
const DEFAULT_KEYS = Object.freeze({ search: ['Mod+F'], goto: ['Mod+P'], processes: ['Mod+Shift+P'], settings: ['Mod+,'], undo: ['Mod+Z'], redo: ['Mod+Shift+Z', 'Mod+Y'],
  bold: ['Mod+B'], italic: ['Mod+I'], underline: ['Mod+U'], 'table.add-row': [], 'table.add-column': [], 'table.delete-row': [], 'table.delete-column': [], 'chapter.rename': [], talk: ['F9'] });
// A binding in its one spelling (Shift+mod+p -> Mod+Shift+P), as keys.mjs normalize; null for
// what is none.
function keyBinding(text) {
  const found = typeof text === 'string' && KEY_BINDING.exec(text.trim().replace(/\b(mod|ctrl|meta|alt|shift)\+/gi, (_, name) => name[0].toUpperCase() + name.slice(1).toLowerCase() + '+'));
  if (!found) return null;
  const held = new Set(found[1].split('+').filter(Boolean));
  const key = found[2].length === 1 ? found[2].toUpperCase() : found[2];
  if (KEY_MODIFIERS.some((name) => name.toLowerCase() === key.toLowerCase()) || (key.length > 1 && key.includes('+'))) return null;
  return { held: KEY_MODIFIERS.filter((name) => held.has(name)), key };
}
// Why a binding cannot be used, or '' (keys.mjs refusal): a key one types with, or the clipboard's.
function keyRefusal({ held, key }) {
  if (!held.some((name) => name !== 'Shift') && !/^F\d{1,2}$/.test(key)) return 'needs Ctrl, Alt or the Command key (Mod), or to be a function key, so that it is not a key one types with';
  if (held.length === 1 && held[0] === 'Mod' && ['C', 'V', 'X', 'A'].includes(key)) return 'belongs to copy, paste, cut and select all';
  return '';
}
// The stored keys once a change is in: an action with its default keys is not stored, and no key
// may run two actions, the defaults of the actions left alone included.
function settleKeys(keys) {
  const stored = Object.fromEntries(Object.entries(keys).filter(([action, bindings]) => JSON.stringify(bindings) !== JSON.stringify(DEFAULT_KEYS[action])));
  const owner = new Map();
  for (const action of KEY_ACTIONS) {
    for (const binding of stored[action] ?? DEFAULT_KEYS[action]) {
      if (owner.has(binding)) throw Error('keys gives ' + binding + ' to two actions: ' + owner.get(binding) + ' and ' + action + '. Give ' + owner.get(binding) + ' other keys in the same change (an empty list for none)');
      owner.set(binding, action);
    }
  }
  return stored;
}
const LAYOUT_KEYS = ['auto', 'ctrl', 'alt', 'meta'];
const VOICE_INPUTS = ['open', 'hold'];
const GLOBAL_TALKS = ['off', 'hold', 'toggle'];   // global-talk.cjs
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
  // Layout containers, adjusted by the wheel with the layout key held (or here). Margins and gaps are multiples of the
  // normal, window-relative spacing, so 1 keeps the default look at every window size.
  pageWidth: 100,       // percent of the window the page area may use, centred
  pageMargin: 1,        // side margin of the page area
  columnGap: 1,         // gap between columns
  columnPadding: 0,     // inner padding of every column, in pixels
  // The page is fitted to the window (renderer/scale.mjs): as many pages side by side as show it
  // largest, whatever `columns` says, and the line spacing stretched or tightened a little so
  // that a page fills the window's height. Either can be turned off.
  autoColumns: true,
  stretchLines: true,
  // A node on the page that is moved or sized is drawn to the lines near it (the page's, a
  // soft grid's, the other nodes'), which are shown (canvas/layout/guides.mjs). Off: it goes
  // exactly where it is let go.
  alignGuides: true,
  // What the wheel with the layout key held changes over a container (the name is from when
  // that key was always Ctrl): 'size' (page width, column gap, panel height)
  // or 'padding' (page margin, column padding, panel padding).
  ctrlScrollAdjusts: 'size',
  // The theme stylesheet in use (themes.cjs: built-in or kept in the book), and how dense the
  // interface is.
  theme: DEFAULT_THEME,
  // One of the theme's palettes (themes.cjs palettesOf), or '' for its default colouring. It
  // belongs to the theme: choosing another theme goes back to ''.
  palette: '',
  density: 'regular',
  // Spelling while writing: on or off, and the languages checked together. No language named
  // means the system's own.
  spellcheck: true,
  spellLanguages: [],
  // Key bindings the user changed, by action; an action not named keeps its default, one with an
  // empty list has no key. layoutKey is the key held to move and resize: auto is Cmd on macOS
  // and Ctrl elsewhere. sizeKey is the key held with the wheel to change sizes: auto is Alt
  // (Option on macOS), or the layout key's auto when the layout key is Alt. They differ.
  keys: Object.freeze({}),
  layoutKey: 'auto',
  sizeKey: 'auto',
  // How the window behaves: whether the wheel over the page turns it, and whether the microphone
  // in a voice call is open, or on only while the talk key is held (hold to talk).
  wheelTurnsPages: true,
  voiceInput: 'open',
  // Whether the talk key also works while another program has the keyboard (global-talk.cjs):
  // off, hold (on while held) or toggle (each press turns the microphone on or off).
  globalTalk: 'off',
});
// A spell checker language as Chromium names them: en-GB, sv, pt-BR.
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const MAX_LANGUAGES = 5;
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
  autoColumns: flag,
  stretchLines: flag,
  alignGuides: flag,
  ctrlScrollAdjusts: choice(SCROLL_ADJUSTS),
  theme: (value, key) => {
    if (typeof value !== 'string' || !THEME_NAME.test(value)) throw Error(key + ' must be a theme name (lowercase letters, digits and hyphens), such as dark or 1930s');
    return value;
  },
  palette: (value, key) => {
    if (value !== '' && (typeof value !== 'string' || !THEME_NAME.test(value))) throw Error(key + ' must be the name of one of the theme\'s palettes (lowercase letters, digits and hyphens), or "" for its default colouring');
    return value;
  },
  density: choice(DENSITIES),
  spellcheck: flag,
  spellLanguages: (value, key) => {
    if (!Array.isArray(value) || value.length > MAX_LANGUAGES || value.some((code) => typeof code !== 'string' || !LANGUAGE.test(code)) || new Set(value).size !== value.length)
      throw Error(key + ' must be a list of up to ' + MAX_LANGUAGES + ' different language codes, such as ["en-GB", "sv"]; an empty list means the system language');
    return [...value];
  },
  keys: (value, key) => {
    const wrong = () => Error(key + ' must give, by action (' + KEY_ACTIONS.join(', ') + '), a list of up to ' + MAX_BINDINGS + ' bindings such as "Mod+Shift+P" (Mod is Cmd on macOS and Ctrl elsewhere; an empty list leaves the action without a key)');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw wrong();
    const result = {};
    for (const [action, bindings] of Object.entries(value)) {
      if (!KEY_ACTIONS.includes(action) || !Array.isArray(bindings) || bindings.length > MAX_BINDINGS) throw wrong();
      result[action] = [...new Set(bindings.map((binding) => {
        const parsed = keyBinding(binding);
        if (!parsed) throw wrong();
        const spelled = [...parsed.held, parsed.key].join('+');
        const refused = keyRefusal(parsed);
        if (refused) throw Error(key + ': ' + spelled + ' ' + refused);
        return spelled;
      }))];
    }
    return result;
  },
  layoutKey: choice(LAYOUT_KEYS),
  sizeKey: choice(LAYOUT_KEYS),
  wheelTurnsPages: flag,
  voiceInput: choice(VOICE_INPUTS),
  globalTalk: choice(GLOBAL_TALKS),
};

// Keep what validates and fall back to the default for the rest, so an old or hand-edited
// file never stops the workspace from opening.
function sanitize(input) {
  const result = { ...DEFAULTS };
  for (const [key, rule] of Object.entries(RULES)) {
    if (input?.[key] === undefined) continue;
    try { result[key] = rule(input[key], key); } catch {}
  }
  try { result.keys = settleKeys(result.keys); } catch { result.keys = {}; }
  if (sameHeldKey(result.layoutKey, result.sizeKey)) result.sizeKey = 'auto';
  return result;
}

// The key a choice of layoutKey or sizeKey is on this platform (ui/keys.mjs layoutKeyOf, sizeKeyOf).
const MAC = process.platform === 'darwin';
const layoutHeldKey = (choice) => (choice === 'auto' ? (MAC ? 'meta' : 'ctrl') : choice);
const sizeHeldKey = (choice, layout) => (choice === 'auto' ? (layoutHeldKey(layout) === 'alt' ? (MAC ? 'meta' : 'ctrl') : 'alt') : choice);
const sameHeldKey = (layout, size) => layoutHeldKey(layout) === sizeHeldKey(size, layout);

// The settings that are the person's at this computer, not the book's (createWorkspaceConfig input).
const INPUT = ['keys', 'layoutKey', 'sizeKey', 'wheelTurnsPages', 'voiceInput', 'globalTalk'];
const only = (values, keys) => Object.fromEntries(keys.filter((key) => values[key] !== undefined).map((key) => [key, values[key]]));

function merge(current, patch) {
  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.hasOwn(RULES, key)) throw Error('Unknown workspace setting ' + key);
    next[key] = RULES[key](value, key);
  }
  // keys names the actions to change: the others keep what they had.
  if (patch.keys !== undefined) next.keys = settleKeys({ ...current.keys, ...next.keys });
  if (sameHeldKey(next.layoutKey, next.sizeKey)) throw Error('layoutKey and sizeKey must be different keys');
  return next;
}

// themes: the theme store (themes.cjs), to refuse a theme that does not exist. A stored name
// whose theme went away is kept; the page then falls back to the default theme.
// spelling: the window's spell checker ({ available(), apply({ spellcheck, spellLanguages }) }):
// it is given the book's choice when the book opens and at every change, and a language it has
// no dictionary for is refused by name.
// globalTalk: the talk key outside the window ({ apply({ globalTalk, keys }), status() }), given
// the book's choice the same way.
// input: where the settings of the person at this computer are kept ({ read(), write(values) },
// read() null when nothing is kept yet): the keys, the key held to move and resize, the wheel,
// the microphone and the talk key (INPUT). They are the same in every book, so they are not
// the book's; a book that still holds some gives them once, to a computer that has none yet.
// Without input (a test, a tool), they are kept with the rest.
function createWorkspaceConfig({ stateDir, doc, input = null, notify = () => {}, themes = null, spelling = null, globalTalk = null }) {
  const store = require('../books/librorum-file.cjs').documentOf({ doc, file: stateDir && path.join(stateDir, 'workspace-config.json') });
  let current;
  let stored = null;
  try { stored = store.read(); current = sanitize(stored); }
  catch { current = { ...DEFAULTS }; }
  if (input) {
    let mine = null;
    try { mine = input.read(); } catch {}
    if (mine && typeof mine === 'object') current = { ...current, ...only(sanitize(mine), INPUT) };
    else { try { input.write(only(current, INPUT)); } catch {} }
  }
  const spell = (config) => { try { spelling?.apply({ spellcheck: config.spellcheck, spellLanguages: [...config.spellLanguages] }); } catch {} };
  const talk = (config) => { try { globalTalk?.apply({ globalTalk: config.globalTalk, keys: config.keys }); } catch {} };
  spell(current);
  talk(current);
  const write = (next) => {
    if (input) {
      if (INPUT.some((key) => JSON.stringify(next[key]) !== JSON.stringify(current[key]))) input.write(only(next, INPUT));
      store.write(Object.fromEntries(Object.entries(next).filter(([key]) => !INPUT.includes(key))));
    } else store.write(next);
    current = next;
    spell(current);
    talk(current);
    notify({ type: 'workspace.config.changed', payload: { config: { ...current } } });
    return { ...current };
  };
  return {
    read: () => ({ ...current }),
    set: (patch) => {
      if (themes && patch.theme !== undefined && patch.theme !== current.theme && !themes.has(patch.theme))
        throw Error('No theme ' + patch.theme + '. Themes: ' + themes.list().map((theme) => theme.name).join(', '));
      // A palette belongs to its theme: another theme starts in its own default colouring.
      if (patch.theme !== undefined && patch.theme !== current.theme && patch.palette === undefined) patch = { ...patch, palette: '' };
      if (themes && typeof patch.palette === 'string' && THEME_NAME.test(patch.palette) && patch.palette !== current.palette) {
        const theme = patch.theme ?? current.theme;
        const offered = themes.palettes(theme);
        if (!offered.includes(patch.palette)) throw Error('The theme ' + theme + (offered.length ? ' has no palette ' + patch.palette + '. Palettes: ' + offered.join(', ') : ' has no palettes') + '; "" is its default colouring');
      }
      if (spelling && patch.spellLanguages !== undefined) {
        const known = spelling.available();
        const unknown = Array.isArray(patch.spellLanguages) ? patch.spellLanguages.filter((code) => !known.includes(code)) : [];
        if (unknown.length) throw Error('No spelling dictionary for ' + unknown.join(', ') + '. Languages: ' + known.join(', '));
      }
      return write(merge(current, patch));
    },
    spellLanguagesAvailable: () => (spelling ? [...spelling.available()] : null),
    globalTalkStatus: () => (globalTalk ? globalTalk.status() : null),
    // The look goes back to the defaults; the user's keys and how the window behaves are not
    // part of the look and stay.
    reset: () => write({ ...DEFAULTS, spellcheck: current.spellcheck, spellLanguages: current.spellLanguages, ctrlScrollAdjusts: current.ctrlScrollAdjusts, keys: current.keys, layoutKey: current.layoutKey, sizeKey: current.sizeKey, wheelTurnsPages: current.wheelTurnsPages, voiceInput: current.voiceInput, globalTalk: current.globalTalk }),
  };
}

function registerWorkspaceConfig({ add, config, themes = null }) {
  const num = { type: 'number' };
  const int = { type: 'integer' };
  const bool = { type: 'boolean' };
  const font = { type: 'string', enum: FONTS };
  add('workspace.config', {}, [], () => ({ ...config.read(), choices: { fonts: [...FONTS], densities: [...DENSITIES], scrollAdjusts: [...SCROLL_ADJUSTS], maxSpellLanguages: MAX_LANGUAGES }, ...(themes ? { themes: themes.list().map((theme) => theme.name), palettes: themes.palettes(config.read().theme) } : {}), ...(config.globalTalkStatus() ? { globalTalkStatus: config.globalTalkStatus() } : {}), ...(config.spellLanguagesAvailable() ? { spellLanguagesAvailable: config.spellLanguagesAvailable() } : {}) }),
    'Read how the workspace is set up for reading and writing: number of columns, body and heading typeface, font size in pixels, line height, paragraph spacing, heading scale, justification and hyphenation, the layout containers (page width, page margin, column gap, column padding), the theme, its palette ("" is its default colouring; palettes: the ones it offers) and the density, and spelling (spellcheck on or off, spellLanguages: the languages checked while the user writes; empty means the system language), and the keys (keys: the bindings the user changed, by action; layoutKey: the key held to move and resize things; sizeKey: the key held with the wheel to change sizes) and how the window behaves (wheelTurnsPages: whether the wheel over the page turns it; voiceInput: open, or hold when the microphone in a call is on only while the talk key is held; globalTalk: off, hold or toggle, whether the talk key also works while another program has the keyboard, with globalTalkStatus saying which keys the system gave). themes lists the theme names that can be chosen, spellLanguagesAvailable the language codes that can, choices the values the fixed lists take.');
  add(
    'workspace.configure',
    { columns: int, font, headingFont: font, fontSize: num, lineHeight: num, paragraphSpacing: num, headingScale: num,
      justify: bool, hyphenate: bool, pageWidth: num, pageMargin: num, columnGap: num, columnPadding: num,
      autoColumns: bool, stretchLines: bool, alignGuides: bool, ctrlScrollAdjusts: { type: 'string', enum: SCROLL_ADJUSTS }, theme: { type: 'string' }, palette: { type: 'string' }, density: { type: 'string', enum: DENSITIES },
      spellcheck: bool, spellLanguages: { type: 'array', items: { type: 'string' } },
      keys: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } }, layoutKey: { type: 'string', enum: LAYOUT_KEYS }, sizeKey: { type: 'string', enum: LAYOUT_KEYS },
      wheelTurnsPages: bool, voiceInput: { type: 'string', enum: VOICE_INPUTS }, globalTalk: { type: 'string', enum: GLOBAL_TALKS }, reset: bool },
    [],
    ({ reset, ...patch }) => {
      if (reset) config.reset();
      // A number of columns asked for is the number shown: the window no longer chooses it.
      if (patch.columns !== undefined && patch.autoColumns === undefined) patch.autoColumns = false;
      return Object.keys(patch).length || !reset ? config.set(patch) : config.read();
    },
    'Change how the workspace looks, live. Give only what should change: columns (1 to 6), font and headingFont (serif, sans or mono), fontSize in pixels (11 to 28), lineHeight (1.1 to 2.2), paragraphSpacing in em (0 to 2.5), headingScale (0.7 to 1.6, 1 is normal), justify, hyphenate; pageWidth in percent of the window (40 to 100), pageMargin and columnGap as multiples of the normal spacing (0 to 4, 1 is normal), columnPadding in pixels (0 to 80), autoColumns (true: the window shows as many pages side by side as show the page largest, two columns to a page, whatever columns says; giving columns turns it off) and stretchLines (true: the line spacing is stretched or tightened by up to about a tenth so a page fills the window\'s height; what is on a page stays the same), alignGuides (true: on a free canvas a block or a widget that is moved or sized is drawn to the lines near it, the page\'s edges and middle, a soft grid of twelve columns and the other things\' edges, and the line is shown; false: it goes exactly where it is let go), ctrlScrollAdjusts (no longer used); theme (a theme name from workspace.config themes, such as dark or 1930s: the whole look, applied to the page and to widgets); palette (one of the theme\'s palettes, from workspace.config palettes or theme.list, or "" for its default colouring; choosing a theme without one goes back to ""); density (regular or compact: the spacing and control height of the interface). spellcheck (true or false: mark misspelled words while the user writes) and spellLanguages (up to 5 codes from workspace.config spellLanguagesAvailable, such as ["en-GB", "sv"], checked together; [] for the system language). keys (the user\'s key bindings by action: ' + KEY_ACTIONS.join(', ') + '; give the actions to change, each with its whole list of up to 3 such as ["Mod+Shift+P"], where Mod is Cmd on macOS and Ctrl elsewhere; an action left out keeps what it has, [] leaves one without a key, a key needs Ctrl, Alt or Mod or is a function key, and no key may run two actions; change them only when the user asks) and layoutKey (auto, ctrl, alt or meta: the key held to move things and resize them by their edges; auto is Cmd on macOS and Ctrl elsewhere) and sizeKey (auto, ctrl, alt or meta: the key held with the wheel to change the size of what is under the pointer or the room around it; auto is Alt, Option on macOS; it must differ from layoutKey), and how the window behaves: wheelTurnsPages (true or false: whether the wheel over the page turns it) and voiceInput (open: the microphone is on through a call; hold: only while the talk key is held) and globalTalk (off, hold or toggle: whether the talk key also works outside Adam\'s window, which takes that key from other programs; set it only when the user asks). reset: true restores the defaults of the look first (the keys stay). Returns the settings now in effect.',
  );
}

module.exports = { DEFAULTS, DEFAULT_KEYS, DENSITIES, KEY_ACTIONS, LAYOUT_KEYS, VOICE_INPUTS, GLOBAL_TALKS, MAX_BINDINGS, INPUT, merge, createWorkspaceConfig, registerWorkspaceConfig };
