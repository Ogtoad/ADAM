// The keys the checks press, by platform, as the window's own defaults have them (renderer/
// keys.mjs): the command key for shortcuts and for moving and resizing is Cmd on macOS and Ctrl
// elsewhere, and a word is deleted with Option on macOS and Ctrl elsewhere.
const mac = process.platform === 'darwin';
module.exports = {
  MOD: mac ? 'meta' : 'control',            // a sendInputEvent modifier
  MOD_KEY: mac ? 'Meta' : 'Control',        // its key, pressed alone
  MOD_FLAG: mac ? 'metaKey' : 'ctrlKey',    // the flag of a KeyboardEvent made in the page
  WORD: mac ? 'alt' : 'control',
};
