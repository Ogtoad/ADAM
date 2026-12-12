// The window's key bindings: which keys run which action, and which key is held to move and
// resize things on the page (the layout key). Both are kept with the workspace's settings
// (workspace-config.cjs: keys, layoutKey) and changed in Settings, Input.
//
// A binding is written as its modifiers and one key: Mod+Shift+P. Mod is the platform's own
// command key (Cmd on macOS, Ctrl elsewhere), so one default serves every platform; Ctrl and Meta
// name those keys themselves. The key is the character it types, in upper case (Z, the comma), or
// its name (F2, Enter). Where a key types no Latin letter (another script, or Alt on a Mac) its
// place on the keyboard is used instead.

// The actions that can be bound, in the order Settings lists them.
export const ACTIONS = [
  ['search', 'Find in the book'],
  ['goto', 'Go to a chapter, page or heading'],
  ['processes', 'Open Activity'],
  ['settings', 'Open Settings'],
  ['undo', 'Undo'],
  ['redo', 'Redo'],
  ['bold', 'Bold'],
  ['italic', 'Italic'],
  ['underline', 'Underline'],
  ['table.add-row', 'Add row below'],
  ['table.add-column', 'Add column after'],
  ['table.delete-row', 'Delete row'],
  ['table.delete-column', 'Delete column'],
  ['chapter.rename', 'Rename chapter'],
  ['talk', 'Talk to the voice assistant (held)'],
];
export const DEFAULT_KEYS = Object.freeze({
  search: ['Mod+F'],
  goto: ['Mod+P'],
  processes: ['Mod+Shift+P'],
  settings: ['Mod+,'],
  undo: ['Mod+Z'],
  redo: ['Mod+Shift+Z', 'Mod+Y'],
  bold: ['Mod+B'],
  italic: ['Mod+I'],
  underline: ['Mod+U'],
  'table.add-row': [],
  'table.add-column': [],
  'table.delete-row': [],
  'table.delete-column': [],
  'chapter.rename': [],
  talk: ['F9'],
});
export const MAX_BINDINGS = 3;   // per action
export const LAYOUT_KEYS = ['auto', 'ctrl', 'alt', 'meta'];
// The size key: held with the wheel over something to change its size or the room around it.
// auto is Alt (Option on a Mac).
export const SIZE_KEYS = LAYOUT_KEYS;
// How the window behaves, beside its keys (workspace-config.cjs): whether the wheel turns the
// page, and whether the microphone in a call is open or only on while the talk key is held.
export const VOICE_INPUTS = ['open', 'hold'];
export const GLOBAL_TALKS = ['off', 'hold', 'toggle'];
export const DEFAULT_BEHAVIOUR = Object.freeze({ wheelTurnsPages: true, voiceInput: 'open' });

const MODIFIERS = ['Mod', 'Ctrl', 'Meta', 'Alt', 'Shift'];
const BINDING = /^((?:(?:Mod|Ctrl|Meta|Alt|Shift)\+)*)(.+)$/;
const ALONE = ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS', 'Dead', 'Unidentified', 'Process', 'CapsLock'];
const HELD = { ctrl: { flag: 'ctrlKey', key: 'Control' }, alt: { flag: 'altKey', key: 'Alt' }, meta: { flag: 'metaKey', key: 'Meta' } };

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

// 'Shift+mod+p' -> 'Mod+Shift+P'; null for what is no binding.
export function normalize(text) {
  const found = typeof text === 'string' && BINDING.exec(text.trim().replace(/\b(mod|ctrl|meta|alt|shift)\+/gi, (_, name) => name[0].toUpperCase() + name.slice(1).toLowerCase() + '+'));
  if (!found) return null;
  const held = new Set(found[1].split('+').filter(Boolean));
  const key = found[2].length === 1 ? found[2].toUpperCase() : found[2];
  if (/\s/.test(key) || MODIFIERS.includes(key) || (key.length > 1 && key.includes('+'))) return null;
  return [...MODIFIERS.filter(name => held.has(name)), key].join('+');
}

// The key of a key event as a binding names it; null for a modifier pressed alone.
function keyName({ key = '', code = '' }) {
  if (ALONE.includes(key)) return null;
  if (/^Key[A-Z]$/.test(code) && !/^[a-z]$/i.test(key)) return code.slice(3);
  if (/^Digit\d$/.test(code) && !/^[!-~]$/.test(key)) return code.slice(5);
  if (key === ' ') return 'Space';
  return key.length === 1 ? key.toUpperCase() : key || null;
}

// The binding a key event is, on this platform; null while only modifiers are down.
export function bindingOf(event, mac = isMac()) {
  const key = keyName(event);
  if (!key) return null;
  const held = [];
  if (mac ? event.metaKey : event.ctrlKey) held.push('Mod');
  if (mac && event.ctrlKey) held.push('Ctrl');
  if (!mac && event.metaKey) held.push('Meta');
  if (event.altKey) held.push('Alt');
  if (event.shiftKey) held.push('Shift');
  return [...held, key].join('+');
}

// Why a binding cannot be used, or '' when it can: it must not be a key that types, and the
// clipboard's own keys stay the clipboard's.
export function refusal(binding) {
  const parts = binding.split('+');
  const key = binding.endsWith('++') ? '+' : parts.at(-1);
  const held = parts.slice(0, binding.endsWith('++') ? -2 : -1);
  if (!held.some(name => name !== 'Shift') && !/^F\d{1,2}$/.test(key)) return 'A shortcut needs Ctrl, Alt or the Command key (or is a function key), so that it is not a key you type with.';
  if (held.length === 1 && held[0] === 'Mod' && ['C', 'V', 'X', 'A'].includes(key)) return shown(binding) + ' belongs to copy, paste, cut and select all.';
  return '';
}

