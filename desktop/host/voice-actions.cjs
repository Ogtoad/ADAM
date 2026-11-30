// Client-managed voice handoffs can carry natural-language requests as well as
// structured dynamic-tool calls. Resolve explicit UI commands against host IDs.
async function voiceHandoff(text, id, call, coordinate, signal, kind, beforeAdmission) {
  signal?.throwIfAborted();
  async function invoke(name, args) {
    signal?.throwIfAborted();
    const result = await call(name, args);
    signal?.throwIfAborted();
    return result;
  }
  const request = text
    .trim()
    .replace(/^(please\s+|can you\s+|could you\s+)+/i, '')
    .replace(/[.!?]+$/, '');
  if (/^(?:show|open)(?: me)? (?:the )?processes(?: panel)?$/i.test(request)) {
    const result = await invoke('workspace.processes', {});
    return result.outcome === 'applied'
      ? 'The Processes panel is open.'
      : 'The Processes panel is available in the workspace.';
  }
  let match = request.match(/^(highlight|select|show) (?:the )?(?:block|paragraph) (\d+)$/i);
  if (match) {
    const doc = await invoke('canvas.read', {}),
      page = doc.pages.find((p) => p.id === doc.pageId);
    const block = page?.blocks[Number(match[2]) - 1];
    if (!block) return 'That paragraph is outside the current page.';
    const result = await invoke('ui.effect', {
      target: { canvasId: doc.id, element: { kind: 'block', id: block.id } },
      action: match[1].toLowerCase(),
      ack: true,
    });
    return result.outcome === 'applied' ? 'Done.' : 'The view could not confirm the indication.';
  }
  match = request.match(/^(?:search|find|retrieve) recent changes(?: for (.+))?$/i);
  if (match) {
    const events = await invoke('changes.search', { text: match[1] || '', limit: 5 });
    return events.length
      ? events.map((e) => e.type + ' at ' + e.utcTime).join('. ')
      : 'There are no matching recorded changes.';
  }
  if (/^(?:what is |show |check )?(?:the )?(?:handoff|worker) status$/i.test(request)) {
    const { runs } = await invoke('agent.status', {});
    return runs.length
      ? runs
          .slice(0, 4)
          .map((r) => r.prompt.slice(0, 60) + ': ' + r.state + (r.error ? ' (' + r.error.slice(0, 80) + ')' : ''))
          .join('. ')
      : 'There are no recorded handoffs.';
  }
  if (kind === 'presentation') return 'I could not resolve that workspace target.';
  const result = await coordinate(text, id, signal, beforeAdmission);
  signal?.throwIfAborted();
  return result.output;
}
module.exports = { voiceHandoff };
