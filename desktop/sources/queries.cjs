const { tablePlain } = require('../canvas/blocks/tables.cjs');

function readBookItem(canvas, ref) {
  const id = ref.id ?? ref.blockId;
  if (ref.kind === 'panel') {
    const panel = canvas.panels().find(item => item.id === id);
    if (!panel) throw Error('Unknown panel ' + id);
    return { id, kind: panel.kind, title: panel.config?.title, placement: panel.placement };
  }
  for (const chapter of canvas.whole().chapters) {
    if (ref.chapterId && ref.chapterId !== chapter.id) continue;
    const blocks = Array.isArray(chapter.blocks) ? chapter.blocks : chapter.pages.flatMap(page => page.blocks);
    const target = blocks.find(block => block.id === id || block.logicalId === id);
    if (!target) continue;
    const logicalId = target.logicalId ?? target.id;
    const parts = blocks.filter(block => (block.logicalId ?? block.id) === logicalId);
    const text = parts.map(block => block.kind === 'table' ? tablePlain(block) : block.kind === 'image' ? block.alt ?? '' :
      (block.runs ?? []).map(run => run.text).join('')).join('');
    return { chapterId: chapter.id, ...(chapter.pages && { pageId: chapter.pages.find(page => page.blocks.includes(target))?.id }), id: logicalId, kind: target.kind, text };
  }
  throw Error('content.read: unknown block ' + id);
}

function registerSourceQueries({ add, sources, user, scope, bookSources, adapters, agents, canvas, call }) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  const obj = { type: 'object' };
  add('signals.search', { query: str }, [], ({ query = '' }) =>
    sources.recent(user, { selector: { scope }, text: query }),
  );
  add(
    'sources.action',
    { operationId: str, args: obj },
    ['operationId', 'args'],
    ({ operationId, args }) => {
      if (operationId === 'openDiff' || operationId === 'openContent')
        return bookSources.content(args.ref) ?? adapters.resolveContent(user, args.ref);
      if (operationId === 'openRun') return agents.get(args.runId);
      throw Error('Unknown source action');
    },
  );
  add('sources.list', {}, [], () => sources.list(user, scope),
    'List the registered sources with their fields and status (ready, stale or unavailable), and the last error of one that is failing.');
  add('sources.snapshot', { sourceId: str }, ['sourceId'], ({ sourceId }) => {
    const listed = sources.list(user, scope);
    const source = listed.find((item) => item.id === sourceId);
    if (!source) throw Error('Unknown source ' + sourceId + '. Registered sources: ' + (listed.map((item) => item.id).join(', ') || 'none'));
    let snapshot;
    sources.subscribe(
      user,
      {
        selector: { scope, sourceIds: [sourceId] },
        projectionSourceIds: [sourceId],
        start: { mode: 'snapshot' },
      },
      (frame) => {
        if (frame.projections)
          snapshot = {
            entries: frame.projections[sourceId],
            cursor: frame.cursor,
            status: sources.status(sourceId),
            ...(source.error ? { error: source.error } : {}),
          };
      },
    )();
    return snapshot;
  }, 'Read a registered source now: its entries, its status, and the error when it is stale or unavailable.');
  add('changes.search', { text: str, limit: int }, [], (args) =>
    sources.recent(user, { selector: { scope }, ...args }),
  );
  add('content.read', { ref: obj }, ['ref'], async ({ ref }) => {
    if (ref.kind === 'worker.result') return agents.get(ref.id)?.output;
    // A page or a block of the document can be read by reference too.
    if (ref.kind === 'page') return call('page.read', ref.pageId ? { pageId: ref.pageId } : ref.number ? { number: ref.number } : {});
    if (['block', 'panel'].includes(ref.kind)) return readBookItem(canvas, ref);
    // Anything else is a reference carried by a source entry. Nothing found is an error with
    // the kinds that can be read, not an empty answer.
    let found;
    let reason = 'nothing is stored under it';
    try { found = bookSources.content(ref) ?? await adapters.resolveContent(user, ref); } catch (error) { reason = error.message; }
    if (found === undefined || found === null)
      throw Error('content.read: cannot read a reference of kind ' + JSON.stringify(ref.kind ?? null) + ' (' + reason + '). Kinds: page { pageId or number }, block { id }, worker.result { id }, and the references a source entry carries (git.diff, mail.body).');
    return found;
  }, 'Read content by reference: a page ({ kind: "page", pageId or number }), a block ({ kind: "block", id }), a worker result, or a reference carried by a source entry such as a diff or a mail body.');
}

module.exports = { readBookItem, registerSourceQueries };
