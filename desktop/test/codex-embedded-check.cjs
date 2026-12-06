// Real-app check of the setting that has Adam make the Codex call itself (voice/codex-embedded.cjs),
// without making a call: where the call module is there, Settings, Voice offers the choice; ticking
// and saving it stores it, and the account is then answered by the module from the same voice
// profile as the Codex program answered from before. Without the module the choice is not
// offered. It leaves the voice settings as they were.
// (Not with ADAM_VOICE_PROFILE on an empty folder: the Codex program can take over a minute to
// list its models for a profile nobody is signed in to, and Settings, Voice waits for that list.)
const assert = require('node:assert/strict');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(check, ms = 40000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw Error('Timed out waiting for ' + check.toString().slice(0, 200));
    await pause(80);
  }
}

async function verifyCodexEmbedded({ js }) {
  const before = await js(`window.voice.settings()`);
  const signedIn = await js(`window.voice.account()`);
  const box = `[...document.querySelectorAll('dialog label.setting-check')].find(l => l.textContent.startsWith('Make the call without the Codex program'))`;
  const openVoice = async () => {
    await js(`document.getElementById('settings').click()`);
    await wait(() => js(`!!document.querySelector('dialog [data-tab="voice"]')`));
    await js(`document.querySelector('dialog [data-tab="voice"]').click()`);
    await wait(() => js(`!!(${box})`));
  };
  try {
    await js(`window.voice.saveSettings({})`);
    await openVoice();
    if (!before.codexEmbeddedAvailable) {
      assert.equal(await js(`(${box}).hidden`), true);
      console.log('PASS without the call module, making the call without the Codex program is not offered');
      return;
    }
    assert.equal(await js(`(${box}).hidden`), false, 'offered in a session Codex opens');
    assert.equal(await js(`(${box}).querySelector('input').checked`), false);
    // Not offered for a session Adam opens itself.
    await js(`(() => { const s = document.querySelector('dialog [data-setting="session"]'); s.value = 'realtime'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await js(`(${box}).hidden`), true);
    await js(`(() => { const s = document.querySelector('dialog [data-setting="session"]'); s.value = 'codex'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await js(`(${box}).hidden`), false);
    await js(`(${box}).querySelector('input').click()`);
    await js(`document.querySelector('dialog form').requestSubmit()`);
    await wait(() => js(`window.voice.settings().then(read => read.saved.codexEmbedded === true)`));
    // The module answers for the account now, from the same profile.
    assert.equal(await js(`window.voice.account()`), signedIn);
    await js(`document.querySelector('dialog').close()`);
    await openVoice();
    assert.equal(await js(`(${box}).querySelector('input').checked`), true, 'shown as chosen when Settings opens again');
    await js(`(${box}).querySelector('input').click()`);
    await js(`document.querySelector('dialog form').requestSubmit()`);
    await wait(() => js(`window.voice.settings().then(read => read.saved.codexEmbedded !== true)`));
    console.log('PASS making the Codex call without the Codex program is offered, saved and unsaved in Settings, Voice, and the call module answers for the account');
  } finally {
    await js(`document.querySelector('dialog[open]')?.close()`).catch(() => {});
    await js(`window.voice.saveSettings(${JSON.stringify(before.saved ?? {})})`).catch(() => {});
  }
}
module.exports = { verifyCodexEmbedded };
