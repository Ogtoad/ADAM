// The shell text the real-app check runs, for the shell it runs in: sh on Linux, cmd.exe on
// Windows (runtime/platform.cjs shell({ checking })). The check is about what Adam does with a
// command, so each of these is the plainest command of its kind in that shell.
const windows = process.platform === 'win32';

// A command that prints a line and exits with 0.
const say = (text) => (windows ? 'echo ' + text : "printf '" + text + "\\n'");
// Typed into a terminal: prints 63, which the typed text itself does not contain.
const typedSum = windows ? 'set /a 9*7\r\n' : "printf '%s%s\\n' 6 3\n";
// A command that stays running and prints the process ids of its tree as NAME=pid: the shell's
// own (SH) and, where the shell can start one, a background child's (BG).
const tree = windows
  ? 'powershell -NoProfile -Command "Write-Output (\'SH=\' + $PID); Start-Sleep 341"'
  : 'sleep 341 & echo BG=$!; echo SH=$$; wait';
const treeNames = windows ? ['SH'] : ['BG', 'SH'];
// Whether a process is running (and not a zombie waiting to be collected).
const fs = require('node:fs');
const running = (pid) => {
  if (windows) { try { process.kill(pid, 0); return true; } catch { return false; } }
  try { const stat = fs.readFileSync('/proc/' + pid + '/stat', 'latin1'); return stat[stat.lastIndexOf(')') + 2] !== 'Z'; } catch { return false; }
};

module.exports = { say, typedSum, tree, treeNames, running };
