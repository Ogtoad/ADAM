// The platform layer, with a fake Windows (a file map and its environment) and the real Linux.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { platformFor, portableFileName, windowsSegment, current } = require('./platform.cjs');

// A Windows file system as a map of path -> contents (case-insensitive, as NTFS is).
function fakeFs(files) {
  const table = new Map(Object.entries(files).map(([name, text]) => [name.toLowerCase(), text]));
  const missing = () => Object.assign(Error('ENOENT'), { code: 'ENOENT' });
  return {
    constants: fs.constants,
    statSync: (file) => { if (!table.has(String(file).toLowerCase())) throw missing(); return { isFile: () => true, isDirectory: () => false }; },
    accessSync: (file) => { if (!table.has(String(file).toLowerCase())) throw missing(); },
    readFileSync: (file) => { const text = table.get(String(file).toLowerCase()); if (text === undefined) throw missing(); return text; },
  };
}
const npmShim = (target) => '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\n' +
  'IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\n' +
  'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\' + target + '" %*\r\n';
const npm = 'C:\\Users\\ada\\AppData\\Roaming\\npm';
const windowsEnv = { Path: npm + ';C:\\Program Files\\nodejs;C:\\Windows\\System32', PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS;.JS', SystemRoot: 'C:\\Windows',
  ComSpec: 'C:\\Windows\\System32\\cmd.exe', TEMP: 'C:\\Users\\ada\\AppData\\Local\\Temp', USERPROFILE: 'C:\\Users\\ada' };

test('Windows: npm .cmd shims resolve to the program they run, an .exe as it is, a missing program to null', () => {
  const win = platformFor({ platform: 'win32', env: windowsEnv, fs: fakeFs({
    [npm + '\\codex']: '#!/bin/sh\n', [npm + '\\codex.cmd']: npmShim('node_modules\\@openai\\codex\\bin\\codex.js'),
    [npm + '\\node_modules\\@openai\\codex\\bin\\codex.js']: '',
    [npm + '\\claude.cmd']: npmShim('node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe'),
    [npm + '\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe']: '',
    'C:\\Program Files\\nodejs\\node.exe': '', 'C:\\Windows\\System32\\git.exe': '',
    [npm + '\\tool.bat']: '@echo hello %*\r\n',
  }) });
  // PATH is spelt Path in a copy of the Windows environment; the lookup does not mind.
  assert.deepEqual(win.resolveCommand('codex'), { file: 'C:\\Program Files\\nodejs\\node.exe', args: [npm + '\\node_modules\\@openai\\codex\\bin\\codex.js'], found: npm + '\\codex.cmd' });
  assert.deepEqual(win.resolveCommand('claude'), { file: npm + '\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe', args: [], found: npm + '\\claude.cmd' });
  assert.equal(win.resolveCommand('git').file, 'C:\\Windows\\System32\\git.exe');
  assert(win.samePath(win.resolveCommand('GIT.EXE').file, 'C:\\Windows\\System32\\git.exe'));
  assert.equal(win.resolveCommand('tool').batch, true, 'a batch file that is no npm shim is left to the process layer to quote');
  assert.equal(win.resolveCommand('gh'), null);
  assert.match(win.missingProgram('gh', 'GitHub'), /gh\.com, gh\.exe, gh\.bat, gh\.cmd/);
});

test('Windows: the shell is ADAM_SHELL, else PowerShell 7, else Windows PowerShell, else cmd.exe', () => {
  const powershell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const only = (files) => platformFor({ platform: 'win32', env: windowsEnv, fs: fakeFs(files) });
  assert.equal(only({ 'C:\\Program Files\\PowerShell\\7\\pwsh.exe': '', [powershell]: '' }).shell({ env: { ...windowsEnv, Path: windowsEnv.Path + ';C:\\Program Files\\PowerShell\\7' } }), 'C:\\Program Files\\PowerShell\\7\\pwsh.exe');
  assert.equal(only({ [powershell]: '' }).shell(), powershell);
  assert.equal(only({}).shell(), windowsEnv.ComSpec);
  assert.equal(only({ [powershell]: '' }).shell({ env: { ...windowsEnv, ADAM_SHELL: 'C:\\msys64\\usr\\bin\\bash.exe' } }), 'C:\\msys64\\usr\\bin\\bash.exe');
  assert.equal(only({ [powershell]: '' }).shell({ checking: true }), windowsEnv.ComSpec);
});

