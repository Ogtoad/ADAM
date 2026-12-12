// The host's platform layer: every question whose answer depends on the operating system, answered
// in one place, one implementation per platform behind one interface. Code elsewhere asks this
// module instead of testing process.platform or writing /tmp, /bin/sh, a socket path or a file
// mode itself; only build, packaging and check scripts (packaging/, any build.cjs, dev/, test/)
// may test process.platform directly, and platform.test.cjs fails on any other use. The process
// and terminal layer (runtime/platform/, runtime/processes.cjs) has its own platform notes in
// runtime/PLATFORMS.md; what is decided here, and why, is in app/electron/PLATFORMS.md.
//
//   const platform = require('./platform.cjs').current      the platform Adam runs on
//   const fake = require('./platform.cjs').platformFor({ platform: 'win32', env, fs })   tests
//
// Two implementations: posix (Linux, and macOS where it is the same answer) and win32. Linux
// behaviour is what Adam did before this module existed; nothing here changes it.
const nodeFs = require('node:fs');
const nodeOs = require('node:os');
const nodePath = require('node:path');
const crypto = require('node:crypto');
const nodeChildProcess = require('node:child_process');

// Names Windows reserves for devices, with or without an extension, in any case.
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(\..*)?$/i;
const WINDOWS_FORBIDDEN = /[<>:"|?*\u0000-\u001f\\/]/;

// A file name made from free text (a book's title, an export's title) that is valid on Windows,
// Linux and macOS alike: the file may be copied between them. The same rule on every platform.
function portableFileName(text, { fallback = 'Book', max = 120, replace = '-' } = {}) {
  let name = String(text ?? '').replace(/[<>:"|?*\u0000-\u001f\\/]+/g, replace).replace(/\s+/g, ' ').trim();
  name = name.slice(0, max).replace(/[. ]+$/, '');   // Windows drops trailing dots and spaces
  if (!name || /^\.+$/.test(name)) name = fallback;
  if (RESERVED.test(name)) name = name.replace(/^([^.]*)/, '$1' + replace);
  return name;
}

// One path segment of a kept file, as a file name on Windows. The book keeps its own name as it is
// (forward slashes, any characters but the ones clean() refuses); only the copy written out for a
// program is renamed. % is escaped too, so two different names never map to the same file name.
function windowsSegment(segment) {
  let out = '';
  for (const char of segment) out += char === '%' || WINDOWS_FORBIDDEN.test(char) ? '%' + char.codePointAt(0).toString(16).toUpperCase().padStart(2, '0') : char;
  out = out.replace(/[. ]+$/, (tail) => [...tail].map((c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).join(''));
  if (RESERVED.test(out)) out = '%' + out.charCodeAt(0).toString(16).toUpperCase() + out.slice(1);
  return out;
}

// A case-insensitive view of an environment object. process.env is one on Windows, but a copy
// of it ({ ...process.env }) is a plain object whose PATH may be spelt Path.
const envGetter = (caseless) => (env, name) => {
  if (!env) return undefined;
  if (!caseless || Object.hasOwn(env, name)) return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : env[key];
};

// The npm shim npm (cmd-shim) writes for a package's bin on Windows ends with the program it runs:
//   "%_prog%"  "%dp0%\node_modules\@openai\codex\bin\codex.js" %*
// or, for a native binary, "%dp0%\node_modules\...\claude.exe" %*. Older shims say %~dp0.
const SHIM_TARGET = /"%~?dp0%?\\([^"]+)"\s+%\*/i;

function platformFor({ platform = process.platform, env = process.env, fs = nodeFs, os = nodeOs } = {}) {
  const windows = platform === 'win32';
  const path = windows ? nodePath.win32 : nodePath.posix;
  const getEnv = envGetter(windows);
  const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };
  const canRun = (file) => { try { if (!windows) fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); } catch { return false; } };
  const pathDirs = (from) => String(getEnv(from, 'PATH') ?? '').split(path.delimiter).map((dir) => dir.replace(/^"(.*)"$/, '$1')).filter(Boolean);
  const pathExts = (from) => String(getEnv(from, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((ext) => ext.toLowerCase());

  // Where a program named on a command line is. posix: as the shell would find it, the name kept
  // as given (spawn finds it the same way). win32: through PATH and PATHEXT, to the file that
  // can be started directly: an .exe as it is, an npm .cmd shim as the program the shim would
  // run (node and its script, or the native binary it points to), because Node cannot spawn a
  // .cmd without a shell (CVE-2024-27980) and cmd.exe's quoting is not something to rely on.
  // Answers { file, args, found } or null when there is no such program.
  function resolveCommand(command, { env: from = env, cwd = process.cwd() } = {}) {
    const name = String(command ?? '');
    if (!name) return null;
    if (!windows) {
      if (name.includes('/')) return canRun(path.resolve(cwd, name)) ? { file: name, args: [], found: path.resolve(cwd, name) } : null;
      const dir = pathDirs(from).find((d) => canRun(path.join(d, name)));
      return dir ? { file: name, args: [], found: path.join(dir, name) } : null;
    }
    const exts = pathExts(from);
    const hasExt = exts.includes(path.extname(name).toLowerCase());
    const candidates = (base) => (hasExt ? [base] : exts.map((ext) => base + ext));
    const located = /[\\/]/.test(name) || path.isAbsolute(name)
      ? candidates(path.resolve(cwd, name)).find(isFile)
      : pathDirs(from).flatMap((dir) => candidates(path.join(dir, name))).find(isFile);
    if (!located) return null;
    const ext = path.extname(located).toLowerCase();
    if (ext === '.exe' || ext === '.com') return { file: located, args: [], found: located };
    if (ext === '.cmd' || ext === '.bat') {
      let text = '';
      try { text = fs.readFileSync(located, 'utf8'); } catch {}
      const target = SHIM_TARGET.exec(text)?.[1];
      if (target) {
        const program = path.join(path.dirname(located), target);
        if (/\.(exe|com)$/i.test(program) && isFile(program)) return { file: program, args: [], found: located };
        if (/\.(c|m)?js$/i.test(program) && isFile(program)) {
          const beside = path.join(path.dirname(located), 'node.exe');
          const node = isFile(beside) ? beside : resolveCommand('node.exe', { env: from, cwd })?.file;
          if (node) return { file: node, args: [program], found: located };
        }
      }
      // A batch file that is not an npm shim: it needs cmd.exe, whose argument quoting belongs to
      // the process layer (runtime/PLATFORMS.md). Marked so it can refuse or quote it.
      return { file: located, args: [], found: located, batch: true };
    }
    return null;
  }
  // The names a missing program was looked for under, for an error that says what to install.
  const lookedFor = (command, from = env) => (windows && !path.extname(command) ? pathExts(from).map((ext) => command + ext) : [command]);
  const missingProgram = (command, what = command) =>
    'The ' + what + ' CLI was not found: no ' + lookedFor(command).join(', ') + ' on PATH. Install it, or start Adam from a terminal where `' + command + '` runs.';

  // The shell for terminals and interactive shell widgets. ADAM_SHELL wins everywhere. posix:
  // $SHELL, else /bin/sh (what the terminal layer does when it is given none). win32: PowerShell 7
  // (pwsh.exe) where it is installed, else Windows PowerShell, which every Windows 10 and 11 has,
  // else cmd.exe (%ComSpec%). checking: the plain shell the real-app checks type into.
  function shell({ env: from = env, checking = false } = {}) {
    const chosen = getEnv(from, 'ADAM_SHELL');
    if (!windows) return checking ? '/bin/sh' : chosen || getEnv(from, 'SHELL') || '/bin/sh';
    const comspec = getEnv(from, 'ComSpec') || path.join(getEnv(from, 'SystemRoot') || 'C:\\Windows', 'System32', 'cmd.exe');
    if (checking) return comspec;
    if (chosen) return chosen;
    const systemPowerShell = path.join(getEnv(from, 'SystemRoot') || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return resolveCommand('pwsh.exe', { env: from })?.file ?? (isFile(systemPowerShell) ? systemPowerShell : comspec);
  }

  // The environment a program Adam starts with a cut-down environment (the Codex app-server)
  // cannot do without, besides what it is given on purpose. Windows programs need their system
  // folders and profile variables to start at all (no SystemRoot: no networking or crypto).
  const BASE_ENV = windows
    ? ['PATH', 'PATHEXT', 'SystemRoot', 'SystemDrive', 'windir', 'ComSpec', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
      'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'LANG',
      'SSL_CERT_FILE', 'SSL_CERT_DIR', 'HTTPS_PROXY', 'NO_PROXY']
    : ['HOME', 'PATH', 'LANG', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'HTTPS_PROXY', 'NO_PROXY'];
  function baseEnv(from = env) {
    const out = {};
    for (const name of BASE_ENV) { const value = getEnv(from, name); if (value) out[name] = value; }
    return out;
  }

  // macOS: an app started from Finder or the Dock gets launchd's PATH (/usr/bin:/bin:/usr/sbin:/sbin),
  // not the one the user's shell sets up, so codex, claude and a Homebrew git or python3 would not
  // be found. The PATH of the user's login shell is asked for once at start (main.cjs): as an
  // interactive login shell first, which reads everything Terminal would, then as a plain login
  // shell should that not answer in time (a profile that waits for a key or starts a multiplexer).
  // Answers the shell's folders followed by the ones already there, or null where this does not
  // apply. Failing both, Homebrew's folders are added, where most of these programs are.
  function loginPath({ env: from = env, run = nodeChildProcess.spawnSync } = {}) {
    if (platform !== 'darwin') return null;
    const mark = '__ADAM_PATH__';
    const merged = (first) => [...new Set([...first, ...pathDirs(from)])].join(path.delimiter);
    for (const flags of ['-ilc', '-lc']) {
      let result;
      try {
        result = run(getEnv(from, 'SHELL') || '/bin/zsh', [flags, `printf '%s%s%s' ${mark} "$PATH" ${mark}`],
          { env: from, encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
      } catch { continue; }
      const found = String(result?.stdout ?? '').match(new RegExp(mark + '([^\\n]*?)' + mark))?.[1];
      if (found) return merged(found.split(path.delimiter).filter((dir) => path.isAbsolute(dir)));
    }
    return merged(['/opt/homebrew/bin', '/usr/local/bin']);
  }

  // Where books' runtime folders can go, best first. posix: $XDG_RUNTIME_DIR (a per-user tmpfs on
  // Linux), /dev/shm on Linux (memory), else the temporary folder, which may be on disk. win32:
  // Windows has no memory-backed folder an application can count on (no tmpfs; a RAM disk is a
  // third-party driver), so the user's temporary folder, inside the profile and private to the
  // user by its ACL, and memoryBacked is false: a protected book is then held in memory instead
  // (book-session.cjs), never written to this folder.
  function runtimeBases(from = env) {
    if (windows) return [{ dir: getEnv(from, 'TEMP') || getEnv(from, 'TMP') || os.tmpdir(), memoryBacked: false, where: 'the user\'s temporary folder (%TEMP%, on disk; Windows has no memory-backed folder)' }];
    return [
      { dir: getEnv(from, 'XDG_RUNTIME_DIR'), memoryBacked: true, where: '$XDG_RUNTIME_DIR' },
      ...(platform === 'linux' ? [{ dir: '/dev/shm', memoryBacked: true, where: '/dev/shm' }] : []),
      { dir: os.tmpdir(), memoryBacked: false, where: 'the system temporary folder (no memory-backed folder was found; it may be on disk)' },
    ].filter((base) => base.dir);
  }

  // The local API's endpoint for a book: a unix socket in its runtime folder (posix), a named pipe
  // (win32; Node's net speaks named pipes for a \\.\pipe\ path). A pipe name lives in one
  // namespace for the whole machine, so it is derived from the runtime folder (stable for a book
  // across restarts, as outside clients are given it) by a hash. Who can connect is not decided
  // by a path's permissions on Windows (Node cannot set a pipe's security descriptor): the
  // attachment handshake (local-api.cjs) proves the token without sending it.
  // posix: a socket's path must fit the kernel's address (104 bytes on macOS, 108 on Linux, with
  // the ending zero). macOS's temporary folder alone is some fifty, so a path that does not fit is
  // replaced by a short one, derived from the folder the same way a pipe's name is, in a folder
  // under /tmp that is this user's alone (made and checked in ipcPrepare).
  const SOCKET_PATH_MAX = platform === 'darwin' ? 103 : 107;
  const socketDir = () => '/tmp/adam-' + os.userInfo().uid;
  function ipcEndpoint(dir) {
    if (!windows) {
      const natural = path.join(dir, 'local.sock');
      return Buffer.byteLength(natural) <= SOCKET_PATH_MAX ? natural
        : path.join(socketDir(), crypto.createHash('sha256').update(path.resolve(dir)).digest('hex').slice(0, 24) + '.sock');
    }
    return '\\\\.\\pipe\\adam-' + crypto.createHash('sha256').update(path.resolve(dir).toLowerCase()).digest('hex').slice(0, 32);
  }
  // Before listening: a stale socket file from a crash is removed (posix). A pipe has no file.
  function ipcPrepare(endpoint) {
    if (windows) return;
    const dir = path.dirname(endpoint);
    if (dir === socketDir()) {
      try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      // /tmp is everyone's: a folder someone else made under this name, or a link, is not used.
      const stat = fs.lstatSync(dir);
      if (!stat.isDirectory() || stat.uid !== os.userInfo().uid || (stat.mode & 0o077) !== 0)
        throw Error(dir + ' is not a private folder of this user, so the local API has nowhere to listen. Remove it and start again.');
    }
    fs.rmSync(endpoint, { force: true });
  }
  // After listening: the socket file is made the user's only (posix). On Windows, the descriptor
  // and the pipe are protected as described above.
  const ipcProtect = (endpoint) => { if (!windows) fs.chmodSync(endpoint, 0o600); };

  // How files Adam writes for the user alone are protected. posix: mode 0600 / 0700, set where
  // they are written. win32: modes do nothing (chmod only sets or clears the read-only bit); the
  // files are private because they are written inside the user's profile (%APPDATA%, %TEMP%),
  // whose ACL grants the user, SYSTEM and Administrators only. A book file the user saves
  // elsewhere gets that folder's ACL.
  const privacy = windows
    ? { posixModes: false, how: 'the user profile\'s access control list (files are written inside %APPDATA% and %TEMP%); POSIX modes have no effect on Windows' }
    : { posixModes: true, how: 'POSIX modes: 0600 for files, 0700 for folders' };

  // The key a path is compared and hashed by. Windows file systems are case-insensitive (and
  // accept either separator), so C:\Proj and c:\proj\ are one folder there.
  const pathKey = (p) => { const resolved = path.resolve(String(p)); return windows ? resolved.toLowerCase() : resolved; };
  const samePath = (a, b) => pathKey(a) === pathKey(b);
  // The canonical spelling of an existing folder: the native realpath on Windows gives the case
  // the file system stores, so a key made from it is the same however the user typed the path.
  const realFolder = (p) => (windows && fs.realpathSync.native ? fs.realpathSync.native(p) : fs.realpathSync(p));

  // A kept file's place when it is written out under dir: its book path's segments, each made a
  // valid file name here. posix: the name as it is.
  const keptFileTarget = (dir, name) => path.join(dir, ...String(name).split('/').map(windows ? windowsSegment : (s) => s));

  // ~ and ~/x (and ~\x on Windows) in a path the user typed.
  function expandHome(text) {
    const home = os.homedir();
    if (text === '~') return home;
    if (text.startsWith('~/') || (windows && text.startsWith('~\\'))) return path.join(home, text.slice(2));
    return text;
  }

  // Claude Code's config folder (its sign-in, sessions and per-session files): CLAUDE_CONFIG_DIR,
  // else .claude in the home folder, which on Windows is %USERPROFILE%\.claude.
  const claudeHome = (from = env) => getEnv(from, 'CLAUDE_CONFIG_DIR') || path.join(os.homedir(), '.claude');

  // Renaming over a file: on Windows a virus scanner or the indexer may hold the target open for
  // a moment, and the rename fails with EPERM, EACCES or EBUSY; it is retried for up to a second.
  function replaceRename(from, to) {
    for (let attempt = 0; ; attempt++) {
      try { return fs.renameSync(from, to); }
      catch (error) {
        if (!windows || attempt >= 10 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      }
    }
  }

  // What the app's own shell does differently (app/electron/main.cjs, global-talk.cjs,
  // check-display.cjs, app/workspace-config.cjs):
  const mac = platform === 'darwin';
  const linux = platform === 'linux';
  const desktop = {
    // The key 'Mod' and an automatic layout key stand for (ui/keys.mjs): Command on a Mac, else Ctrl.
    modKey: mac ? 'meta' : 'ctrl',
    // What Electron calls the Meta key in a global shortcut.
    metaAccelerator: mac ? 'Command' : 'Super',
    // The window's icon, in packaging/icons: Windows takes an .ico.
    windowIcon: windows ? 'adam.ico' : 'adam-256.png',
    // Only macOS has one open dialog that picks files and folders together.
    picksFilesAndFoldersTogether: mac,
    // Windows groups an app's windows and notifications by its app user model id.
    appUserModelId: windows,
    // Global shortcuts under Wayland go through the desktop's portal, a Chromium feature to turn on.
    globalShortcutsPortal: linux,
    // The real-app check can be given a display of its own, on no screen (KWin's virtual one).
    checkDisplay: linux,
  };

  return { name: windows ? 'win32' : platform, windows, ...desktop, path, getEnv, resolveCommand, lookedFor, missingProgram, shell, baseEnv, loginPath,
    runtimeBases, ipcEndpoint, ipcPrepare, ipcProtect, ...privacy, pathKey, samePath, realFolder, keptFileTarget, expandHome, replaceRename, claudeHome,
    portableFileName };
}

module.exports = { current: platformFor(), platformFor, portableFileName, windowsSegment, RESERVED };
