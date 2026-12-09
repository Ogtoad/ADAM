function registerWindowEffects({ add, sources, user, canvas, scope, viewId }) {
  const str = { type: 'string' }, bool = { type: 'boolean' };
  add('workspace.processes', {}, [], async () => ({
    panelId: 'panel.processes',
    ...await sources.effect(user, { scope, target: { canvasId: 'workspace', viewId, surface: 'activity' },
      action: 'show', ack: true }),
  }));
  add(
    'ui.effect',
    {
      target: {
        type: 'object',
        properties: {
          canvasId: str,
          viewId: str,
          element: {
            type: 'object',
            properties: { kind: { type: 'string', enum: ['block', 'panel'] }, id: str },
            required: ['kind', 'id'],
          },
        },
        required: ['canvasId'],
      },
      action: { type: 'string', enum: ['show', 'select', 'highlight', 'focus', 'point'] },
      ack: bool,
      stay: bool,
    },
    ['target', 'action'],
    (args) => {
      // What is wrong with the target is said here, with where the right id is found; the
      // sources' own check only answers that it is invalid.
      const where = 'canvas.overview (workspace_layout for the voice)';
      let doc = null;
      try { doc = canvas.read(); } catch { /* a locked book has no document to check against */ }
      const { canvasId, element } = args.target;
      if (doc && canvasId !== doc.id) {
        throw Error(doc.pages.some((page) => page.id === canvasId)
          ? 'target.canvasId was given a page id. It takes the canvasId that ' + where + ' returns ("' + doc.id + '"); the page is found from target.element.id, so no page id is needed.'
          : 'Unknown target.canvasId. It takes the canvasId that ' + where + ' returns ("' + doc.id + '").');
      }
      if (doc && element?.kind === 'block' && !doc.pages.some((page) => page.blocks.some((block) => block.id === element.id))) {
        throw Error(doc.pages.some((page) => page.id === element.id)
          ? 'target.element.id was given a page id. It takes a block id: canvas.write (write_canvas) returns the ids of the blocks it wrote as blockIds, and ' + where + ' lists every block with its id.'
          : 'No block has the id given as target.element.id. canvas.write (write_canvas) returns the ids of the blocks it wrote as blockIds, and ' + where + ' lists every block with its id.');
      }
      if (doc && element?.kind === 'panel' && element.id !== 'panel.voice' && !doc.panels.some((panel) => panel.id === element.id))
        throw Error('No panel has the id given as target.element.id. ' + where + ' lists the panels with their ids.');
      return sources.effect(user, {
        ...args,
        scope,
        target: { ...args.target, viewId: args.target.viewId || viewId },
        // The page that is current and the document's revision as the effect is asked for (a
        // locked book has neither to read).
        ...(() => { try { const now = canvas.read(); return { page: now.pageId, revision: now.revision }; } catch { return {}; } })(),
      });
    },
    'Mark something on the page so the user sees which thing is meant. action: point keeps it marked while it is talked about, highlight flashes it once, select selects a block\'s text, show only scrolls to it, focus puts the cursor there. Two ids are enough. target.canvasId is the canvasId that canvas.overview (workspace_layout for the voice) returns; it is not a page id. target.element is { kind: "block" or "panel", id }: for a heading or paragraph just written, id is its block id, which canvas.write (write_canvas) returns in blockIds; canvas.overview lists every block and panel with its id. The page is found from the block, so no page id is given, and viewId can be left out. Without target.element the canvas itself is the target.',
  );
  add('ui.ack', { effectId: str }, ['effectId'], ({ effectId }) =>
    sources.acknowledge(user, viewId, effectId),
  );
}

module.exports = { registerWindowEffects };