test('Linux: the shell and the child environment are what they were before the platform layer', () => {
  const linux = platformFor({ platform: 'linux', env: { SHELL: '/usr/bin/fish', HOME: '/home/ada', PATH: '/usr/bin', SECRET: 'x' } });
  assert.equal(linux.shell(), '/usr/bin/fish');
  assert.equal(linux.shell({ checking: true }), '/bin/sh');
  assert.equal(platformFor({ platform: 'linux', env: {} }).shell(), '/bin/sh');
  assert.deepEqual(linux.baseEnv(), { HOME: '/home/ada', PATH: '/usr/bin' });
  const win = platformFor({ platform: 'win32', env: { ...windowsEnv, SECRET: 'x' } }).baseEnv();
  assert.equal(win.SystemRoot, 'C:\\Windows');
  assert.equal(win.PATH, windowsEnv.Path);
  assert.equal(win.SECRET, undefined);
});

test('Linux: commands are found on PATH as before, by name', { skip: process.platform === 'win32' && 'checks the lookup on the system it runs on; the Windows lookup has its own tests above' }, () => {
  const found = current.resolveCommand('sh');
  assert.equal(found.file, 'sh');
  assert.deepEqual(found.args, []);
  assert.equal(current.resolveCommand('no-such-program-adam'), null);
});

test('file names from titles are valid on Windows, Linux and macOS alike', () => {
  assert.equal(portableFileName('Notes: Q3/Q4 <draft>?'), 'Notes- Q3-Q4 -draft-');
  assert.equal(portableFileName('CON'), 'CON-');
  assert.equal(portableFileName('aux.txt'), 'aux-.txt');
  assert.equal(portableFileName('Trailing dots...  '), 'Trailing dots');
  assert.equal(portableFileName('   '), 'Book');
  assert.equal(portableFileName('Plain title'), 'Plain title');
});

