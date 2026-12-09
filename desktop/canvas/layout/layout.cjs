const { validateNumericPlacement } = require('./panel-layout.cjs');

const SAVED_FIELDS = ['column', 'columnStart', 'columnSpan', 'top', 'height', 'padding'];
const SAVED_ERRORS = {
  column: 'Invalid column selection',
  columnStart: 'Invalid column selection',
  columnSpan: 'Invalid column selection',
  top: 'Invalid panel offset',
};

function validatePanel(panel, pages, catalog) {
  const { kind, config, placement } = panel;
  if (!config || !placement || !['page', 'workspace'].includes(placement.kind))
    throw Error('Invalid panel placement');
  if (placement.kind === 'page' && !pages.has(placement.pageId))
    throw Error('Panel page unavailable');
  validateNumericPlacement(placement, SAVED_FIELDS, SAVED_ERRORS);
  if (kind === 'voice') return;
  if (kind === 'widget') {
    if (typeof config.title !== 'string' || config.title.length > 200) throw Error('Invalid widget title');
    require('../../widgets/widgets.cjs').validateWidget(config.spec);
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

module.exports = { validatePanel };
