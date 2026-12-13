// A stand-in chat-completions endpoint for the dry run of the measurement script (measure-prompt-cache.cjs). It
// reports usage the way the real ones do: `openai` counts a request's longest byte prefix shared
// with an earlier request as cached, in whole blocks of 128 "tokens" past a 1,024-token minimum
// (prompt_tokens_details.cached_tokens); `anthropic-compat` sends an empty prompt_tokens_details,
// as Anthropic's compatible layer does; `bare` sends no details at all. A token here is 4 bytes.
// script: (body, index) -> message, the assistant's reply to each request.
function fakeCacheEndpoint({ style = 'openai', script, latencyMs = 0 }) {
  const seen = [];
  const bodies = [];
  const tokens = (bytes) => Math.ceil(bytes / 4);
  const shared = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  async function fetch(url, init) {
    const raw = String(init.body ?? '');
    const body = JSON.parse(raw);
    const index = bodies.length;
    bodies.push(raw);
    // What the model sees: everything but the parameters that do not render into the prompt.
    const rendered = JSON.stringify({ tools: body.tools, messages: body.messages });
    let best = 0;
    for (const earlier of seen) best = Math.max(best, shared(earlier, rendered));
    seen.push(rendered);
    const promptTokens = tokens(rendered.length);
    const reusable = tokens(best);
    const cached = reusable >= 1024 ? Math.floor(reusable / 128) * 128 : 0;
    if (latencyMs) await new Promise((resolve) => setTimeout(resolve, latencyMs * (1 - cached / promptTokens / 2)));
    const message = script(body, index);
    const usage = { prompt_tokens: promptTokens, completion_tokens: 12, total_tokens: promptTokens + 12,
      ...(style === 'openai' ? { prompt_tokens_details: { cached_tokens: cached } } : style === 'anthropic-compat' ? { prompt_tokens_details: {} } : {}) };
    const text = JSON.stringify({ id: 'cmpl-' + index, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage });
    return { ok: true, status: 200, text: async () => text };
  }
  return { fetch, bodies };
}

module.exports = { fakeCacheEndpoint };