test('kept files are written out under names Windows accepts, one file per book name', () => {
  const win = platformFor({ platform: 'win32', env: windowsEnv });
  assert.equal(win.keptFileTarget('C:\\T\\files', 'browser-har/s1.har'), 'C:\\T\\files\\browser-har\\s1.har');
  const names = ['a:b.txt', 'a%3Ab.txt', 'CON', 'con.json', 'x?.txt', 'end.', 'end ', 'q"<>|*.txt'];
  const segments = names.map(windowsSegment);
  for (const segment of segments) assert.doesNotMatch(segment, /[<>:"|?*\\/]|[. ]$|^(con|aux|prn|nul)(\.|$)/i, segment);
  assert.equal(new Set(segments).size, names.length, 'no two book names share a file name');
  assert.equal(platformFor({ platform: 'linux' }).keptFileTarget('/run/h/files', 'a:b/c?.txt'), '/run/h/files/a:b/c?.txt');
});

test('paths: Windows compares them case-insensitively, Linux exactly', () => {
  const win = platformFor({ platform: 'win32', env: windowsEnv });
  assert(win.samePath('C:\\Users\\Ada\\Proj', 'c:/users/ada/proj/'));
  assert.equal(win.pathKey('C:\\Users\\Ada\\Proj'), win.pathKey('c:\\USERS\\ada\\proj'));
  const linux = platformFor({ platform: 'linux' });
  assert(!linux.samePath('/home/ada/Proj', '/home/ada/proj'));
  assert.equal(linux.pathKey('/home/ada/proj/'), '/home/ada/proj');
  assert.equal(win.expandHome('~\\notes'), path.win32.join(os.homedir(), 'notes'));
  assert.equal(linux.expandHome('~/notes'), path.posix.join(os.homedir(), 'notes'));
});

test('the local endpoint: a socket in the runtime folder on Linux, a named pipe on Windows', () => {
  assert.equal(platformFor({ platform: 'linux' }).ipcEndpoint('/run/user/1000/adam-x/b/ipc'), '/run/user/1000/adam-x/b/ipc/local.sock');
  const win = platformFor({ platform: 'win32', env: windowsEnv });
  const pipe = win.ipcEndpoint('C:\\Users\\ada\\AppData\\Local\\Temp\\adam-x\\b\\ipc');
  assert.match(pipe, /^\\\\\.\\pipe\\adam-[0-9a-f]{32}$/);
  assert.equal(win.ipcEndpoint('c:\\users\\ada\\appdata\\local\\temp\\adam-x\\b\\ipc'), pipe, 'the same folder, however spelt, has the same pipe');
  assert(pipe.length < 256);
});

test('runtime folders: memory-backed on Linux where there is a tmpfs, never claimed on Windows', () => {
  const [first] = platformFor({ platform: 'win32', env: windowsEnv }).runtimeBases();
  assert.equal(first.memoryBacked, false);
  assert.equal(first.dir, windowsEnv.TEMP);
  const linux = platformFor({ platform: 'linux', env: { XDG_RUNTIME_DIR: '/run/user/1000' } }).runtimeBases();
  assert.deepEqual(linux.map((base) => [base.dir, base.memoryBacked]).slice(0, 2), [['/run/user/1000', true], ['/dev/shm', true]]);
  assert.equal(linux.at(-1).memoryBacked, false);
});

test('a rename over a file a scanner holds is retried on Windows, not on Linux', () => {
  let calls = 0;
  const busy = { ...fs, renameSync: () => { if (++calls < 3) throw Object.assign(Error('EPERM'), { code: 'EPERM' }); } };
  platformFor({ platform: 'win32', env: windowsEnv, fs: busy }).replaceRename('a', 'b');
  assert.equal(calls, 3);
  calls = 0;
  assert.throws(() => platformFor({ platform: 'linux', fs: busy }).replaceRename('a', 'b'), /EPERM/);
  assert.equal(calls, 1);
});

test('POSIX file modes are asserted only where they mean something', { skip: process.platform !== 'win32' && 'checks the Windows answer; runs on Windows' }, () => {
  assert.equal(current.posixModes, false);
  assert.match(current.how, /access control list/);
});

test('Claude Code\'s config folder: CLAUDE_CONFIG_DIR, else .claude in the home folder', () => {
  assert.equal(platformFor({ platform: 'win32', env: { ...windowsEnv, claude_config_dir: 'D:\\claude' } }).claudeHome(), 'D:\\claude');
  assert.equal(platformFor({ platform: 'linux', env: {} }).claudeHome(), path.posix.join(os.homedir(), '.claude'));
});

test('macOS: the login shell\'s PATH comes first, asked interactively, then plainly, then Homebrew\'s folders; nowhere else is anything asked', () => {
  const env = { PATH: '/usr/bin:/bin', SHELL: '/bin/zsh' };
  const calls = [];
  const answering = (answers) => (file, args, options) => {
    calls.push([file, args[0]]);
    assert.match(args[1], /printf .*"\$PATH"/);
    assert.equal(options.timeout, 4000);
    return { stdout: answers[args[0]] ?? '' };
  };
  const mac = platformFor({ platform: 'darwin', env });
  // A profile that prints as it starts does not get in the way; a relative entry is dropped.
  assert.equal(mac.loginPath({ run: answering({ '-ilc': 'Welcome back\n__ADAM_PATH__/opt/homebrew/bin:.:/Users/ada/.local/bin:/usr/bin__ADAM_PATH__' }) }),
    '/opt/homebrew/bin:/Users/ada/.local/bin:/usr/bin:/bin');
  assert.deepEqual(calls, [['/bin/zsh', '-ilc']]);
  calls.length = 0;
  assert.equal(mac.loginPath({ run: answering({ '-lc': '__ADAM_PATH__/usr/local/bin:/usr/bin__ADAM_PATH__' }) }), '/usr/local/bin:/usr/bin:/bin');
  assert.deepEqual(calls.map((call) => call[1]), ['-ilc', '-lc']);
  assert.equal(mac.loginPath({ run: () => { throw Error('no shell'); } }), '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin');
  assert.equal(platformFor({ platform: 'linux', env }).loginPath({ run: () => assert.fail('not asked on Linux') }), null);
});

test('a socket path that fits is the book folder\'s own; one too long for the system is a short one in a private folder under /tmp', () => {
  const uid = os.userInfo().uid;
  const mac = platformFor({ platform: 'darwin' });
  const linux = platformFor({ platform: 'linux' });
  assert.equal(mac.ipcEndpoint('/run/user/1000/adam/b1'), '/run/user/1000/adam/b1/local.sock');
  // macOS's own temporary folder with a book's runtime folder in it: over 104 bytes there, under 108 on Linux.
  const long = '/var/folders/zz/zyxvpxvq6csfxvn_n0000000000000/T/adam-runtime-501/0123456789abcdef0123456789abc';
  assert.equal(Buffer.byteLength(long + '/local.sock'), 106);
  const short = mac.ipcEndpoint(long);
  assert.match(short, new RegExp('^/tmp/adam-' + uid + '/[0-9a-f]{24}\\.sock$'));
  assert.equal(mac.ipcEndpoint(long), short, 'the same folder gives the same endpoint');
  assert.notEqual(mac.ipcEndpoint(long + '2'), short);
  assert.equal(linux.ipcEndpoint(long), long + '/local.sock');
  assert.match(linux.ipcEndpoint(long + '/deeper'), /^\/tmp\/adam-/);
  // Preparing it makes the folder, the user's alone, and clears a stale socket; a folder others can enter is refused.
  // (Checked where folders have owners and modes: a Windows host has neither, and uses a pipe.)
  if (process.platform === 'win32') return;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-socket-'));
  const made = [];
  const fakeFs = { ...fs, mkdirSync: (dir, options) => { made.push([dir, options.mode]); fs.mkdirSync(path.join(base, 'private'), { mode: options.mode }); },
    lstatSync: () => fs.lstatSync(path.join(base, 'private')), rmSync: (file) => made.push(['rm', file]) };
  platformFor({ platform: 'darwin', fs: fakeFs }).ipcPrepare(short);
  assert.deepEqual(made, [['/tmp/adam-' + uid, 0o700], ['rm', short]]);
  fs.chmodSync(path.join(base, 'private'), 0o755);
  assert.throws(() => platformFor({ platform: 'darwin', fs: { ...fakeFs, mkdirSync: () => { throw Object.assign(Error('exists'), { code: 'EEXIST' }); } } }).ipcPrepare(short), /not a private folder/);
});

test('what the app\'s shell does differently is named here, per platform', () => {
  const facts = (platform) => { const p = platformFor({ platform }); return [p.modKey, p.metaAccelerator, p.windowIcon, p.picksFilesAndFoldersTogether, p.appUserModelId, p.globalShortcutsPortal, p.checkDisplay]; };
  assert.deepEqual(facts('linux'), ['ctrl', 'Super', 'adam-256.png', false, false, true, true]);
  assert.deepEqual(facts('darwin'), ['meta', 'Command', 'adam-256.png', true, false, false, false]);
  assert.deepEqual(facts('win32'), ['ctrl', 'Super', 'adam.ico', false, true, false, false]);
});

// The rule (app/electron/PLATFORMS.md): app and feature code asks this module, and only the
// platform layer itself and the build, packaging and check scripts test process.platform.
test('process.platform is tested only in the platform layer and in build, packaging and check scripts', () => {
  const desktop = path.join(__dirname, '..');
  const exempt = (file) => /^(packaging|dev|test)\//.test(file) || /(^|\/)build\.cjs$/.test(file) || /^runtime\/platform(\/|\.)/.test(file);
  const hits = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const file = path.relative(desktop, full).split(path.sep).join('/');
      if (entry.isDirectory()) { if (!['node_modules', 'native', 'dist', 'out'].includes(entry.name) && !entry.name.startsWith('.')) walk(full); continue; }
      if (!/\.(c|m)?js$|\.html$/.test(entry.name) || exempt(file)) continue;
      fs.readFileSync(full, 'utf8').split('\n').forEach((line, at) => { if (/process\s*\.\s*platform\b/.test(line)) hits.push(file + ':' + (at + 1)); });
    }
  })(desktop);
  assert.deepEqual(hits, [], 'ask runtime/platform.cjs instead of testing process.platform');
});
