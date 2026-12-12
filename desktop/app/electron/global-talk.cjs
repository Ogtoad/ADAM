// The talk key outside the window: optional (workspace-config.cjs globalTalk), for speaking to the
// voice assistant while another program has the keyboard. Electron's global shortcuts only say
// that a key went down, never that it came up, so:
//
//   toggle  each press turns the microphone on or off. Works wherever a global key registers.
//   hold    the microphone is on while the key is held, told from the key's own repeating: the
//           window gets a `talk.global` event per press and per repeat, and closes the microphone
//           when they stop (voice.mjs). Where the system does not repeat a held global key
//           (the Wayland portal), a hold is one press: use toggle there.
//
// While Adam's own window has the keyboard, hold leaves the key to the window, which sees the
// key come up and so ends exactly (keys.mjs holdAction). The registered key claims that key
// from every other program for as long as it is registered.
const { current } = require('../../runtime/platform.cjs');
const MODES = ['off', 'hold', 'toggle'];
const DEFAULT_TALK = ['F9'];   // ui/keys.mjs DEFAULT_KEYS.talk
const NAMES = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', '+': 'Plus', ' ': 'Space', Escape: 'Esc' };

// 'Mod+Shift+P' (keys.mjs) as Electron names it: 'CommandOrControl+Shift+P'. null for no binding.
// platform: the platform layer's answer (runtime/platform.cjs), for what Meta is called.
function accelerator(binding, platform = current) {
  const found = /^((?:(?:Mod|Ctrl|Meta|Alt|Shift)\+)*)(.+)$/.exec(String(binding ?? ''));
  if (!found) return null;
  const held = found[1].split('+').filter(Boolean).map((name) => ({ Mod: 'CommandOrControl', Ctrl: 'Control', Meta: platform.metaAccelerator, Alt: 'Alt', Shift: 'Shift' })[name]);
  const key = NAMES[found[2]] ?? found[2];
  if (!/^(.|[A-Za-z][A-Za-z0-9]{1,15})$/.test(key)) return null;
  return [...new Set(held), key].join('+');
}

// globalShortcut: Electron's. focused(): whether Adam's window has the keyboard. send(event):
// to the window.
function createGlobalTalk({ globalShortcut, focused = () => false, send, platform = current }) {
  let mode = 'off';
  let wanted = [];             // accelerators
  let held = [];               // those registered now
  let refused = [];            // those the system would not give
  const release = () => { for (const key of held) { try { globalShortcut.unregister(key); } catch {} } held = []; };
  function sync() {
    release();
    refused = [];
    // Hold leaves the key to the window while the window has the keyboard.
    if (mode === 'off' || (mode === 'hold' && focused())) return;
    for (const key of wanted) {
      let ok = false;
      try { ok = globalShortcut.register(key, () => send({ type: 'talk.global', payload: { mode } })) === true; } catch {}
      (ok ? held : refused).push(key);
    }
  }
  return {
    // The book's choice, when it opens and at every change.
    apply({ globalTalk, keys } = {}) {
      mode = MODES.includes(globalTalk) ? globalTalk : 'off';
      const bindings = Array.isArray(keys?.talk) ? keys.talk : DEFAULT_TALK;
      wanted = [...new Set(bindings.map((binding) => accelerator(binding, platform)).filter(Boolean))];
      sync();
    },
    // The window got or lost the keyboard.
    focusChanged() { if (mode === 'hold') sync(); },
    status: () => ({ mode, keys: [...wanted], registered: [...held], ...(refused.length ? { refused: [...refused] } : {}),
      ...(mode !== 'off' && !wanted.length ? { detail: 'The talk action has no key.' } : {}) }),
    close() { release(); mode = 'off'; },
  };
}

module.exports = { createGlobalTalk, accelerator, MODES, DEFAULT_TALK };
