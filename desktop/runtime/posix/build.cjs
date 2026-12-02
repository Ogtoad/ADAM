// Builds runtime/posix/adam-posix from adam-posix.c: the process guard and pseudoterminal for
// Linux and macOS (PLATFORMS.md). One source file against the C library alone.
//   on Linux, for Linux    cc (or ADAM_CC)
//   on macOS, for macOS    cc, for either processor (-arch)
//   on Linux, for macOS    zig cc (or ADAM_ZIG), which carries macOS's library stubs; without zig
//                          this cannot be built here, and the package falls back to Python
// Usage: node desktop/runtime/posix/build.cjs [output] [--target=linux|darwin] [--arch=x64|arm64]
// Prints the path of what it built.
const childProcess = require('node:child_process');
const path = require('node:path');

const SOURCE = path.join(__dirname, 'adam-posix.c');
const FLAGS = ['-O2', '-Wall', '-Wextra', '-Werror'];

function run(file, args) {
  const result = childProcess.spawnSync(file, args, { encoding: 'utf8' });
  if (result.error) throw Object.assign(Error(file + ' could not be run (' + result.error.code + ')'), { code: 'NO_COMPILER' });
  if (result.status !== 0) throw Error(file + ' failed:\n' + result.stdout + result.stderr);
}
const has = (file) => !childProcess.spawnSync(file, ['--version'], { stdio: 'ignore' }).error;

// The compiler and its arguments for a target, or an error that says why there is none here.
function compiler({ target = process.platform, arch = process.arch, host = process.platform, hostArch = process.arch, env = process.env, available = has } = {}) {
  if (!['linux', 'darwin'].includes(target) || !['x64', 'arm64'].includes(arch)) throw Error('adam-posix is for linux and darwin, x64 and arm64');
  const cc = env.ADAM_CC || 'cc';
  if (target === 'darwin' && host === 'darwin') return { file: cc, args: ['-arch', arch === 'arm64' ? 'arm64' : 'x86_64', '-mmacosx-version-min=12.0', ...FLAGS] };
  if (target === host && arch === hostArch) return { file: cc, args: FLAGS };
  const zig = env.ADAM_ZIG || 'zig';
  if (available(zig)) return { file: zig, args: ['cc', '-target', (arch === 'arm64' ? 'aarch64' : 'x86_64') + (target === 'darwin' ? '-macos.12.0' : '-linux-gnu'), ...FLAGS] };
  throw Object.assign(Error(`adam-posix cannot be built for ${target}-${arch} on ${host}-${hostArch}: that needs zig (zig cc), or a build on ${target}`), { code: 'NO_COMPILER' });
}

function build(output = path.join(__dirname, 'adam-posix'), options = {}) {
  const { file, args } = compiler(options);
  run(file, [...args, SOURCE, '-o', output]);
  return output;
}

if (require.main === module) {
  const flag = (name) => process.argv.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
  const output = process.argv.slice(2).find((a) => !a.startsWith('--'));
  try { console.log(build(output && path.resolve(output), { target: flag('target'), arch: flag('arch') })); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { build, compiler };
