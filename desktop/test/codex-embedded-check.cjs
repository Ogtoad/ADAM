// Exercise the helper workflow in the real Settings dialog and restore both settings stores.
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
  const previousRoutes = await js(`window.adam.call('models.read', {}).then(v => v.routes)`);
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
    assert.match(await js(text), /chosen under Coordination/);
    assert.equal(await js(`/has to be installed for a call/.test([...document.querySelectorAll('dialog .settings-note')].filter(n => n.offsetParent !== null).map(n => n.textContent).join(' '))`), !before.codexEmbeddedAvailable, 'said only where the Codex program carries the connection');
    const workflow = `document.querySelector('dialog [data-setting="helperMode"]')`;
    assert.equal(await js(workflow), null);
    await js(`document.querySelector('dialog [data-tab="coordination"]').click()`);
    await wait(() => js('!!' + workflow));
    assert.deepEqual(await js(`[...document.querySelectorAll('.settings-holder:not([hidden]) .model-route-name strong')].map(n => n.textContent)`), ['Helper model', 'Default dispatch model', 'Turns nobody started by talking', 'Research workers']);
    assert.equal(await js(workflow + '.selectedOptions[0].text'), 'Mitosis: each thing said starts a session');
    assert.deepEqual(await js(`[...document.querySelectorAll('#helper-workflow-descriptions p')].filter(p => p.offsetParent).map(p => p.querySelector('strong').textContent)`), ['Mitosis', 'Orchestrator']);
    for (const role of ['assistant', 'worker']) {
      assert.equal(await js(`!!document.querySelector('[data-setting="effort-${role}"]')`), true);
      await js(`(() => { const s = document.querySelector('[data-setting="loop-${role}"]'); s.value = 'own'; s.dispatchEvent(new Event('change', {bubbles:true})); })()`);
    }
    await js(`(() => { const control = ${workflow}; control.value = 'orchestrator'; control.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    // Applied as it is made: no Save.
    await wait(() => js(`window.voice.settings().then(value => value.saved.helperMode === 'orchestrator')`));
    const stored = await js(`window.adam.call('models.read', {}).then(v => v.routes)`);
    for (const role of ['assistant', 'worker']) assert.equal(stored[role].loop, 'own');
    console.log('PASS Settings, Voice has the voice connection only: ' + (before.codexEmbeddedAvailable ? 'Adam’s own module carries it' : 'the Codex program carries it, and that is said') + ', and who thinks is under Coordination');
  } finally {
    await js(`document.querySelector('dialog[open]')?.close()`).catch(() => {});
    await js(`window.adam.call('models.save', {routes:${JSON.stringify(previousRoutes)}})`);
    await js(`window.voice.saveSettings(${JSON.stringify(before.saved ?? {})})`).catch(() => {});
  }
}
module.exports = { verifyCodexEmbedded };
