// Real-app check: the user approves a command in its shell widget (the Run button) and whoever
// started it learns of it without asking. The voice call gets an ADAM_COMMAND note tied to the
// command; a dispatched helper whose provider answered while its command was still waiting for
// approval (the incident) is not complete until it has been given the outcome and has finished.
const { say } = require('./shell-text.cjs');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { setTimeout: delay } = require('node:timers/promises');

async function wait(check, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(100);
  }
  throw Error('Timed out: ' + String(check).slice(0, 180));
}

async function verifyCommandStatus({ window, workspace, call }) {
  const js = (source) => window.webContents.executeJavaScript(source, true);
  // Click Run in the shell widget of this command, as the user does, once it asks for approval.
  const approveInWidget = (command) => wait(() => js(`(() => {
    const shell = [...document.querySelectorAll('.shell')].find((node) => node.querySelector('.shell-command')?.textContent === ${JSON.stringify(command)});
    if (!shell || shell.dataset.state !== 'awaiting-approval') return false;
    const run = [...shell.querySelectorAll('.shell-approval button')].find((button) => button.textContent === 'Run');
    if (!run || run.hidden || run.disabled) return false;
    shell.scrollIntoView({ block: 'center' });
    run.click();
    return true;
  })()`), 20000);
  const processOf = async (command) => (await call('shell.list', {})).find((process) => process.command === command);

  // The voice call: a stand-in relay takes the notes the call would get.
  const notes = [];
  workspace.attachVoice({ say: async () => {}, note: async (text) => { notes.push(text); } });
  try {
    const command = say('approved in the widget');
    const started = await workspace.callAsVoice('shell.run', { command, title: 'Approval check' });
    assert.equal(started.state, 'awaiting-approval');
    await approveInWidget(command);
    const note = await wait(() => notes.find((text) => text.startsWith('ADAM_COMMAND ') && text.includes(started.processId)));
    await delay(400);
    const mine = notes.filter((text) => text.includes(started.processId));
    assert.equal(mine.length, 1, 'approval and the immediate exit reach the call as one note');
    const body = JSON.parse(note.slice('ADAM_COMMAND '.length));
    assert.deepEqual([body.processId, body.command, body.state, body.decision, body.exitCode], [started.processId, command, 'exited', 'approved', 0]);
    assert.match(body.output, /approved in the widget/);
    assert.match(body.note, /do not run it again or ask for approval again/);
    assert.equal(await wait(() => js(`[...document.querySelectorAll('.shell')].find((node) => node.querySelector('.shell-command')?.textContent === ${JSON.stringify(command)})?.dataset.state`)), 'exited');
    console.log('PASS voice: a command approved in its shell widget reaches the call as an ADAM_COMMAND note with its exit code and output');
  } finally {
    workspace.attachVoice(null);
  }

  // A dispatched helper on a stand-in provider that answers as soon as it sees awaiting-approval.
  // Helpers run commands without approval by default; this check is about one that is asked for.
  await call('permissions.set', { commands: { worker: 'ask' } });
  const seen = { prompts: [] };
  const command = say('helper outcome');
  const server = createServer(async (request, response) => {
    if (request.method === 'GET' && request.url === '/v1/models') {
      response.setHeader('content-type', 'application/json');
      return response.end(JSON.stringify({ data: [{ id: 'stand-in' }] }));
    }
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
      response.writeHead(404);
      return response.end();
    }
    let body = '';
    for await (const chunk of request) body += chunk;
    // The list of its models is asked for too (a session that can hand work on is told the models): it names none.
    if (request.method !== 'POST') { response.end(JSON.stringify({ data: [] })); return; }
    const { messages } = JSON.parse(body);
    const prompt = messages.find((message) => message.role === 'user')?.content ?? '';
    seen.prompts.push(prompt);
    const reply = (message) => response.end(JSON.stringify({ choices: [{ message }] }));
    // The voice-dispatched helper: it runs its command, waits for it, and reports the outcome.
    if (prompt.startsWith(DISPATCHED)) {
      const last = messages.at(-1);
      const called = (name) => messages.some((message) => message.tool_calls?.some((call) => call.function.name === name));
      if (last.role !== 'tool') return reply({ role: 'assistant', content: null, tool_calls: [{ id: 'call-d1', type: 'function', function: { name: 'shell_run', arguments: JSON.stringify({ command: DISPATCHED_COMMAND }) } }] });
      if (!called('shell_wait')) return reply({ role: 'assistant', content: null, tool_calls: [{ id: 'call-d2', type: 'function', function: { name: 'shell_wait', arguments: JSON.stringify({ processId: JSON.parse(last.content).processId, timeoutMs: 45000 }) } }] });
      const waited = JSON.parse(last.content);
      return reply({ role: 'assistant', content: 'Dispatched check: ' + waited.state + ', exit ' + waited.exitCode + ', ' + String(waited.text).trim() });
    }
    const after = prompt.match(/Adam, since then: (\[.*\])\n/);
    if (after) {
      const outcome = JSON.parse(after[1])[0];
      return reply({ role: 'assistant', content: 'Continued: exit ' + outcome.exitCode + ', ' + outcome.output.trim() });
    }
    if (messages.at(-1).role === 'tool') return reply({ role: 'assistant', content: 'The command is waiting for approval.' });
    reply({ role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function', function: { name: 'shell_run', arguments: JSON.stringify({ command, title: 'Helper approval check' }) } }] });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const before = (await call('models.read', {})).routes.worker;
  try {
    await call('models.save', { providers: { openai: { baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', apiKey: 'stand-in' } },
      routes: { worker: { provider: 'openai', model: 'stand-in' } } });
    const run = await call('agent.dispatch', { prompt: 'Inspect the checkout.' });
    // The provider has answered; the run waits for the user rather than ending on a stale answer.
    await wait(async () => (await call('agent.logs', { runId: run.runId, stream: 'events' })).entries.some((entry) => /Waiting for the user's decision/.test(entry.text)), 20000);
    assert.equal(workspace.agents.get(run.runId).state, 'running');
    await approveInWidget(command);
    const done = await wait(() => {
      const current = workspace.agents.get(run.runId);
      if (['error', 'cancelled'].includes(current.state)) throw Error('Helper run ' + current.state + ': ' + current.error);
      return current.state === 'complete' && current;
    }, 30000);
    const process = await processOf(command);
    assert.deepEqual([process.state, process.exitCode, process.decision], ['exited', 0, 'approved']);
    assert(done.output.includes('[Adam: command ' + process.processId + ' (' + command + ') was approved and finished with exit code 0.'), done.output);
    assert.match(done.output, /Continued: exit 0, helper outcome$/);
    assert.equal(seen.prompts.filter((prompt) => prompt.includes('Adam, since then:')).length, 1);
    console.log('PASS helper: a command approved in its shell widget after the provider answered; the run waited, was given the outcome and completed');
    await verifyDispatchedApproval({ workspace, call, approveInWidget, seen });
  } finally {
    await call('models.save', { routes: { worker: before }, providers: { openai: { apiKey: '-' } } }).catch(() => {});
    await call('permissions.set', { commands: { worker: 'allow' } }).catch(() => {});
    server.close();
  }
}

// Work the voice dispatched waits on the user: its helper's command asks for approval. The call is
// told it waits (tied to the dispatch and the command), the dispatch shows it, the user clicks Run in
// the widget, the call is told the outcome, and the helper completes with its result.
const DISPATCHED = 'Dispatched approval check';
const DISPATCHED_COMMAND = say('dispatched helper ran');
async function verifyDispatchedApproval({ workspace, call, approveInWidget, seen }) {
  const notes = [];
  workspace.attachVoice({ say: async (text) => { notes.push('SAID ' + text); }, note: async (text) => { notes.push(text); } });
  const commandNotes = () => notes.filter((text) => text.startsWith('ADAM_COMMAND ')).map((text) => JSON.parse(text.slice('ADAM_COMMAND '.length)));
  try {
    const { dispatchId } = await workspace.callAsVoice('voice.dispatch', { assignment: DISPATCHED + ': run the check command and report it.', speakResult: false });
    const waiting = await wait(() => commandNotes().find((note) => note.dispatchId === dispatchId && note.state === 'awaiting-approval'), 30000);
    assert.deepEqual([waiting.startedBy, waiting.command], ['helper', DISPATCHED_COMMAND]);
    assert.match(waiting.assignment, /^Dispatched approval check: run the check command/);
    assert.match(waiting.note, /in its shell widget/);
    assert.equal(workspace.agents.get(waiting.runId).origin, dispatchId);
    const entry = (await workspace.callAsVoice('voice.dispatches', {})).find((item) => item.id === dispatchId);
    assert(entry.waiting.includes('for the user to approve the command ' + DISPATCHED_COMMAND.split(' ')[0]), entry.waiting);
    assert.equal(entry.sessions[0].awaitingApproval[0].processId, waiting.processId);
    await approveInWidget(DISPATCHED_COMMAND);
    const outcome = await wait(() => commandNotes().find((note) => note.processId === waiting.processId && note.state === 'exited'), 20000);
    assert.deepEqual([outcome.decision, outcome.exitCode, outcome.dispatchId], ['approved', 0, dispatchId]);
    assert.match(outcome.output, /dispatched helper ran/);
    const done = await wait(() => {
      const current = workspace.agents.get(waiting.runId);
      if (['error', 'cancelled'].includes(current.state)) throw Error('Dispatched helper ' + current.state + ': ' + current.error);
      return current.state === 'complete' && current;
    }, 30000);
    assert.match(done.output, /^Dispatched check: exited, exit 0, dispatched helper ran/);
    const result = await wait(() => notes.find((text) => text.startsWith('ADAM_RESULT ') && text.includes(dispatchId)), 20000);
    assert.match(result, /Dispatched check: exited, exit 0/);
    assert.equal(commandNotes().filter((note) => note.processId === waiting.processId && note.state === 'awaiting-approval').length, 1, 'the wait was told once');
    assert(seen.prompts.some((prompt) => prompt.startsWith(DISPATCHED)));
    console.log('PASS voice dispatch: its helper\'s command waited for approval, the call was told so, the user clicked Run in the widget, the call was told the outcome and the helper completed');
  } finally {
    workspace.attachVoice(null);
  }
}

module.exports = { verifyCommandStatus };
