// Builds runtime/win/adam-win.exe (x64) from adam-win.c with clang and lld, on Linux or on
// Windows. The program uses kernel32 alone and no C runtime, so all it needs is Windows headers
// and an import library for kernel32, which is made here from the list below (llvm-dlltool):
//   headers   ADAM_WIN_INCLUDE, else Wine's (/usr/include/wine/windows) or mingw-w64's on
//             Linux; on Windows without it, the Windows SDK's (clang finds them itself when the
//             Visual Studio Build Tools are installed)
//   tools     clang, lld and llvm-dlltool (one LLVM installation), or ADAM_CLANG for clang
// Usage: node desktop/runtime/win/build.cjs [output.exe]. Prints the path of what it built.
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const KERNEL32 = ['AssignProcessToJobObject', 'CloseHandle', 'ClosePseudoConsole', 'CreateEventW', 'CreateJobObjectW', 'CreatePipe',
  'CreateProcessW', 'CreatePseudoConsole', 'CreateThread', 'ExitProcess', 'GenerateConsoleCtrlEvent', 'GetEnvironmentVariableW',
  'GetExitCodeProcess', 'GetLastError', 'GetModuleHandleW', 'GetProcAddress', 'GetProcessHeap', 'GetStartupInfoW', 'GetStdHandle',
  'HeapAlloc', 'InitializeProcThreadAttributeList', 'OpenProcess', 'QueryInformationJobObject', 'ReadFile', 'ResizePseudoConsole',
  'ResumeThread', 'SetConsoleCtrlHandler', 'SetEnvironmentVariableW', 'SetEvent', 'SetHandleInformation', 'SetInformationJobObject',
  'SetStdHandle', 'Sleep', 'TerminateJobObject', 'TerminateProcess', 'UpdateProcThreadAttribute', 'WaitForMultipleObjects',
  'WaitForSingleObject', 'WriteFile'];

function headers() {
  if (process.env.ADAM_WIN_INCLUDE) return process.env.ADAM_WIN_INCLUDE.split(path.delimiter);
  if (fs.existsSync('/usr/include/wine/windows/windows.h')) return ['/usr/include/wine/windows', '/usr/include/wine/msvcrt'];
  return ['/usr/x86_64-w64-mingw32/include', '/usr/share/mingw-w64/include'].filter((dir) => fs.existsSync(path.join(dir, 'windows.h'))).slice(0, 1);
}
function run(file, args) {
  const result = childProcess.spawnSync(file, args, { encoding: 'utf8' });
  if (result.error) throw Error(file + ' could not be run (' + result.error.code + '): install LLVM (clang, lld, llvm-dlltool)');
  if (result.status !== 0) throw Error(file + ' failed:\n' + result.stdout + result.stderr);
}

function build(output = path.join(__dirname, 'adam-win.exe')) {
  const clang = process.env.ADAM_CLANG || 'clang';
  const dlltool = process.env.ADAM_DLLTOOL || 'llvm-dlltool';
  const include = headers();
  if (!include.length && process.platform !== 'win32') throw Error('No Windows headers: install wine or mingw-w64 headers, or set ADAM_WIN_INCLUDE');
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'adam-win-'));
  try {
    const gnu = include.length > 0;
    const def = path.join(work, 'kernel32.def');
    fs.writeFileSync(def, 'LIBRARY kernel32.dll\nEXPORTS\n' + KERNEL32.join('\n') + '\n');
    const lib = path.join(work, gnu ? 'libkernel32.a' : 'kernel32.lib');
    run(dlltool, ['-m', 'i386:x86-64', '-d', def, '-l', lib]);
    const common = ['-O2', '-ffreestanding', '-fno-builtin', '-fno-stack-protector', '-mno-stack-arg-probe', '-nostdlib', '-Wall', '-Werror', '-fuse-ld=lld'];
    const args = gnu
      ? ['--target=x86_64-w64-windows-gnu', ...include.flatMap((dir) => ['-isystem', dir]), ...common, '-Wl,--entry=start_helper', '-Wl,--subsystem,console', '-Wl,--no-insert-timestamp']
      : ['--target=x86_64-pc-windows-msvc', ...common, '-Wl,/entry:start_helper', '-Wl,/subsystem:console', '-Wl,/Brepro'];
    run(clang, [...args, path.join(__dirname, 'adam-win.c'), lib, '-o', output]);
    return output;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try { console.log(build(process.argv[2] && path.resolve(process.argv[2]))); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { build };
