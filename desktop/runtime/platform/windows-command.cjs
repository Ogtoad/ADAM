// Windows command lines, executable lookup and environments: pure functions, tested on any system
// (platform.test.cjs). Windows passes a process one string, not a list of arguments; each program
// splits it itself. Almost all use the Microsoft C runtime's rules (quote()); cmd.exe, which runs
// every .cmd and .bat file, has rules of its own (batch()).
const path = require('node:path').win32;

// The environment variables any Windows program may need and a caller building a small
// environment (as voice/codex.cjs does) would not think of: without SystemRoot, for one, Winsock
// and the crypto libraries fail to load. They are added from Adam's own environment when the
// caller's lacks them. USERPROFILE is where Windows keeps what HOME points to elsewhere.
const ESSENTIAL = ['SystemRoot', 'windir', 'SystemDrive', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
  'ProgramData', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'CommonProgramFiles', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS'];

// Environment variable names are case-insensitive on Windows. A plain object copy of process.env
// is not, so {...process.env, PATH: x} can hold both Path and PATH and which one a program sees is
// left to chance. Layers merge here by name whatever its case: a later value wins, and keeps the
// spelling the name had first. undefined removes a variable.
function mergeEnv(...layers) {
  const names = new Map();   // upper case -> spelling kept
  const merged = {};
  for (const layer of layers) for (const [name, value] of Object.entries(layer ?? {})) {
    const key = name.toUpperCase();
    const kept = names.get(key) ?? name;
    if (value === undefined) { delete merged[kept]; names.delete(key); continue; }
    names.set(key, kept);
    merged[kept] = String(value);
  }
  return merged;
}
const getEnv = (env, name) => { const key = name.toUpperCase(); for (const [k, v] of Object.entries(env ?? {})) if (k.toUpperCase() === key) return v; return undefined; };
function withEssentials(env, from) {
  const missing = ESSENTIAL.filter((name) => getEnv(env, name) === undefined && getEnv(from, name) !== undefined);
  return mergeEnv(Object.fromEntries(missing.map((name) => [name, getEnv(from, name)])), env);
}

// The executable a command name stands for, as cmd.exe would find it: a name with a directory is
// taken relative to cwd; a bare name is looked for along PATH (not in the current folder, which
// cmd.exe would also search: a command from an agent must not run a file it just wrote there).
// A name without an extension gets each of PATHEXT's in turn. exists(file) is injected for tests.
function resolve(command, { env, cwd, exists }) {
  const extensions = String(getEnv(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((ext) => ext.toLowerCase());
  const hasExtension = (file) => extensions.includes(path.extname(file).toLowerCase());
  const tryBase = (base) => {
    if (hasExtension(base) && exists(base)) return base;
    for (const ext of extensions) if (exists(base + ext)) return base + ext;
    return null;
  };
  if (/[\\/]/.test(command) || path.isAbsolute(command)) return tryBase(path.resolve(cwd ?? '.', command));
  for (const dir of String(getEnv(env, 'PATH') ?? '').split(';').filter(Boolean)) {
    const found = tryBase(path.join(dir.replace(/^"|"$/g, ''), command));
    if (found) return found;
  }
  return null;
}
const isBatch = (file) => /\.(cmd|bat)$/i.test(file);

// One argument for the Microsoft C runtime's CommandLineToArgvW rules: quoted when it has a space,
// tab or quote, or is empty; backslashes are doubled only before a quote.
function quote(arg) {
  arg = String(arg);
  if (arg && !/[ \t\n\v"]/.test(arg)) return arg;
  let out = '"';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === '\\') { slashes++; continue; }
    out += ch === '"' ? '\\'.repeat(slashes * 2 + 1) + '"' : '\\'.repeat(slashes) + ch;
    slashes = 0;
  }
  return out + '\\'.repeat(slashes * 2) + '"';
}

// cmd.exe: a .cmd or .bat file only runs through it, and it reads its command line twice over, once
// for the /c line and once more where the batch file passes its arguments on (%*, %1), as npm's
// shims for codex and claude do. So each argument is quoted for the C runtime, then every cmd
// metacharacter is escaped with ^, twice. This is the scheme of the cross-spawn package (MIT), the
// one npm's own tools rely on. A line break cannot be passed to a batch file at all: refused.
const META = /([()\][%!^"`<>&|;, *?])/g;
function batchArgument(arg) {
  arg = String(arg);
  if (/[\r\n]/.test(arg)) throw Object.assign(Error('An argument with a line break cannot be passed to a .cmd or .bat file: ' + JSON.stringify(arg.slice(0, 60))), { code: 'ADAM_BATCH_ARGUMENT' });
  arg = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  return ('"' + arg + '"').replace(META, '^$1').replace(META, '^$1');
}
function batch(file, args, comspec) {
  const line = [file.replace(META, '^$1'), ...args.map(batchArgument)].join(' ');
  return quote(comspec) + ' /d /s /c "' + line + '"';
}
// The complete command line for an executable and its arguments.
function commandLine(file, args, { comspec }) {
  return isBatch(file) ? batch(file, args, comspec) : [file, ...args].map(quote).join(' ');
}

// How a shell runs interactively, and how it runs one command (a terminal session's). The shell
// is chosen elsewhere (settings); its kind is told by its file name.
function shellKind(shell) {
  const name = path.basename(shell).toLowerCase().replace(/\.exe$/, '');
  if (name === 'cmd') return 'cmd';
  if (name === 'powershell' || name === 'pwsh') return 'powershell';
  if (['bash', 'sh', 'zsh', 'dash', 'fish', 'ksh'].includes(name)) return 'posix';
  return 'other';
}
function shellLine(shell, command) {
  const kind = shellKind(shell);
  if (command === undefined) return quote(shell) + ({ powershell: ' -NoLogo', posix: ' -i' }[kind] ?? '');
  // The command is shell text, passed on as it is: /s /c takes everything between the outer quotes.
  if (kind === 'cmd') return quote(shell) + ' /d /s /c "' + command + '"';
  // UTF-16LE in base64: no quoting rule of PowerShell's can get in the way.
  if (kind === 'powershell') return quote(shell) + ' -NoLogo -NoProfile -EncodedCommand ' + Buffer.from(command, 'utf16le').toString('base64');
  if (kind === 'posix') return quote(shell) + ' -c ' + quote(command);
  throw Object.assign(Error('Adam does not know how to run a command with the shell ' + shell + ' (it knows cmd, PowerShell and sh-like shells)'), { code: 'ADAM_UNKNOWN_SHELL' });
}

module.exports = { ESSENTIAL, mergeEnv, getEnv, withEssentials, resolve, isBatch, quote, batchArgument, commandLine, shellKind, shellLine };
