const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { configuration } = require('./settings.cjs');

test('the workspace folder comes from the argument, the settings file, or a private default', (t) => {
  const saved = process.env.ADAM_WORKSPACE;
  delete process.env.ADAM_WORKSPACE;
  t.after(() => { if (saved !== undefined) process.env.ADAM_WORKSPACE = saved; });
  const state = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'adam-settings-')));
  t.after(() => fs.rmSync(state, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const fallback = configuration(state);
  assert.equal(fallback.root, path.join(state, 'workspace'));
  // POSIX modes mean nothing on Windows, where the user profile's ACL keeps these files private (platform.cjs).
  if (require('../runtime/platform.cjs').current.posixModes) assert.equal(fs.statSync(fallback.root).mode & 0o777, 0o700);
  const chosen = path.join(state, 'chosen');
  fs.mkdirSync(chosen);
  fs.writeFileSync(path.join(state, 'workspace-settings.json'), JSON.stringify({ workspace: chosen, feedUrl: 'https://example.test/feed',
    // Settings this version does not have (feeds, the removed worker sandbox and local model) are ignored.
    rootfsImage: '/elsewhere/image.tar.gz', modelFile: '/elsewhere/model.gguf' }));
  const settings = configuration(state);
  assert.deepEqual(settings, { root: chosen });
  assert.equal(configuration(state, { workspace: fallback.root }).root, fallback.root, 'the argument wins');
  assert.throws(() => configuration(state, { workspace: path.join(state, 'workspace-settings.json') }), /does not exist/);
});
