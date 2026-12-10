// Key bindings without a window: how a key event is named on each platform, which action it
// asks for, how a binding is shown, and which key is held to move things.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ACTIONS, GLOBAL_TALKS, DEFAULT_BEHAVIOUR, DEFAULT_KEYS, LAYOUT_KEYS, MAX_BINDINGS, VOICE_INPUTS, actionFor, behaviourNow, configureKeys, holdAction, onKeysChanged, bindingOf, layoutKeyName, layoutKeyOf, normalize, refusal, resolveKeys, shown, sameKey, sizeKeyName, sizeKeyOf } from './keys.mjs';

const host = createRequire(import.meta.url)('../app/workspace-config.cjs');
const globalTalk = createRequire(import.meta.url)('../app/electron/global-talk.cjs');
const press = (key, code, held = {}) => ({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held });

test('the host accepts exactly the actions, layout keys and number of bindings the window has', () => {
  assert.deepEqual(ACTIONS.map(([action]) => action), host.KEY_ACTIONS);
  assert.deepEqual(Object.keys(DEFAULT_KEYS), host.KEY_ACTIONS);
  assert.deepEqual(LAYOUT_KEYS, host.LAYOUT_KEYS);
  assert.equal(MAX_BINDINGS, host.MAX_BINDINGS);
  assert.deepEqual({ ...DEFAULT_KEYS }, { ...host.DEFAULT_KEYS }, 'the same default keys');
  assert.deepEqual(host.merge(host.DEFAULTS, { keys: DEFAULT_KEYS }).keys, {}, 'the defaults are bindings the host accepts, and stores as no change');
});

test('a key event is named with Mod for the platform\'s command key', () => {
  assert.equal(bindingOf(press('z', 'KeyZ', { ctrlKey: true }), false), 'Mod+Z');
  assert.equal(bindingOf(press('z', 'KeyZ', { metaKey: true }), true), 'Mod+Z');
  assert.equal(bindingOf(press('z', 'KeyZ', { ctrlKey: true }), true), 'Ctrl+Z', 'Ctrl on a Mac is its own key');
  assert.equal(bindingOf(press('z', 'KeyZ', { metaKey: true }), false), 'Meta+Z');
  assert.equal(bindingOf(press('P', 'KeyP', { ctrlKey: true, shiftKey: true }), false), 'Mod+Shift+P');
  assert.equal(bindingOf(press(',', 'Comma', { ctrlKey: true }), false), 'Mod+,');
  assert.equal(bindingOf(press('F2', 'F2'), false), 'F2');
  assert.equal(bindingOf(press(' ', 'Space', { altKey: true }), false), 'Alt+Space');
  assert.equal(bindingOf(press('Control', 'ControlLeft', { ctrlKey: true }), false), null, 'a modifier alone is no binding');
});

test('a letter is the one the key types; a key that types none is named by its place', () => {
  assert.equal(bindingOf(press('z', 'KeyW', { ctrlKey: true }), false), 'Mod+Z', 'AZERTY: Z is where W is on a US keyboard');
  assert.equal(bindingOf(press('я', 'KeyZ', { ctrlKey: true }), false), 'Mod+Z', 'Cyrillic');
  assert.equal(bindingOf(press('π', 'KeyP', { metaKey: true, altKey: true }), true), 'Mod+Alt+P', 'Option on a Mac types another character');
});

test('the defaults and what the workspace stores over them', () => {
  const keys = resolveKeys({ undo: ['shift+mod+u'], redo: [], nothing: ['Mod+N'], bold: 'Mod+B' });
  assert.deepEqual(keys.undo, ['Mod+Shift+U']);
  assert.deepEqual(keys.redo, [], 'an action stored without keys has none');
  assert.deepEqual(keys.bold, DEFAULT_KEYS.bold, 'what is no list is not used');
  assert.deepEqual(keys.search, DEFAULT_KEYS.search);
  assert.equal(keys.nothing, undefined);
  assert.equal(actionFor(keys, 'Mod+Shift+U'), 'undo');
  assert.equal(actionFor(keys, 'Mod+Z'), null);
  assert.equal(actionFor(resolveKeys(null), 'Mod+Y'), 'redo');
  const all = Object.values(DEFAULT_KEYS).flat();
  assert.equal(new Set(all).size, all.length, 'no default is given twice');
  for (const binding of all) { assert.equal(normalize(binding), binding); assert.equal(refusal(binding), ''); }
});

test('a binding that types, or that is the clipboard\'s, is refused', () => {
  assert.match(refusal('A'), /needs Ctrl/);
  assert.match(refusal('Shift+A'), /needs Ctrl/);
  assert.equal(refusal('F5'), '');
  assert.equal(refusal('Alt+A'), '');
  assert.match(refusal('Mod+C'), /copy/);
  assert.equal(refusal('Mod+Shift+C'), '');
  assert.equal(normalize('Mod+'), null);
  assert.equal(normalize('Mod+Shift'), null);
  assert.equal(normalize('mod++'), 'Mod++');
});

test('a binding is shown the way the platform writes it', () => {
  assert.equal(shown('Mod+Shift+P', false), 'Ctrl+Shift+P');
  assert.equal(shown('Mod+Shift+P', true), '⇧⌘P');
  assert.equal(shown('Mod+,', false), 'Ctrl+comma');
  assert.equal(shown('Ctrl+Alt+F2', true), '⌃⌥F2');
  assert.equal(shown('Meta+E', false), 'Super+E');
});

