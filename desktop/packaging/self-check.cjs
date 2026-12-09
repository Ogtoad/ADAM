// The release self-check: runs a packaged Adam's --verify-workspace check on throwaway state
// and says PASS or FAIL. It needs Node, and the package's own executable is one:
//
//   Windows:  set ELECTRON_RUN_AS_NODE=1 and run  Adam.exe resources\app\packaging\self-check.cjs
//             (check-adam.ps1 in the package does exactly that)
//   Linux:    ELECTRON_RUN_AS_NODE=1 ./adam resources/app/packaging/self-check.cjs
//   macOS:    ELECTRON_RUN_AS_NODE=1 Adam.app/Contents/MacOS/Adam Adam.app/Contents/Resources/app/packaging/self-check.cjs
//   CI:       node desktop/packaging/self-check.cjs --exe=<packaged executable>   (xvfb-run on Linux)
//
// State goes in a new folder in the system temporary folder (%TEMP% on Windows): the app's state,
// an empty workspace folder and an empty voice profile, so the user's own Adam state and Codex
// sign-in are never read or written. Media is faked (ADAM_FAKE_MEDIA=1): no microphone or
// speakers are used. The voice and model providers are not called (--verify-model is not passed).
// On a pass the folder is removed (--keep keeps it); on a failure it is kept and a report is
// written next to it: the full log, the package's build-info.json and the system.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const release = require('./release.json');

const PASS = 'PASS packaged workspace checks';
const arg = (name) => process.argv.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
// This file is in <resources>/app/packaging. The resources folder is beside the executable, except
// in a macOS bundle: Adam.app/Contents/Resources, with the executable in Adam.app/Contents/MacOS.
const mac = process.platform === 'darwin';
const exe = path.resolve(arg('exe') ?? (mac ? path.join(__dirname, '..', '..', '..', 'MacOS', release.productName)
  : path.join(__dirname, '..', '..', '..', release.executable[process.platform] ?? 'adam')));
const timeout = Number(arg('timeout') ?? 700) * 1000;
const keep = process.argv.includes('--keep');

function killTree(child) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

async function check(scenario) {
  if (!fs.existsSync(exe)) throw Error('No packaged executable at ' + exe + ' (pass --exe=<path>)');
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-check-'));
  const workspace = path.join(state, 'ws');
  fs.mkdirSync(workspace);
  const log = path.join(state, 'check.log');
  const out = fs.createWriteStream(log);
  const env = { ...process.env, ADAM_STATE_DIR: state, ADAM_VOICE_PROFILE: path.join(state, 'voice'), ADAM_FAKE_MEDIA: '1' };
  if (scenario === 'sessions') env.ADAM_REHEARSE = '1';
  if (scenario) env.ADAM_CHECK_ONLY = scenario;
  delete env.ELECTRON_RUN_AS_NODE; // this script may run under it; the app must not
  console.log('Adam self-check\n  executable: ' + exe + '\n  state:      ' + state);
  const started = Date.now();
  const child = spawn(exe, ['--workspace=' + workspace, '--verify-workspace'], { env, cwd: state, stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32', windowsHide: false });
  let text = '';
  for (const stream of [child.stdout, child.stderr])
    stream.on('data', (chunk) => { text += chunk; out.write(chunk); process.stdout.write(chunk); });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeout);
  const code = await new Promise((resolve) => child.on('close', (status, signal) => resolve(status ?? signal)));
  clearTimeout(timer);
  await new Promise((resolve) => out.end(resolve));
  const seconds = Math.round((Date.now() - started) / 1000);
  const passed = !timedOut && code === 0 && text.includes(PASS);
  const steps = (text.match(/^PASS /gm) ?? []).length;
  if (passed) {
    console.log(`\nSELF-CHECK PASSED: ${steps} PASS lines in ${seconds}s`);
    if (!keep) fs.rmSync(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    return 0;
  }
  const info = path.join(path.dirname(exe), ...(mac ? ['..', 'Resources'] : ['resources']), 'app', 'build-info.json');
  const report = path.join(os.tmpdir(), path.basename(state) + '-report.txt');
  fs.writeFileSync(report, [
    `Adam self-check FAILED (${timedOut ? 'timed out after ' + timeout / 1000 + 's' : 'exit ' + code}) after ${seconds}s, ${steps} PASS lines`,
    `system: ${os.type()} ${os.release()} ${os.arch()}; ${os.cpus().length} CPUs; ${Math.round(os.totalmem() / 2 ** 30)} GiB`,
    `executable: ${exe}`, `state folder (kept): ${state}`,
    '--- build-info.json', fs.existsSync(info) ? fs.readFileSync(info, 'utf8') : '(missing)',
    '--- output', text,
  ].join('\n'));
  console.log(`\nSELF-CHECK FAILED (${timedOut ? 'timeout' : 'exit ' + code}). Send this file: ${report}`);
  return 1;
}
async function main() {
  const groups = process.env.ADAM_CHECK_ONLY ? [process.env.ADAM_CHECK_ONLY] : require('./regression-groups.cjs');
  for (const group of groups) {
    console.log('Checking ' + (group || 'workspace'));
    const code = await check(group);
    if (code) return code;
  }
  return 0;
}
main().then((code) => { process.exitCode = code; }, (error) => { console.error(error.message); process.exitCode = 2; });
