#!/usr/bin/env node
// The real-app check from a checkout: npm run check [-- <part> ... [more for the app]].
//
//   npm run check                    every part (packaging/regression-groups.cjs), then a table
//   npm run check -- layout blocks   those parts (the names are in test/electron-check.cjs)
//   npm run check -- blocks --verify-model   what follows the names goes to the app
//
// Each part runs in an app of its own, with state, workspace and voice profile in folders of its
// own in the temporary folder, removed when it ends (ADAM_CHECK_KEEP=1 keeps them and says
// where). A part that fails does not stop the others: the table at the end names each part with
// pass or fail, its seconds and its steps, and the command fails if any part did. A part that
// takes longer than ADAM_CHECK_TIMEOUT seconds (default 600) is stopped and counts as failed.
//
// The check is the app itself at work (--verify-workspace). On Linux the app runs it on a
// display of its own that is on no screen (app/electron/check-display.cjs), so nothing comes up on the
// desktop of whoever is at the machine; ADAM_CHECK_VISIBLE=1 shows it there after all, for
// looking at a step. ADAM_ELECTRON names the Electron to run (default electron43).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const given = process.argv.slice(2);
const split = given.findIndex((arg) => arg.startsWith('-'));
const names = split < 0 ? given : given.slice(0, split);
const args = split < 0 ? [] : given.slice(split);
const timeout = (Number(process.env.ADAM_CHECK_TIMEOUT) || 600) * 1000;
const DONE = /^PASS (development|packaged) workspace checks$/m;

// What a part needs around it besides a book of its own.
function environment(part) {
  const env = {};
  if (part === 'sessions') env.ADAM_REHEARSE = '1';
  if (['voice-session', 'xai-voice', 'structure-migration'].includes(part)) env.ADAM_FAKE_MEDIA = '1';
  return env;
}

function run(part) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-check-'));
  for (const folder of ['state', 'ws', 'voice']) fs.mkdirSync(path.join(dir, folder));
  const env = { ...process.env, ...environment(part), ADAM_STATE_DIR: path.join(dir, 'state'), ADAM_VOICE_PROFILE: process.env.ADAM_VOICE_PROFILE || path.join(dir, 'voice'), ADAM_CHECK_ONLY: part };
  const started = Date.now();
  return new Promise((resolve) => {
    let text = '';
    let why = '';
    const done = (ok) => {
      clearTimeout(timer);
      if (process.env.ADAM_CHECK_KEEP) console.log('Kept: ' + dir);
      else fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      // The app prints the stack of what ended the part last; what a step expected to be refused comes before it.
      const failure = why || (text.match(/^\w*Error(?: \[\w+\])?: .*$/gm) ?? ['']).at(-1);
      resolve({ part, ok, seconds: (Date.now() - started) / 1000, steps: (text.match(/^PASS /gm) ?? []).length - (DONE.test(text) ? 1 : 0), why: ok ? '' : failure.slice(0, 160) });
    };
    // A group of its own, so that stopping it stops the app's every process.
    const child = spawn(process.env.ADAM_ELECTRON || 'electron43', [path.join(__dirname, '..'), '--verify-workspace', '--workspace=' + path.join(dir, 'ws'), ...args], { stdio: ['ignore', 'pipe', 'pipe'], env, detached: true });
    const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } };
    const timer = setTimeout(() => { why = 'stopped after ' + timeout / 1000 + ' seconds'; stop(); }, timeout);
    child.stdout.on('data', (chunk) => { text += chunk; process.stdout.write(chunk); });
    child.stderr.on('data', (chunk) => {
      text += chunk; process.stderr.write(chunk);
      // The app could not start at all (a file of its own does not load): it shows a dialog and waits.
      if (!why && /A JavaScript error occurred in the main process|^SyntaxError\b/m.test(text)) { why = 'a file of the app or the check did not load: ' + (text.match(/^\w*Error\b.*$/m) ?? ['see above'])[0]; stop(); }
    });
    child.on('error', (error) => { why = 'could not start the app: ' + error.message; done(false); });
    child.on('close', (code) => done(code === 0 && !why && DONE.test(text)));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stop(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(130); });
  });
}

async function main() {
  const parts = names.length ? names : require('../packaging/regression-groups.cjs');
  const results = [];
  for (const part of parts) {
    console.log('\n── ' + part);
    results.push(await run(part));
  }
  const width = Math.max(4, ...parts.map((part) => part.length));
  const row = (part, result, seconds, steps, why = '') => part.padEnd(width) + '  ' + result.padEnd(6) + '  ' + seconds.padStart(7) + '  ' + steps.padStart(5) + (why ? '  ' + why : '');
  console.log('\n' + row('Part', 'Result', 'Seconds', 'Steps'));
  for (const r of results) console.log(row(r.part, r.ok ? 'pass' : 'FAIL', r.seconds.toFixed(1), String(Math.max(0, r.steps)), r.why));
  const failed = results.filter((r) => !r.ok);
  const total = results.reduce((sum, r) => sum + r.seconds, 0);
  console.log(row(results.length + ' parts', failed.length ? failed.length + ' FAIL' : 'pass', total.toFixed(1), String(results.reduce((sum, r) => sum + Math.max(0, r.steps), 0))));
  if (failed.length) console.log('\nFailed: ' + failed.map((r) => r.part).join(', ') + '\nOne of them alone: npm run check -- ' + failed[0].part);
  process.exit(failed.length ? 1 : 0);
}
main();
