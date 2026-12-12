// A display of its own for the real-app check, on no screen.
//
// The check (--verify-workspace) is the app itself at work: its window is maximized and takes
// the keyboard and the pointer. On the desktop of whoever is at the machine it came up on the
// screen their pointer was on, over what they were doing, every time a check was run. It cannot
// run minimized or behind other windows there: a window that is not in front is hardly drawn
// and one that has no focus gets no keys, so its steps fail at random.
//
// On Linux with KWin installed the check is therefore run in a KWin that draws to memory, with
// an X server in it (kwin_wayland --virtual --xwayland), started for the run and gone with it.
// KWin starts the command inside it (--exit-with-session), naming the X server in DISPLAY.
// Several runs at once each have their own. Elsewhere (Windows, macOS, a build machine with
// its own virtual screen and no KWin) there is nothing to do and `available` says so.
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { current: platform } = require('../../runtime/platform.cjs');

// The file the command inside leaves its exit code in (KWin ends with its own).
const EXIT_FILE = 'ADAM_CHECK_EXIT';
// Set inside the display, so that what runs there does not start another.
const INSIDE = 'ADAM_CHECK_INSIDE';

let has;
// Whether this run should get a display of its own: not when it is inside one already, and not
// when the user asked to see it (ADAM_CHECK_VISIBLE=1, for looking at a step).
const wanted = (env = process.env) => platform.checkDisplay && !env[INSIDE] && !env.ADAM_CHECK_VISIBLE;
// Whether it can have one: KWin is installed.
function available(env = process.env) {
  if (!wanted(env)) return false;
  has ??= spawnSync('kwin_wayland', ['--version'], { stdio: 'ignore' }).status === 0;
  return has;
}

// Run command with args in a display of its own; resolves with its exit code. What it prints
// comes out here. An Electron app among the arguments is made an X client of that display and
// is kept drawing though nothing looks at it.
function run(command, args, env = process.env) {
  return new Promise((resolve) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-display-'));
    const file = path.join(dir, 'exit');
    // Quoted for KWin, which splits the command as a shell would.
    const quote = (text) => "'" + String(text).replace(/'/g, "'\\''") + "'";
    const line = [command, ...args, '--ozone-platform=x11', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'].map(quote).join(' ');
    const kwin = spawn('kwin_wayland', ['--virtual', '--width', '1920', '--height', '1200', '--socket', 'wl-adam-check-' + process.pid, '--xwayland', '--no-lockscreen', '--exit-with-session', line],
      { stdio: ['ignore', 'inherit', 'inherit'], env: { ...env, [INSIDE]: '1', [EXIT_FILE]: file } });
    const stop = () => kwin.kill('SIGTERM');
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    const end = (code) => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      fs.rmSync(dir, { recursive: true, force: true });
      resolve(code);
    };
    kwin.on('error', (error) => { console.error('Could not start kwin_wayland: ' + error.message); end(1); });
    kwin.on('exit', () => {
      let code = NaN;
      try { code = Number(fs.readFileSync(file, 'utf8')); } catch {}
      if (!Number.isInteger(code)) console.error('The check did not run to its end in the display of its own.');
      end(Number.isInteger(code) ? code : 1);
    });
  });
}

// Inside the display: the exit code is left where `run` reads it.
function reportExit(env = process.env) {
  if (!env[EXIT_FILE]) return;
  // A failed check sets process.exitCode and quits the app, which Electron ends with 0 regardless.
  process.on('exit', (code) => { try { fs.writeFileSync(env[EXIT_FILE], String(code || process.exitCode || 0)); } catch {} });
}

module.exports = { wanted, available, run, reportExit };
