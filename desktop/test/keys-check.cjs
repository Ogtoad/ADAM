// Real-app check of the key bindings (renderer/keys.mjs) and their pane in Settings, driven by the
// window's own keyboard (sendInputEvent): Settings opens by its key, the Keys pane lists every
// action with its default, a key pressed after Add… becomes the action's key and is kept with the
// book, a key another action has is refused by name, the new key works and a removed one no
// longer does, the key held to move things can be another one, and Reset keys puts all of it
// back. It leaves the workspace's keys as the defaults.
const assert = require('node:assert/strict');
const { MOD, MOD_KEY } = require('./mod.cjs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await pause(80);
  }
}

async function verifyKeys({ window, call }) {
  const contents = window.webContents;
  const js = (source) => contents.executeJavaScript(source, true);
  const send = (event) => contents.sendInputEvent(event);
  const key = (keyCode, modifiers = []) => { send({ type: 'keyDown', keyCode, modifiers }); send({ type: 'keyUp', keyCode, modifiers }); };
  const open = () => js('document.getElementById("dialog").open');
  const close = async () => { await js('document.getElementById("dialog").close()'); await wait(async () => !(await open())); };
  const row = (action) => `document.querySelector('.key-bindings [data-action="${action}"]')`;
  const bound = (action) => js(`[...${row(action)}.querySelectorAll('.key-binding')].map(node => node.dataset.binding)`);
  const stored = async () => (await call('workspace.config')).keys;
  const add = async (action, keyCode, modifiers) => {
    await js(`${row(action)}.querySelector('.key-add').click()`);
    await wait(() => js(`${row(action)}.querySelector('.key-add').textContent.startsWith('Press')`));
    key(keyCode, modifiers);
  };
  await call('workspace.configure', { keys: {}, layoutKey: 'auto' });
  await js('document.activeElement?.blur(), getSelection().removeAllRanges()');

  key(',', [MOD]);
  await wait(open);
  await js('document.querySelector("[data-tab=keys]").click()');
  await wait(() => js(`!!${row('settings')}`));
  assert.deepEqual(await bound('settings'), ['Mod+,']);
  assert.deepEqual(await bound('redo'), ['Mod+Shift+Z', 'Mod+Y']);
  assert.equal(await js('document.querySelectorAll(".key-bindings li").length'), 9);
  if (process.env.ADAM_SHOTS) require('node:fs').writeFileSync(require('node:path').join(process.env.ADAM_SHOTS, 'settings-keys.png'), (await contents.capturePage()).toPNG());

  // A key pressed after Add… is the action's from then on, and kept with the book.
  await add('settings', 'F8', []);
  await wait(async () => (await bound('settings')).includes('F8'));
  assert.deepEqual((await stored()).settings, ['Mod+,', 'F8']);
  // A key another action has is refused, and says whose it is; a key that types is refused too.
  await add('undo', 'F8', []);
  await wait(() => js('document.querySelector(".settings-holder:not([hidden]) [role=status]").textContent.includes("Open Settings")'));
  await add('undo', 'q', []);
  await wait(() => js('document.querySelector(".settings-holder:not([hidden]) [role=status]").textContent.includes("needs Ctrl")'));
  assert.equal((await stored()).undo, undefined, 'a refused key changes nothing');
  // Esc while a key is awaited cancels that, and leaves Settings open.
  await js(`${row('undo')}.querySelector('.key-add').click()`);
  key('Escape');
  await wait(() => js(`${row('undo')}.querySelector('.key-add').textContent === 'Add…'`));
  assert.equal(await open(), true);
  // The default removed: only the new key opens Settings now.
  await js(`${row('settings')}.querySelector('[data-binding="Mod+,"]').click()`);
  await wait(async () => (await bound('settings')).join() === 'F8');
  await close();
  key(',', [MOD]);
  await pause(400);
  assert.equal(await open(), false, 'a removed key does nothing');
  key('F8');
  await wait(open);
  console.log('PASS keys: a key added in Settings works at once, one that is taken or types is refused, a removed one stops');

  // Another key held to move and resize: the outlines follow it, and the old one shows none.
  await js('document.querySelector("[data-tab=keys]").click()');
  await wait(() => js(`!!${row('settings')}`));
  await js(`(() => { const input = document.querySelector('.settings-holder:not([hidden]) select'); input.value = 'alt'; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await wait(async () => (await call('workspace.config')).layoutKey === 'alt');
  await close();
  await js('document.getElementById("canvas").focus()');
  send({ type: 'keyDown', keyCode: 'Alt', modifiers: ['alt'] });
  await wait(() => js(`document.body.classList.contains('layout-outlines')`));
  send({ type: 'keyUp', keyCode: 'Alt' });
  await wait(() => js(`!document.body.classList.contains('layout-outlines')`));
  send({ type: 'keyDown', keyCode: MOD_KEY, modifiers: [MOD] });
  await pause(400);
  assert.equal(await js(`document.body.classList.contains('layout-outlines')`), false, 'the former key shows no outlines');
  send({ type: 'keyUp', keyCode: MOD_KEY });

  // Reset keys: the defaults again, here and in the book.
  key('F8');
  await wait(open);
  await js('document.querySelector("[data-tab=keys]").click()');
  await wait(() => js(`!!${row('settings')}`));
  // Behaviour: the wheel's page turning and the microphone's mode are set here, kept with the
  // book, and the wheel obeys at once.
  assert.deepEqual(await bound('talk'), ['F9']);
  await js(`(() => { const box = document.querySelector('[data-setting="wheelTurnsPages"] input'); box.checked = false; box.onchange(); })()`);
  await wait(async () => (await call('workspace.config')).wheelTurnsPages === false);
  await js(`(() => { const pick = document.querySelector('[data-setting="voiceInput"]'); pick.value = 'hold'; pick.onchange(); })()`);
  await wait(async () => (await call('workspace.config')).voiceInput === 'hold');
  await wait(async () => /A call starts muted\. Hold F9/.test(await js(`document.querySelector('[data-setting="voiceInput"]').closest('.settings-group').textContent`)));
  // The global talk key is offered, off unless chosen (it is not chosen here: it would take F9 from the desktop).
  assert.equal(await js(`document.querySelector('[data-setting="globalTalk"]').value`), 'off');
  assert.equal((await call('workspace.config')).globalTalkStatus.mode, 'off');
  await call('workspace.configure', { wheelTurnsPages: true, voiceInput: 'open' });
  await js(`[...document.querySelectorAll('.settings-holder:not([hidden]) button')].find(node => node.textContent === 'Reset keys').click()`);
  await wait(async () => (await bound('settings')).join() === 'Mod+,');
  const config = await call('workspace.config');
  assert.deepEqual(config.keys, {});
  assert.equal(config.layoutKey, 'auto');
  await close();
  console.log('PASS keys: the key held to move things can be changed, and Reset keys restores the defaults');
}

module.exports = { verifyKeys };
