const { promisify } = require('node:util');
// The host process guard stops the whole process tree on cancellation, timeout or app exit.
const { execFile } = require('../../runtime/processes.cjs');
const execute = promisify(execFile);

function gitCommand(root, signal) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const launch = (args) => execute('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false',
    '-c', 'core.untrackedCache=false', '-C', root, ...args], {
    signal, maxBuffer: 8 * 1024 * 1024, timeout: 15_000,
    env: { ...env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: args[0] === 'check-ignore' ? '0' : '1' },
  });
  const git = async (...args) => (await launch(args)).stdout;
  git.ignoredDirectories = async (candidates) => {
    if (!candidates.length) return new Set();
    const checking = launch(['check-ignore', '--no-index', '-z', '--stdin']);
    checking.child.stdin.on('error', () => {});
    checking.child.stdin.end(candidates.map((candidate) => './' + candidate + '/\0').join(''));
    try {
      const { stdout } = await checking;
      return new Set(stdout.split('\0').filter(Boolean).map((folder) => folder.slice(2, -1)));
    } catch (error) {
      if (error.code === 1) return new Set();
      throw error;
    }
  };
  return git;
}

module.exports = { gitCommand };
