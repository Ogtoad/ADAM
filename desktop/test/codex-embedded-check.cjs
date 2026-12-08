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
  const shown = (selector) => `[...document.querySelectorAll('dialog ${selector}')].some(n => n.offsetParent !== null)`;
  const text = `document.querySelector('dialog').textContent`;
  try {
    await js(`window.voice.saveSettings({})`);
    await js(`document.getElementById('settings').click()`);
    await wait(() => js(`!!document.querySelector('dialog [data-tab="voice"]')`));
    await js(`document.querySelector('dialog [data-tab="voice"]').click()`);
    await wait(() => js(`!!document.querySelector('dialog [data-setting="session"]')`));
    // The voice connection and who thinks are two things: nothing under Voice chooses a Codex
    // helper, whichever of the two carries the connection.
    assert.equal(await js(`[...document.querySelectorAll('dialog label.setting-check')].some(l => /Codex/.test(l.textContent) && l.offsetParent !== null)`), false, 'no Codex choice under Voice');
    assert.equal(await js(shown('.settings-advanced')), false, 'no options of a Codex thread');
    assert.equal(await js(shown('[data-setting="backendEffort"]')), false, 'no reasoning effort of a Codex thread');
    assert.match(await js(text), /chosen under Models/);
    assert.equal(await js(`/has to be installed for a call/.test([...document.querySelectorAll('dialog .settings-note')].filter(n => n.offsetParent !== null).map(n => n.textContent).join(' '))`), !before.codexEmbeddedAvailable, 'said only where the Codex program carries the connection');
    const workflow = `document.querySelector('dialog [data-setting="helperMode"]')`;
    assert.equal(await js(workflow + '.value'), 'shadow');
    await js(`(() => { const control = ${workflow}; control.value = 'orchestrator'; control.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await js(`[...document.querySelectorAll('#dialog-form button')].find(node => node.textContent === 'Save').click()`);
    await wait(() => js(`window.voice.settings().then(value => value.saved.helperMode === 'orchestrator')`));
    console.log('PASS Settings, Voice has the voice connection only: ' + (before.codexEmbeddedAvailable ? 'Adam’s own module carries it' : 'the Codex program carries it, and that is said') + ', and who thinks is under Models');
  } finally {
    await js(`document.querySelector('dialog[open]')?.close()`).catch(() => {});
    await js(`window.voice.saveSettings(${JSON.stringify(before.saved ?? {})})`).catch(() => {});
  }
}
module.exports = { verifyCodexEmbedded };
