import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { TerminalSessions } from './terminal.mjs';
import { createRequire } from 'node:module';
// These check the operating system itself: on Windows, windows.test.mjs checks the same law there.
const posixOnly = { skip: createRequire(import.meta.url)('./platform/index.cjs').name !== 'posix' && 'checks POSIX processes (sh, /proc, signals); runtime/windows.test.mjs has the Windows equivalents' };

async function eventually(check) {
  // Up to 12 s: these start real processes, and the whole suite runs beside them.
  for (let pass = 0; pass < 400; pass++) {
    const result = await check();
    if (result) return result;
    await delay(30);
  }
  assert.fail('Condition did not become true');
}

test('PTY handles measured resize, command echo, bounded replay, and explicit stop', posixOnly, async () => {
  const shell = process.env.SHELL;
  process.env.SHELL = '/bin/sh';
  const sessions = new TerminalSessions({ historyBytes: 512 });
  try {
    const { sessionId } = await sessions.start();
    sessions.resize(sessionId, 33, 101);
    sessions.input(sessionId, 'stty size\n');
    await eventually(() => Buffer.from(sessions.read(sessionId).data, 'base64').includes('33 101'))
      .catch((error) => { throw Error(error.message + ': the terminal showed ' + JSON.stringify(Buffer.from(sessions.read(sessionId).data, 'base64').toString())); });
    sessions.input(sessionId, 'printf "%1024s\\n" end\n');
    await eventually(() => sessions.read(sessionId).gap);
    const attached = sessions.read(sessionId);
    assert(attached.earliest > 0);
    assert(attached.running);
    const exit = once(sessions, 'exit');
    sessions.stop(sessionId);
    await exit;
    assert.equal(sessions.read(sessionId).running, false);
  } finally {
    sessions.close();
    if (shell === undefined) delete process.env.SHELL;
    else process.env.SHELL = shell;
  }
});

// The process law (runtime/processes.cjs) for terminals, checked against /proc.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const alive = (pid) => { try { const stat = readFileSync('/proc/' + pid + '/stat', 'latin1'); return stat[stat.lastIndexOf(')') + 2] !== 'Z'; } catch { return false; } };
const TREE = 'sleep 320 & echo BG=$!; nohup sleep 321 >/dev/null 2>&1 & echo NOHUP=$!; (setsid sh -c \'echo ESC=$$; exec sleep 322\' &); echo SH=$$\n';
const pidsIn = (text) => Object.fromEntries([...text.matchAll(/([A-Z]+)=(\d+)/g)].map(([, name, pid]) => [name, Number(pid)]));
const output = (sessions, sessionId) => Buffer.from(sessions.read(sessionId).data, 'base64').toString();
async function allGone(pids, ms = 8000) {
  for (const until = Date.now() + ms; Date.now() < until; await delay(25)) if (!pids.some(alive)) return;
  assert.deepEqual(pids.filter(alive), [], 'still running');
}

test('stopping a shell ends its whole tree: background jobs, nohup and a setsid double fork', posixOnly, async (t) => {
  const sessions = new TerminalSessions({ shell: '/bin/sh' });
  t.after(() => sessions.close());   // a failed assertion must not leave a session behind
  const { sessionId } = await sessions.start();
  sessions.input(sessionId, TREE);
  const pids = await eventually(() => { const found = pidsIn(output(sessions, sessionId)); return ['BG', 'NOHUP', 'ESC', 'SH'].every((name) => found[name]) && found; });
  const all = [sessions.sessions.get(sessionId).pid, ...Object.values(pids)];
  assert.ok(all.every(alive));
  await sessions.stop(sessionId);
  await allGone(all);
  await sessions.close();
});

test('a command session that ends takes its background processes; closing the sessions ends every tree', posixOnly, async (t) => {
  const sessions = new TerminalSessions({ shell: '/bin/sh' });
  t.after(() => sessions.close());   // a failed assertion must not leave a session behind
  const first = await sessions.start({ command: 'sleep 323 & echo BG=$!; (setsid sleep 324 & echo ESC=$!)' });
  await eventually(() => !sessions.read(first.sessionId).running);
  const left = Object.values(pidsIn(output(sessions, first.sessionId)));
  assert.equal(left.length, 2);
  await allGone(left);
  const second = await sessions.start();
  sessions.input(second.sessionId, TREE);
  const pids = await eventually(() => { const found = pidsIn(output(sessions, second.sessionId)); return Object.keys(found).length === 4 && found; });
  await sessions.close();
  await allGone([sessions.sessions.get(second.sessionId).pid, ...Object.values(pids)]);
  await assert.rejects(sessions.start(), /closed/);
});

test('the host killed with SIGKILL: no terminal process survives it', posixOnly, async (t) => {
  const runtime = fileURLToPath(new URL('./terminal.mjs', import.meta.url));
  const script = `
    const { TerminalSessions } = await import(${JSON.stringify(runtime)});
    const sessions = new TerminalSessions({ shell: '/bin/sh' });
    const { sessionId } = await sessions.start();
    console.log('BRIDGE=' + sessions.sessions.get(sessionId).pid);
    sessions.on('output', () => process.stdout.write(Buffer.from(sessions.read(sessionId).data, 'base64').toString().replace(/\\s+/g, ' ') + '\\n'));
    sessions.input(sessionId, ${JSON.stringify(TREE)});`;
  // Without a systemd scope: the bridge's PR_SET_PDEATHSIG and parent check do it.
  const host = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, ADAM_PROCESS_SCOPE: '0' } });
  t.after(() => host.kill('SIGKILL'));
  let text = '';
  host.stdout.on('data', (chunk) => { text += chunk; });
  const pids = await eventually(() => { const found = pidsIn(text); return ['BRIDGE', 'BG', 'NOHUP', 'ESC', 'SH'].every((name) => found[name]) && found; });
  assert.ok(Object.values(pids).every(alive));
  host.kill('SIGKILL');
  await allGone(Object.values(pids), 2500);
});
