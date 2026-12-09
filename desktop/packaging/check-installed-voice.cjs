// Run with the installed Adam executable in Electron's Node mode. The test owns its profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function check(appDir) {
  delete process.env.ADAM_REALTIME_ADDON;
  const { createCodexBackend } = require(path.join(appDir, 'agents/voice/codex-backend.cjs'));
  const addonPresent = fs.existsSync(path.join(appDir, 'native/adam-realtime/adam-realtime.node'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-installed-voice-'));
  const handlers = {};
  // This child process tests the fallback on a machine without the Codex CLI.
  process.env.PATH = profile;
  const backend = createCodexBackend({ userData: profile, profile, autoStart: false,
    bind: (name, handler) => { handlers[name] = handler; }, notify() {} });
  try {
    const settings = await handlers['settings:read']();
    assert.equal(settings.codexEmbeddedAvailable, addonPresent, 'the installed adapter must load when present');
    if (addonPresent) {
      assert.ok(settings.voices.length);
      console.log('PASS installed native voice adapter lists ' + settings.voices.length + ' voices');
    } else {
      assert.match(settings.catalogError, /Check the Codex installation|spawn codex ENOENT/i);
      console.log('PASS installed CLI fallback reports missing Codex: ' + settings.catalogError);
    }
  } finally {
    await backend.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
check(path.resolve(process.argv[2])).catch(error => { console.error(error); process.exitCode = 1; });
