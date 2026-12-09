#!/usr/bin/env node
// The real-app check from a checkout: npm run check [-- <name> [more for the app]].
//
//   npm run check                    the whole check (about nine minutes)
//   npm run check -- layout          one part of it (ADAM_CHECK_ONLY=layout; the names are in
//                                    test/electron-check.cjs)
//   npm run check -- fit --verify-model   what follows the name goes to the app
//
// The check is the app itself at work (--verify-workspace). On Linux the app runs it on a
// display of its own that is on no screen (app/electron/check-display.cjs), so nothing comes up on the
// desktop of whoever is at the machine; ADAM_CHECK_VISIBLE=1 shows it there after all, for
// looking at a step. This command adds what a run needs around it: state, workspace and voice
// profile in folders of its own in the temporary folder, removed when it ends
// (ADAM_CHECK_KEEP=1 keeps them and says where). ADAM_ELECTRON names the Electron to run
// (default electron43).
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { available } = require('../app/electron/check-display.cjs');

const [name, ...rest] = process.argv.slice(2);
const only = name && !name.startsWith('-') ? name : '';
const args = only ? rest : process.argv.slice(2);
// Each scenario owns its book, profile and window. A failing scenario stops the suite.
if (!only && !process.env.ADAM_CHECK_ONLY && !process.env.ADAM_CHECK_BASE) {
  const scenarios = require('../test/regression-groups.cjs');
  for (const scenario of scenarios) {
    console.log('Checking ' + (scenario || 'workspace'));
    const env = { ...process.env, ADAM_CHECK_BASE: '1' };
    if (scenario === 'structure-migration') env.ADAM_FAKE_MEDIA = '1';
    const result = spawnSync(process.execPath, [__filename, ...(scenario ? [scenario] : []), ...args], { stdio: 'inherit', env });
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
  process.exit(0);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-check-'));
for (const folder of ['state', 'ws', 'voice']) fs.mkdirSync(path.join(dir, folder));
const env = { ...process.env, ADAM_STATE_DIR: path.join(dir, 'state'), ADAM_VOICE_PROFILE: process.env.ADAM_VOICE_PROFILE || path.join(dir, 'voice'), ...(only ? { ADAM_CHECK_ONLY: only } : {}) };
if (process.platform === 'linux' && !env.ADAM_CHECK_VISIBLE && !available(env)) console.error('No kwin_wayland here: the check runs on the display in use, and its window will come up there.');
const end = (code) => {
  if (process.env.ADAM_CHECK_KEEP) console.log('Kept: ' + dir);
  else fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(code);
};
const child = spawn(process.env.ADAM_ELECTRON || 'electron43', [path.join(__dirname, '..'), '--verify-workspace', '--workspace=' + path.join(dir, 'ws'), ...args], { stdio: 'inherit', env });
child.on('error', (error) => { console.error('Could not start the app: ' + error.message); end(127); });
child.on('exit', (code, signal) => end(code ?? (signal ? 1 : 0)));
