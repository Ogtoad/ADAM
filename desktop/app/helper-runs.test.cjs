// A helper run in Adam's own process with the real workspace and a stand-in provider: its tool
// call goes through the broker and writes to the page, the answer and the log are recorded, the
// append-only prefix is measured in cache.metrics, a cancellation aborts the request to the
// provider, and the access report and the diagnosis say where it ran.
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { openWorkspace, until } = require('../test/headless.cjs');

test('a helper run in the host: tool call through the broker, answer and log, cache metrics, cancellation, access report and diagnosis', async (t) => {
  const workspace = await openWorkspace(t);
  const call = (name, args) => workspace.call(name, args);
  const seen = { requests: 0, holding: false, aborted: false };
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { messages, tools } = JSON.parse(body);
    seen.requests += 1;
    seen.tools = tools?.map((tool) => tool.function.name);
    // Usage as OpenAI reports it: the second request of the loop reuses the first one's prefix.
    seen.bodies = [...(seen.bodies ?? []), body];
    const reused = seen.bodies.length > 1 && body.startsWith(seen.bodies.at(-2).slice(0, -2)) ? 1024 : 0;
    const reply = (message) => response.end(JSON.stringify({ choices: [{ message }],
      usage: { prompt_tokens: 1500, completion_tokens: 9, prompt_tokens_details: { cached_tokens: reused } } }));
    if (messages.some((message) => message.role === 'user' && message.content.startsWith('Hold'))) {
      seen.holding = true;
      response.on('close', () => { if (!response.writableFinished) seen.aborted = true; });
      return;
    }
    if (messages.at(-1).role === 'tool') return reply({ role: 'assistant', content: 'Wrote the line. ' + messages.at(-1).content.slice(0, 40) });
    reply({ role: 'assistant', content: null, tool_calls: [{ id: 'call-1', type: 'function',
      function: { name: 'canvas_write', arguments: JSON.stringify({ markdown: 'Helper line from the stand-in provider' }) } }] });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const before = (await call('models.read', {})).routes.worker;
  try {
    await call('models.save', { providers: { openai: { baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', apiKey: 'stand-in' } },
      routes: { worker: { provider: 'openai', model: 'stand-in' } } });
    const run = await call('agent.dispatch', { prompt: 'Write one line on the canvas.' });
    const done = await until(() => {
      const current = workspace.agents.get(run.runId);
      if (['error', 'cancelled'].includes(current.state)) throw Error('Helper run ' + current.state + ': ' + current.error);
      return current.state === 'complete' && current;
    }, 30000);
    assert.match(done.output, /^Wrote the line\./);
    assert(seen.tools.includes('canvas_write'), 'the run\'s tools reach the provider as functions');
    assert.deepEqual(done.tools.map((tool) => [tool.toolName, tool.success]), [['workspace.recent', true], ['canvas.write', true]]);
    const blocks = (await call('canvas.read', {})).blocks;
    assert(JSON.stringify(blocks).includes('Helper line from the stand-in provider'), 'the tool call wrote to the canvas');
    const events = (await call('agent.logs', { runId: run.runId, stream: 'events' })).entries.map((entry) => entry.text);
    assert(events.some((text) => text.startsWith('Started worker in Adam\'s own process on openai')));
    assert(events.some((text) => text.startsWith('Tool call canvas.write')));
    assert((await call('agent.logs', { runId: run.runId, stream: 'output' })).entries.length > 0);
    const diagnosis = await call('agent.diagnose', { runId: run.runId });
    assert.deepEqual([diagnosis.stage, diagnosis.ranOn, diagnosis.toolCalls], ['finished', 'openai, in Adam\'s own process', 1]);
    assert.equal('cleanup' in diagnosis, false);
    // Each request of the loop was measured, counts only, and is readable by the cache.metrics tool.
    const cache = (await call('cache.metrics', { route: 'openai' })).groups.find((group) => group.kind === 'tool-loop');
    assert.deepEqual([cache.requests, cache.hits, cache.countersMissing, cache.models], [2, 1, 0, ['stand-in']]);
    assert(!JSON.stringify(await call('cache.metrics', {})).includes('Helper line'), 'no prompt or tool text in the metrics');
    const access = await call('access.report', { agent: 'worker' });
    assert.match(access.description, /one run in Adam's own process, completed by the provider its model is on \(openai by default\)/);
    assert.equal(access.tools.some((tool) => tool.tool === 'model.complete'), false);
    // Cancelled mid-completion: the run ends at once and its request to the provider is aborted.
    const held = await call('agent.dispatch', { prompt: 'Hold until cancelled.' });
    await until(() => seen.holding, 15000);
    const stopped = await call('agent.cancelHandoff', { runId: held.runId, turnId: held.turnId });
    assert.equal(stopped.state, 'cancelled');
    await until(() => seen.aborted, 5000);
    const sessions = await call('agent.sessions', {});
    assert(JSON.stringify(sessions).includes(held.runId));
  } finally {
    await call('models.save', { routes: { worker: before }, providers: { openai: { apiKey: '-' } } }).catch(() => {});
    server.close();
  }
});