// A binding as the user reads it: Ctrl+Shift+P, or ⇧⌘P on a Mac.
export function shown(binding, mac = isMac()) {
  const found = BINDING.exec(binding);
  if (!found) return binding;
  const held = found[1].split('+').filter(Boolean);
  const key = found[2] === ',' ? (mac ? ',' : 'comma') : found[2];
  if (!mac) return [...held.map(name => name === 'Mod' ? 'Ctrl' : name === 'Meta' ? 'Super' : name), key].join('+');
  const signs = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘', Meta: '⌘' };
  return ['Ctrl', 'Alt', 'Shift', 'Mod', 'Meta'].filter(name => held.includes(name)).map(name => signs[name]).join('') + key;
}

// The stored choice over the defaults: an action the store does not name keeps its default, and
// an action stored with no keys has none.
export function resolveKeys(stored) {
  const keys = {};
  for (const [action] of ACTIONS) {
    const own = Array.isArray(stored?.[action]) ? stored[action].map(normalize).filter(Boolean).slice(0, MAX_BINDINGS) : null;
    keys[action] = own ?? [...DEFAULT_KEYS[action]];
  }
  return keys;
}
export const actionFor = (keys, binding) => ACTIONS.map(([action]) => action).find(action => keys[action]?.includes(binding)) ?? null;

// ----- what the window runs with now (main.mjs gives it the workspace's settings as they change)
let current = resolveKeys(null);
let layout = 'auto';
let size = 'auto';
let behaviour = { ...DEFAULT_BEHAVIOUR };
const changed = new Set();
export function configureKeys({ keys, layoutKey, sizeKey, wheelTurnsPages, voiceInput } = {}) {
  current = resolveKeys(keys);
  layout = LAYOUT_KEYS.includes(layoutKey) ? layoutKey : 'auto';
  size = SIZE_KEYS.includes(sizeKey) ? sizeKey : 'auto';
  behaviour = { wheelTurnsPages: wheelTurnsPages !== false, voiceInput: VOICE_INPUTS.includes(voiceInput) ? voiceInput : 'open' };
  for (const tell of changed) tell();
}
export const onKeysChanged = tell => { changed.add(tell); return () => changed.delete(tell); };
export const behaviourNow = () => behaviour;
// The action a key event asks for, or null.
export const actionOf = event => { const binding = bindingOf(event); return binding ? actionFor(current, binding) : null; };
// The first key of an action, to show beside it in a menu ('' when it has none).
export const hint = action => current[action]?.[0] ? shown(current[action][0]) : '';

// The layout key: held to move and resize things. auto is Cmd on a Mac (where Ctrl with a click
// is a right-click) and Ctrl elsewhere.
export const layoutKeyOf = (choice = layout, mac = isMac()) => HELD[choice === 'auto' ? (mac ? 'meta' : 'ctrl') : choice] ?? HELD.ctrl;
export const layoutHeld = event => event[layoutKeyOf().flag] === true;
export const isLayoutKey = event => event.key === layoutKeyOf().key;
const nameOf = (key, mac) => key === 'Control' ? 'Ctrl' : key === 'Alt' ? (mac ? 'Option' : 'Alt') : mac ? 'Cmd' : 'Super';
export function layoutKeyName(choice = layout, mac = isMac()) { return nameOf(layoutKeyOf(choice, mac).key, mac); }

// The size key: held with the wheel to change the size of what is under the pointer (or the room
// around it). auto is Alt, Option on a Mac.
// (Not the layout key: with that one on Alt, auto is the key the layout key's auto would be.)
export const sizeKeyOf = (choice = size, mac = isMac(), layoutChoice = layout) =>
  HELD[choice === 'auto' ? (layoutKeyOf(layoutChoice, mac).key === 'Alt' ? (mac ? 'meta' : 'ctrl') : 'alt') : choice] ?? HELD.alt;
export const sizeHeld = event => event[sizeKeyOf().flag] === true;
export const isSizeKey = event => event.key === sizeKeyOf().key;
export function sizeKeyName(choice = size, mac = isMac(), layoutChoice = layout) { return nameOf(sizeKeyOf(choice, mac, layoutChoice).key, mac); }
// Whether two choices are the same key on this platform (the two keys must differ).
export const sameKey = (layoutChoice, sizeChoice, mac = isMac()) => layoutKeyOf(layoutChoice, mac).key === sizeKeyOf(sizeChoice, mac, layoutChoice).key;

// A held action: `start` when its key goes down, `end` when that key comes up (or the window
// loses the keyboard, or the Command key comes up). The key's repeats while held are swallowed. bound(event) names the action
// of a key event, so a test can give its own. Returns what takes the listeners away.
export function holdAction(target, action, { start, end }, bound = actionOf) {
  let held = null;   // the code of the key that is down
  const release = () => { if (held === null) return; held = null; end(); };
  const down = event => {
    if (held !== null) { if (event.code === held) event.preventDefault(); return; }
    if (event.repeat || bound(event) !== action) return;
    event.preventDefault();
    held = event.code;
    start();
  };
  // The Command key coming up ends it too: macOS reports no key coming up while Cmd is held.
  const up = event => { if (held === null) return; if (event.code === held) { event.preventDefault(); release(); } else if (event.key === 'Meta') release(); };
  target.addEventListener('keydown', down, true);
  target.addEventListener('keyup', up, true);
  target.addEventListener('blur', release);
  return () => { target.removeEventListener('keydown', down, true); target.removeEventListener('keyup', up, true); target.removeEventListener('blur', release); release(); };
}
