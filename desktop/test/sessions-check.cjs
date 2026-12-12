// Real-app check of followed hosts and the rehearsal (ADAM_REHEARSE): Settings, Web apps and connections lists
// the agent hosts with a way to follow one; a rehearsed session goes through the real journal and
// has a row's worth of attention on the page. Run with ADAM_CHECK_ONLY=sessions ADAM_REHEARSE=1.
const assert = require('node:assert/strict');

async function verifySessions({ js, call, wait }) {
  assert.ok(process.env.ADAM_REHEARSE, 'run this check with ADAM_REHEARSE=1');
  await js(`document.getElementById('settings').click()`);
  await wait(() => js(`Boolean(document.querySelector('[data-tab="coordination"]'))`));
  await js(`document.querySelector('[data-tab="coordination"]').click()`);
  const heading = () => js(`[...document.querySelectorAll('.settings-group h3')].some(h => h.textContent === 'Agent hosts')`);
  await wait(heading);
  const text = await js(`[...document.querySelectorAll('.settings-group')].find(g => g.querySelector('h3')?.textContent === 'Agent hosts').textContent`);
  assert.match(text, /None yet\./);
  assert.match(text, /Follow a host/);
  // A host that is not there is kept and retried, and says so; removing it takes it away.
  await call('sessions.host.add', { name: 'check', socket: '/nonexistent/adam-check.sock' });
  const listed = await wait(async () => { const { hosts } = await call('sessions.hosts', {}); return hosts[0]?.state === 'waiting' ? hosts[0] : null; }, 8000);
  assert.equal(listed.name, 'check');
  // Whether it wakes the assistant is the user's switch, kept with the host.
  assert.equal(listed.wake, undefined);
  assert.deepEqual(await call('sessions.host.wake', { name: 'check', wake: true }), { name: 'check', wake: true });
  assert.equal((await call('sessions.hosts', {})).hosts[0].wake, true);
  await call('sessions.host.remove', { name: 'check' });
  assert.deepEqual((await call('sessions.hosts', {})).hosts, []);
  // The rehearsal, from its button.
  const pressed = await js(`(() => { const b = [...document.querySelectorAll('.settings-group button')].find(b => b.textContent === 'Rehearse a session'); b?.click(); return Boolean(b); })()`);
  assert.equal(pressed, true, 'the rehearsal button is there when Adam is started for it');
  // (The waking rehearsal is there too; it is not pressed here, since it starts a real turn.)
  assert.equal(await js(`[...document.querySelectorAll('.settings-group button')].some(b => b.textContent === 'Rehearse, waking the assistant')`), true);
  const signals = await wait(async () => {
    const found = (await call('signals.search', { query: 'rehearsal' })).filter((event) => event.type?.startsWith('session.'));
    return found.some((event) => event.type === 'session.tool' && event.payload.event === 'waiting') ? found : null;
  }, 15000);
  assert.ok(signals.some((event) => event.type === 'session.started' && event.payload.host === 'rehearsal'));
  assert.ok(signals.every((event) => event.payload.wake === undefined), 'a plain rehearsal flags nothing to wake');
  console.log('PASS sessions: Settings lists agent hosts, an unreachable host waits and is removed, a rehearsed session is journaled');
}

module.exports = { verifySessions };