test('the layout key: Cmd on a Mac and Ctrl elsewhere unless one is chosen', () => {
  assert.deepEqual(layoutKeyOf('auto', false), { flag: 'ctrlKey', key: 'Control' });
  assert.deepEqual(layoutKeyOf('auto', true), { flag: 'metaKey', key: 'Meta' });
  assert.deepEqual(layoutKeyOf('alt', true), { flag: 'altKey', key: 'Alt' });
  assert.deepEqual(layoutKeyOf('ctrl', true), { flag: 'ctrlKey', key: 'Control' });
  assert.equal(layoutKeyName('auto', true), 'Cmd');
  assert.equal(layoutKeyName('auto', false), 'Ctrl');
  assert.equal(layoutKeyName('alt', true), 'Option');
  assert.equal(layoutKeyName('meta', false), 'Super');
});

test('the size key: Alt (Option on a Mac), or the other key when the layout key is Alt; never the layout key', () => {
  assert.deepEqual(sizeKeyOf('auto', false, 'auto'), { flag: 'altKey', key: 'Alt' });
  assert.deepEqual(sizeKeyOf('auto', true, 'auto'), { flag: 'altKey', key: 'Alt' });
  assert.deepEqual(sizeKeyOf('auto', false, 'alt'), { flag: 'ctrlKey', key: 'Control' });
  assert.deepEqual(sizeKeyOf('auto', true, 'alt'), { flag: 'metaKey', key: 'Meta' });
  assert.deepEqual(sizeKeyOf('meta', false, 'auto'), { flag: 'metaKey', key: 'Meta' });
  assert.equal(sizeKeyName('auto', true, 'auto'), 'Option');
  assert.equal(sizeKeyName('auto', false, 'auto'), 'Alt');
  assert.equal(sameKey('auto', 'auto', false), false);
  assert.equal(sameKey('alt', 'auto', false), false);
  assert.equal(sameKey('ctrl', 'ctrl', false), true);
  assert.equal(sameKey('auto', 'ctrl', false), true, 'auto is Ctrl here');
  assert.equal(sameKey('auto', 'ctrl', true), false, 'auto is Cmd on a Mac');
});

test('how the window behaves follows the workspace, and what the host stores is what the window knows', () => {
  assert.deepEqual(VOICE_INPUTS, host.VOICE_INPUTS);
  assert.deepEqual(GLOBAL_TALKS, host.GLOBAL_TALKS);
  assert.deepEqual(GLOBAL_TALKS, globalTalk.MODES);
  assert.deepEqual(DEFAULT_KEYS.talk, globalTalk.DEFAULT_TALK, 'the global key is the window\'s talk key');
  assert.deepEqual(DEFAULT_BEHAVIOUR, { wheelTurnsPages: host.DEFAULTS.wheelTurnsPages, voiceInput: host.DEFAULTS.voiceInput });
  let told = 0;
  const stop = onKeysChanged(() => { told += 1; });
  configureKeys({ wheelTurnsPages: false, voiceInput: 'hold' });
  assert.deepEqual(behaviourNow(), { wheelTurnsPages: false, voiceInput: 'hold' });
  configureKeys({ voiceInput: 'shouting' });
  assert.deepEqual(behaviourNow(), DEFAULT_BEHAVIOUR, 'what is unknown or missing is the default');
  assert.equal(told, 2);
  stop();
  configureKeys({});
  assert.equal(told, 2);
});

test('a held action starts when its key goes down and ends when that key comes up, whatever else is pressed', () => {
  const listeners = {};
  const target = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: (type) => { delete listeners[type]; } };
  const log = [];
  const event = (code, more = {}) => ({ code, repeat: false, prevented: false, preventDefault() { this.prevented = true; }, ...more });
  const stop = holdAction(target, 'talk', { start: () => log.push('start'), end: () => log.push('end') }, e => (e.code === 'F9' ? 'talk' : null));
  listeners.keydown(event('KeyA'));
  assert.deepEqual(log, []);
  const down = event('F9');
  listeners.keydown(down);
  assert.equal(down.prevented, true);
  const again = event('F9', { repeat: true });
  listeners.keydown(again);
  assert.equal(again.prevented, true, 'its repeats are swallowed');
  listeners.keydown(event('KeyA'));
  listeners.keyup(event('KeyA'));
  assert.deepEqual(log, ['start'], 'another key neither starts it again nor ends it');
  listeners.keyup(event('F9'));
  assert.deepEqual(log, ['start', 'end']);
  // On a Mac no key is reported coming up while Cmd is held: the Command key coming up ends it.
  listeners.keydown(event('F9'));
  listeners.keyup(event('MetaLeft', { key: 'Meta' }));
  assert.deepEqual(log.splice(0), ['start', 'end', 'start', 'end']);
  log.push('start', 'end');
  // A key held as it repeats when the listener arrives does not start it; losing the window ends it.
  listeners.keydown(event('F9', { repeat: true }));
  assert.deepEqual(log, ['start', 'end']);
  listeners.keydown(event('F9'));
  listeners.blur();
  assert.deepEqual(log, ['start', 'end', 'start', 'end']);
  listeners.keydown(event('F9'));
  stop();
  assert.deepEqual(log, ['start', 'end', 'start', 'end', 'start', 'end'], 'taken away while held, it ends');
  assert.deepEqual(Object.keys(listeners), []);
});
