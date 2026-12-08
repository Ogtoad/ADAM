const { randomUUID } = require('node:crypto');

function validatePanel(panel, pages, catalog) {
  const { kind, config, placement } = panel;
  if (!config || !placement || !['page', 'workspace'].includes(placement.kind))
    throw Error('Invalid panel placement');
  if (placement.kind === 'page' && !pages.has(placement.pageId))
    throw Error('Panel page unavailable');
  for (const key of ['column', 'columnStart', 'columnSpan']) {
    if (
      placement[key] !== undefined &&
      (!Number.isInteger(placement[key]) || placement[key] < 1 || placement[key] > 8)
    )
      throw Error('Invalid column selection');
  }
  if (placement.top !== undefined && !(typeof placement.top === 'number' && placement.top >= 0 && placement.top <= 1))
    throw Error('Invalid panel offset');
  require('./panel-layout.cjs').validateSize(placement);
  if (kind === 'voice') return;
  if (kind === 'widget') {
    if (typeof config.title !== 'string' || config.title.length > 200) throw Error('Invalid widget title');
    require('./widgets.cjs').validateWidget(config.spec);
    return;
  }
  if (kind === 'terminal' && typeof config.sessionId === 'string') return;
  if (kind === 'shell') {
    if (typeof config.processId !== 'string' || typeof config.command !== 'string' || config.command.length > 4000)
      throw Error('Invalid shell panel');
    return;
  }
  if (kind === 'browser') {
    if (!['http:', 'https:'].includes(URL.parse(String(config.url))?.protocol))
      throw Error('A browser panel needs a full http or https address, not ' + JSON.stringify(config.url));
    return;
  }
  if (kind !== 'source') throw Error('Unregistered panel kind');
  const source = catalog.find((s) => s.id === config.sourceId);
  if (!source) return; // Stored panels for temporarily disconnected accounts remain addressable.
  const fields = new Set(['id', 'kind']);
  for (const [kind, schema] of Object.entries(source.fields)) {
    if (!config.entryKinds || config.entryKinds.includes(kind)) {
      for (const f of [...schema.required, ...schema.optional]) fields.add(f);
    }
  }
  if (config.entryKinds?.some((k) => !Object.hasOwn(source.fields, k)))
    throw Error('Unknown entry kind');
  const references = [
    ...(config.fields || []),
    ...(config.where || []).map((x) => x.field),
    ...(config.order || []).map((x) => x.field),
    ...Object.values(config.onClick?.argsFromFields || {}),
  ];
  const unknown = references.filter((f) => !fields.has(f));
  if (unknown.length) throw Error('Unknown source field ' + unknown.join(', ') + ' for ' + config.sourceId + '. Its fields: ' + [...fields].join(', '));
  if (
    config.onClick &&
    !['openRun', 'openDiff', 'openContent', 'content.read', 'agent.status'].includes(
      config.onClick.operationId,
    )
  )
    throw Error('Unknown panel action');
}

function registerLayoutCommands({ add, canvas, save, processEntries }) {
  const str = { type: 'string' },
    obj = { type: 'object' },
    int = { type: 'integer' };
  function change(revision, edit) {
    const doc = canvas.read();
    if (doc.revision !== revision) throw Error('Revision conflict. Read the current canvas.');
    edit(doc);
    return save({ baseRevision: revision, canvas: doc });
  }
  add(
    'canvas.edit',
    { baseRevision: int, pageId: str, block: obj },
    ['baseRevision', 'pageId', 'block'],
    (a) =>
      change(a.baseRevision, (doc) => {
        const page = doc.pages.find((p) => p.id === a.pageId);
        // A block may give its text as inline Markdown instead of runs (the spelling canvas.write takes).
        const { markdown, ...rest } = a.block;
        const block = typeof markdown === 'string' ? { ...rest, runs: require('./canvas-write.cjs').inlineRuns(markdown) } : a.block;
        const existing = block.id && doc.pages.some(p => p.blocks.some(b => b.id === block.id || b.logicalId === block.id));
        if (existing) {
          const [id] = require('./logical-edit.cjs').gatherBlocks(doc.pages, [block.id]);
          const home = doc.pages.find(p => p.blocks.some(b => b.id === id));
          home.blocks[home.blocks.findIndex(b => b.id === id)] = { ...block, id };
        }
        else {
          if (!page) throw Error('Unknown page');
          page.blocks.push({ ...block, id: block.id || randomUUID() });
        }
      }),
    'Replace (by id) or append one block on a page, at baseRevision. block: { id, kind, align, runs } with runs [{ text, marks (bold, italic, underline, code, math), link, color }], or with markdown (inline Markdown as canvas.write takes it, coloured text as [text]{color=name}) in place of runs. color is a palette name: ' + require('./text-colours.cjs').names().join(', ') + '; an unknown one is an error listing them.',
  );
  add('canvas.placePanel', { baseRevision: int, panel: obj }, ['baseRevision', 'panel'], (a) =>
    change(a.baseRevision, (doc) => {
      const id = a.panel.id || randomUUID();
      const existing = doc.panels.findIndex((p) => p.id === id);
      const panel = { ...a.panel, id };
      if (existing < 0) doc.panels.push(panel);
      else doc.panels[existing] = panel;
    }),
  );
  add('canvas.pin', { baseRevision: int, panelId: str }, ['baseRevision', 'panelId'], (a) =>
    change(a.baseRevision, (doc) => {
      const panel = doc.panels.find((p) => p.id === a.panelId);
      if (!panel) throw Error('Unknown panel');
      panel.placement = { ...panel.placement, kind: 'workspace' };
    }),
  );
  add('canvas.turnPage', { baseRevision: int }, ['baseRevision'], (a) =>
    change(a.baseRevision, (doc) => {
      const next = randomUUID(),
        running = new Set(
          processEntries()
            .filter((e) => ['running', 'queued'].includes(e.runState))
            .map((e) => e.id),
        );
      for (const panel of doc.panels)
        if (
          panel.placement.kind === 'page' &&
          panel.placement.pageId === doc.pageId &&
          !panel.leaveBehind &&
          running.has(panel.config.runId)
        )
          panel.placement.pageId = next;
      doc.pageId = next;
      doc.pages.push({
        id: next,
        blocks: [{ id: randomUUID(), kind: 'paragraph', align: 'left', runs: [] }],
      });
    }),
  );
}
module.exports = { validatePanel, registerLayoutCommands };
