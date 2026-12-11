const { validatePanel } = require('../layout/layout.cjs');
const { canvasDiff, authorOf } = require('./canvas-diff.cjs');
const { originator } = require('../../access/commands.cjs');

function registerCanvasSave({ add, canvas, sources, user, scope, host, geometry, pageHistory, afterSave }) {
  const obj = { type: 'object' }, int = { type: 'integer' };
  add('canvas.read', {}, [], () => canvas.read());
  add('canvas.save', { canvas: obj, baseRevision: int }, ['canvas', 'baseRevision'], (args, caller) =>
    sources.transaction(() => {
      const blocks = new Set((args.canvas.blocks ?? []).map((block) => block.id)),
        catalog = sources.list(user, scope);
      const before = canvas.read();
      const existing = new Map(before.panels.map((panel) => [panel.id, panel]));
      for (const panel of args.canvas.panels) {
        const previous = existing.get(panel.id);
        if (
          panel.kind === 'source' &&
          !catalog.some((source) => source.id === panel.config?.sourceId) &&
          !(previous?.kind === 'source' && previous.config.sourceId === panel.config?.sourceId)
        )
          throw Error('Unknown source registration');
        validatePanel(panel, blocks, catalog);
      }
      const result = canvas.save(args);
      const by = authorOf(caller?.window ? caller : originator());
      try { pageHistory.record({ before, after: args.canvas, by, revision: result.revision }); } catch {}
      sources.append(
        {
          type: 'canvas.updated',
          subject: { kind: 'canvas', id: 'workspace' },
          scope,
          payload: { revision: result.revision, by, ...canvasDiff(before, args.canvas) },
        },
        host,
      );
      for (const hook of afterSave) hook();
      return result;
    }),
  );
}

module.exports = { registerCanvasSave };
