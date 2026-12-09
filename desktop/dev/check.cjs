#!/usr/bin/env node
// The real-app check, run where it disturbs nobody: npm run check [-- <name> [more for the app]].
//
// The check (--verify-workspace, test/electron-check.cjs) starts the app itself, and the app
// shows its window maximized and takes the keyboard and the pointer: on the desktop of whoever
// is at the machine it lands on the screen the pointer is on, over what they are doing, every
// time a check is run. The check also needs the window to keep the focus and to be drawn, which
// a desktop in use does not promise (a window that is not in front gets few frames, and a click
// elsewhere takes the focus: steps then fail at random).
//
// So on Linux the check gets a display of its own that is on no screen: a KWin that draws to
// memory (kwin_wayland --virtual) with an X server in it, started for this run and gone with
// it. KWin starts the check inside it (--exit-with-session) with DISPLAY naming that X server.
// Several runs at once each have their own.
//
//   npm run check                    the whole check
//   npm run check -- layout          one part of it (ADAM_CHECK_ONLY=layout; the names are in
//                                    test/electron-check.cjs)
//   npm run check -- fit --verify-model   what follows the name goes to the app
//
// State, workspace and voice profile are folders of the run's own in the temporary folder,
// removed when it ends (ADAM_CHECK_KEEP=1 keeps them and says where). ADAM_ELECTRON names the
// Electron to run (default electron43). ADAM_CHECK_VISIBLE=1 runs on the display in use after
// all, for looking at a step; so does a system with no kwin_wayland, which is said.
// Windows and macOS have no such display to give: there the check runs as it always did.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const desktop = path.join(__dirname, '..');
const electron = process.env.ADAM_ELECTRON || 'electron43';

// Inside the display: the check itself. Its exit code is left in a file, since KWin ends with
// its own.
function inside() {
  const dir = process.env.ADAM_CHECK_RUN;
  const args = JSON.parse(process.env.ADAM_CHECK_ARGS || '[]');
  const env = { ...process.env };
  // The app is an X client of the display's X server; the Wayland socket beside it is KWin's own.
  delete env.WAYLAND_DISPLAY;
  const child = spawn(electron, [desktop, '--verify-workspace', '--workspace=' + path.join(dir, 'ws'), ...(env.DISPLAY ? ['--ozone-platform=x11'] : []),
    '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', ...args], { stdio: 'inherit', env });
  const done = (code) => { try { fs.writeFileSync(path.join(dir, 'exit'), String(code)); } catch {} process.exit(code); };
  child.on('error', (error) => { console.error('Could not start ' + electron + ': ' + error.message); done(127); });
  child.on('exit', (code, signal) => done(code ?? (signal ? 1 : 0)));
}

function outside() {
  const [name, ...rest] = process.argv.slice(2);
  const only = name && !name.startsWith('-') ? name : '';
  const args = only ? rest : process.argv.slice(2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-check-'));
  for (const folder of ['state', 'ws', 'voice']) fs.mkdirSync(path.join(dir, folder));
  const env = { ...process.env, ADAM_CHECK_INSIDE: '1', ADAM_CHECK_RUN: dir, ADAM_CHECK_ARGS: JSON.stringify(args),
    ADAM_STATE_DIR: path.join(dir, 'state'), ADAM_VOICE_PROFILE: process.env.ADAM_VOICE_PROFILE || path.join(dir, 'voice'),
    ...(only ? { ADAM_CHECK_ONLY: only } : {}) };
  const end = (code) => {
    if (process.env.ADAM_CHECK_KEEP) console.log('Kept: ' + dir);
    else fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    process.exit(code);
  };
  const own = process.platform === 'linux' && !process.env.ADAM_CHECK_VISIBLE && spawnSync('kwin_wayland', ['--version'], { stdio: 'ignore' }).status === 0;
  if (!own) {
    if (process.platform === 'linux' && !process.env.ADAM_CHECK_VISIBLE) console.error('No kwin_wayland here: the check runs on the display in use, and its window will come up there.');
    const child = spawn(process.execPath, [__filename], { stdio: 'inherit', env });
    child.on('exit', (code) => end(code ?? 1));
    return;
  }
  // Quoted for KWin, which splits the command as a shell would.
  const quote = (text) => "'" + String(text).replace(/'/g, "'\\''") + "'";
  const kwin = spawn('kwin_wayland', ['--virtual', '--width', '1920', '--height', '1200', '--socket', 'wl-adam-check-' + process.pid, '--xwayland', '--no-lockscreen',
    '--exit-with-session', quote(process.execPath) + ' ' + quote(__filename)], { stdio: ['ignore', 'inherit', 'pipe'], env });
  // KWin's own remarks are kept out of the check's output unless it could not start.
  let remarks = '';
  kwin.stderr.on('data', (chunk) => { remarks = (remarks + chunk).slice(-4000); });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => kwin.kill('SIGTERM'));
  kwin.on('error', (error) => { console.error('Could not start kwin_wayland: ' + error.message); end(1); });
  kwin.on('exit', () => {
    let code = 1;
    try { code = Number(fs.readFileSync(path.join(dir, 'exit'), 'utf8')); }
    catch { console.error('The check did not run in the display of its own. KWin said:\n' + remarks); }
    end(Number.isInteger(code) ? code : 1);
  });
}

if (process.env.ADAM_CHECK_INSIDE) inside(); else outside();
