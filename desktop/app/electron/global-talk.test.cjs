const test = require('node:test');
const assert = require('node:assert/strict');
const { createGlobalTalk, accelerator } = require('./global-talk.cjs');
const { platformFor } = require('../../runtime/platform.cjs');

function setup({ refuse = [] } = {}) {
  const registered = new Map(), sent = [];
  let focused = false;
  const globalShortcut = {
    register(key, run) { if (refuse.includes(key)) return false; registered.set(key, run); return true; },
    unregister(key) { registered.delete(key); },
  };
  const talk = createGlobalTalk({ globalShortcut, focused: () => focused, send: (event) => sent.push(event), platform: platformFor({ platform: 'linux' }) });
  return { talk, registered, sent, focus(value) { focused = value; talk.focusChanged(); } };
}

test('a binding is named the way Electron names a global key', () => {
  assert.equal(accelerator('F9'), 'F9');
  assert.equal(accelerator('Mod+Shift+P'), 'CommandOrControl+Shift+P');
  assert.equal(accelerator('Ctrl+Alt+Space'), 'Control+Alt+Space');
  assert.equal(accelerator('Meta+ArrowUp', platformFor({ platform: 'linux' })), 'Super+Up');
  assert.equal(accelerator('Meta+T', platformFor({ platform: 'darwin' })), 'Command+T');
  assert.equal(accelerator('Mod++'), 'CommandOrControl+Plus');
  assert.equal(accelerator('Mod+,'), 'CommandOrControl+,');
  assert.equal(accelerator(''), null);
});

test('off registers nothing; toggle holds the key whoever has the keyboard and says each press', () => {
  const { talk, registered, sent, focus } = setup();
  talk.apply({ globalTalk: 'off', keys: {} });
  assert.equal(registered.size, 0);
  talk.apply({ globalTalk: 'toggle', keys: {} });
  assert.deepEqual([...registered.keys()], ['F9'], 'the default talk key');
  focus(true);
  assert.deepEqual([...registered.keys()], ['F9']);
  registered.get('F9')();
  assert.deepEqual(sent, [{ type: 'talk.global', payload: { mode: 'toggle' } }]);
  talk.apply({ globalTalk: 'off', keys: {} });
  assert.equal(registered.size, 0);
});

test('hold leaves the key to the window while the window has the keyboard, and follows the talk keys', () => {
  const { talk, registered, sent, focus } = setup();
  talk.apply({ globalTalk: 'hold', keys: { talk: ['Mod+Shift+T', 'F6'] } });
  assert.deepEqual([...registered.keys()], ['CommandOrControl+Shift+T', 'F6']);
  focus(true);
  assert.equal(registered.size, 0, 'the window sees the key come up itself');
  assert.deepEqual(talk.status().registered, []);
  focus(false);
  registered.get('F6')();
  assert.deepEqual(sent.at(-1), { type: 'talk.global', payload: { mode: 'hold' } });
  talk.apply({ globalTalk: 'hold', keys: { talk: ['F7'] } });
  assert.deepEqual([...registered.keys()], ['F7'], 'the former keys are given back');
  talk.close();
  assert.equal(registered.size, 0);
});

test('a key the system will not give, and no key at all, are said', () => {
  const { talk, registered } = setup({ refuse: ['F9'] });
  talk.apply({ globalTalk: 'toggle', keys: {} });
  assert.equal(registered.size, 0);
  assert.deepEqual(talk.status(), { mode: 'toggle', keys: ['F9'], registered: [], refused: ['F9'] });
  talk.apply({ globalTalk: 'toggle', keys: { talk: [] } });
  assert.match(talk.status().detail, /no key/);
});
