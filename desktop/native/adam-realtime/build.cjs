// Builds the call module (adam-realtime.node) for a target with cargo, optimized and stripped.
//   node desktop/native/adam-realtime/build.cjs [output] [--target=linux|win32|darwin] [--arch=x64|arm64]
// Without an output it is written to prebuilt/<target>-<arch>/, where the package build takes
// it from (packaging/build.cjs), and for this machine's own target also beside this file, where
// a checkout loads it from (voice/codex-embedded.cjs). Prints the path of what it built.
//
// It needs Rust (the version in rust-toolchain.toml; rustup installs it by itself), a C compiler
// and, on Linux, perl and make for the OpenSSL it compiles in. Another system's target is not
// built here: each one is built on its own system (.github/workflows/build.yml).
const childProcess = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const NAME = 'adam-realtime.node';
const TRIPLES = {
  'linux-x64': 'x86_64-unknown-linux-gnu', 'linux-arm64': 'aarch64-unknown-linux-gnu',
  'darwin-x64': 'x86_64-apple-darwin', 'darwin-arm64': 'aarch64-apple-darwin',
  'win32-x64': 'x86_64-pc-windows-msvc', 'win32-arm64': 'aarch64-pc-windows-msvc',
};
// What cargo names the library it builds for a target.
const library = (target) => (target === 'win32' ? 'adam_realtime.dll' : target === 'darwin' ? 'libadam_realtime.dylib' : 'libadam_realtime.so');
// Where the module for a target is kept once built, for the package build to take.
const prebuilt = (target, arch) => path.join(__dirname, 'prebuilt', target + '-' + arch, NAME);

function build(output, { target = process.platform, arch = process.arch, host = process.platform, hostArch = process.arch, env = process.env, run = childProcess.spawnSync } = {}) {
  const triple = TRIPLES[target + '-' + arch];
  if (!triple) throw Error('adam-realtime is built for ' + Object.keys(TRIPLES).join(', '));
  // One system builds for itself; macOS for either processor, and Windows for arm64 too.
  if (target !== host || (arch !== hostArch && target === 'linux'))
    throw Object.assign(Error(`adam-realtime cannot be built for ${target}-${arch} on ${host}-${hostArch}: build it on ${target}`), { code: 'NO_COMPILER' });
  const cargo = env.ADAM_CARGO || 'cargo';
  const result = run(cargo, ['build', '--release', '--locked', '--target', triple], { cwd: __dirname, stdio: 'inherit', env });
  if (result.error) throw Object.assign(Error(cargo + ' could not be run (' + result.error.code + ')'), { code: 'NO_COMPILER' });
  if (result.status !== 0) throw Error('cargo build failed for ' + triple);
  const targetDir = env.CARGO_TARGET_DIR ? path.resolve(__dirname, env.CARGO_TARGET_DIR) : path.join(__dirname, 'target');
  const built = path.join(targetDir, triple, 'release', library(target));
  if (!output && target === host && arch === hostArch) fs.copyFileSync(built, path.join(__dirname, NAME));
  output ??= prebuilt(target, arch);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.copyFileSync(built, output);
  return output;
}

if (require.main === module) {
  const flag = (name) => process.argv.find((a) => a.startsWith('--' + name + '='))?.slice(name.length + 3);
  const output = process.argv.slice(2).find((a) => !a.startsWith('--'));
  try { console.log(build(output && path.resolve(output), { target: flag('target'), arch: flag('arch') })); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { build, prebuilt, library, TRIPLES, NAME };
