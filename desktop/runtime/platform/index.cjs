// The one place that chooses the operating system's process and terminal layer. Nothing else in
// Adam asks which system it runs on for processes or terminals; it uses what this exports.
// Why each part is what it is: runtime/PLATFORMS.md.
//
// trees  starting a process tree with an owner, and ending all of it (runtime/processes.cjs builds
//        launch, execFile, killTree and Owner on these):
//   prepare(file, args, { guard, scope, env, cwd, stdio })
//            -> { file, args, options, guarded, unit, self?, started?(child) }: what to spawn so the
//            command runs under the process guard; guard is true (a guard in front), 'self' (the
//            program is its own guard: the pty helpers) or false. A command that cannot be found
//            is prepared as it is, unguarded, so spawn reports its own ENOENT and nothing starts.
//   prepareExec(file, args, execFileOptions) -> { file, args, options, guarded, started? }
//   endTree(childOrPid, { graceMs }) -> Promise, resolved once the tree is gone
//   alive(pid), descendants(pid), guardAvailable(), scopeAvailable(), configure({ prefix }), sweep()
// pty    a pseudoterminal session, run as a self-guarded tree:
//   defaultShell(), environment(shell) -> the variables a terminal inherits,
//   launch({ rows, columns, shell, command, env }) -> { file, args, env } to start with guard 'self',
//   encode({ text } | { rows, columns } | { stop: true }) -> what to write to the helper's stdin.
//   The helper prints "ready" (or why it could not start) as its first stderr line, relays the
//   terminal on stdout, and exits with the command's exit code.
// mergeEnv(...layers)   environment layers merged by the system's rules (names are
//        case-insensitive on Windows).
module.exports = process.platform === 'win32' ? require('./windows.cjs') : require('./posix.cjs');
