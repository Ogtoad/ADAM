const test = require('node:test');
const assert = require('node:assert/strict');
const roles = require('./call-roles.cjs');
const { workerTools } = require('../../app/workspace.cjs');

test('a scope names tools a session can have, and keeps only those of the task', () => {
  for (const [name, scope] of Object.entries(roles.SCOPES)) for (const tool of scope.tools) assert.ok(workerTools.includes(tool), name + ' names ' + tool + ', which no session has');
  const all = ['canvas.write', 'shell.run', 'widget.create', 'call.report', 'book.search'];
  assert.deepEqual(roles.scopedTools(all, 'page', ['call.report']), ['canvas.write', 'call.report']);
  assert.deepEqual(roles.scopedTools(all, 'system'), ['shell.run']);
  assert.deepEqual(roles.scopedTools(all, undefined), all);
  // Widgets and the browser are a worker's: a session that follows the call hands them on.
  assert.ok(roles.WORKERS_ONLY.has('widget.create') && roles.WORKERS_ONLY.has('browser.network') && !roles.WORKERS_ONLY.has('canvas.write') && !roles.WORKERS_ONLY.has('source.put'));
  assert.deepEqual(roles.scopedTools(['browser.page', 'canvas.write', 'shell.run'], 'browser'), ['browser.page', 'shell.run']);
  assert.ok(!workerTools.some((name) => name.startsWith('context.')), 'linked files come with the assignment');
  // The page scope is a fraction of what an unscoped session reads on every step.
  assert.ok(roles.SCOPES.page.tools.length < workerTools.length / 3);
});

test('each loop is told its own mechanics: who speaks a result, what a turn is given, and how text goes on the page', () => {
  assert.match(roles.MITOSIS, /handover_context[\s\S]*book: [\s\S]*HOW TO WRITE ON THE PAGE[\s\S]*SPEAKING/);
  assert.match(roles.ORCHESTRATOR, /scope of the task[\s\S]*said to the user as soon as it ends[\s\S]*spoken is true/);
  assert.doesNotMatch(roles.ORCHESTRATOR, /HOW TO WRITE ON THE PAGE/, 'the orchestrator does not write');
  assert.match(roles.WORKER, /said to the user by the voice when you end/);
  assert.equal(roles.handoverContext({ turn: 'turn-1', owed: false, transcript: [], instruction: '' }), JSON.stringify({ handover_context: { turn: 'turn-1' } }, null, 1));
});

test('the browser worker is for connections and API interface programs: traffic through the browser agent, contracts, programs, connections; only it has them', () => {
  const { SCOPES, WORKERS_ONLY, scopedTools } = roles;
  for (const tool of ['browser.network', 'browser.har', 'browser.record', 'api.observed', 'api.workflows', 'api.saveContract', 'program.save', 'program.run', 'connections.list', 'wallet.names'])
    assert.ok(SCOPES.browser.tools.includes(tool) && WORKERS_ONLY.has(tool), tool);
  // Approving a contract and enabling a program stay the user's.
  for (const tool of ['api.approve', 'program.enable', 'wallet.save', 'browser.credentials']) assert.equal(SCOPES.browser.tools.includes(tool), false, tool);
  assert.deepEqual(scopedTools(['api.observed', 'canvas.write', 'widget.create'], 'browser'), ['api.observed']);
  assert.match(SCOPES.browser.brief, /You do not browse for the user[\s\S]*api\.observed[\s\S]*api\.saveContract[\s\S]*Only the user approves[\s\S]*program\.save/);
});

test('each loop is told what a note from Adam is and that acting on it is its job, what is said when a turn ends without a report, and that taking work back is its job', () => {
  for (const role of [roles.MITOSIS, roles.ORCHESTRATOR]) {
    assert.ok(role.includes(roles.NOTES));
    assert.match(role, /stopping its work is your job[\s\S]*sessions\.stop/);
  }
  assert.match(roles.NOTES, /ADAM_TRIGGER[\s\S]*acting on it is your job[\s\S]*a note alone is no reason to speak/);
  assert.match(roles.MITOSIS, /ends with no report, your final message is said instead/);
  assert.doesNotMatch(roles.ORCHESTRATOR, /your final message is said instead/);
  assert.match(roles.ORCHESTRATOR, /Your final message is never said/);
});
