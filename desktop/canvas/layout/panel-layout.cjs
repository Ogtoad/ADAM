// Where a panel sits and how big it is, kept in its placement: the column it starts in, how many
// columns it spans (1 or 2, snapped by the user's resize handle), its vertical offset, and the
// height and inner padding the user set with Ctrl+scroll. The renderer reads the same fields.
const PATCH_FIELDS = ['column', 'top', 'columnSpan', 'height', 'padding'];
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const isColumn = value => Number.isInteger(value) && inRange(value, 1, 8);
const columnRule = key => [isColumn, key + ' must be a whole number from 1 to 8'];
const numericRules = {
  column: columnRule('column'),
  columnStart: columnRule('columnStart'),
  columnSpan: columnRule('columnSpan'),
  top: [value => inRange(value, 0, 1), 'top must be a number from 0 to 1'],
  height: [value => inRange(value, 60, 1600), 'height must be a number of pixels from 60 to 1600'],
  padding: [value => inRange(value, 0, 120), 'padding must be a number of pixels from 0 to 120'],
};

// Callers supply their field order and may preserve their own public error wording.
function validateNumericPlacement(placement, fields, errors = {}) {
  for (const key of fields) {
    const [valid, message] = numericRules[key];
    const value = placement[key];
    if (value !== undefined && !valid(value)) throw Error(errors[key] ?? message);
  }
}

// The size fields an agent sees for a panel.
function sizeSummary(placement) {
  return {
    columnSpan: placement.columnSpan ?? 1,
    ...(placement.height !== undefined ? { height: placement.height } : {}),
    ...(placement.padding !== undefined ? { padding: placement.padding } : {}),
  };
}

// A patch to a placement: null clears a field back to automatic.
function arrangePlacement(placement, patch) {
  const next = { ...placement };
  for (const key of PATCH_FIELDS) {
    if (patch[key] === undefined) continue;
    if (patch[key] === null && key !== 'column') delete next[key];
    else next[key] = patch[key];
  }
  // A place asked for by column and height is that place: the panel is no longer a box in the
  // text after a paragraph (renderer/anchors.mjs).
  if (patch.column != null || patch.top != null) { delete next.flow; delete next.rank; delete next.starts; }
  validateNumericPlacement(next, PATCH_FIELDS);
  return next;
}

// A panel needs one contiguous gap. Older geometry reports only the space
// beneath the last item, which is still usable as a placement hint.
function suggestedPlacement(geometry) {
  let best;
  for (const column of geometry?.columns ?? []) {
    const gap = column.largestFree ?? { top: column.occupied, height: column.available };
    if (!best || gap.height > best.gap.height) best = { column, gap };
  }
  if (!best) return null;
  const height = Math.max(1, best.column.height || geometry.height || 1);
  return { column: best.column.column, top: Math.min(.95, Math.round(best.gap.top / height * 1000) / 1000) };
}

function registerPanelLayout({ add, canvas, save }) {
  const int = { type: 'integer' };
  const num = { type: 'number' };
  add('panel.arrange', { panelId: { type: 'string' }, column: int, top: num, columnSpan: int, height: num, padding: num, automatic: { type: 'array' } }, ['panelId'],
    async ({ panelId, automatic = [], ...patch }) => {
      for (const key of automatic) {
        if (!['top', 'columnSpan', 'height', 'padding'].includes(key)) throw Error('automatic takes top, columnSpan, height or padding, not ' + key);
        patch[key] = null;
      }
      for (let attempt = 0; ; attempt++) {
        const doc = canvas.read();
        const panel = doc.panels.find((item) => item.id === panelId);
        if (!panel) throw Error('Unknown panel ' + panelId);
        if (panel.kind === 'voice') throw Error('The voice widget floats over the canvas and has no column placement');
        panel.placement = arrangePlacement(panel.placement, patch);
        try {
          const saved = await save({ baseRevision: doc.revision, canvas: doc });
          return { panelId, placement: panel.placement, revision: saved?.revision ?? doc.revision + 1 };
        } catch (error) {
          if (attempt >= 3 || !/conflict|revision/i.test(error.message)) throw error;
        }
      }
    },
    'Move or size a panel on the canvas. column (1 to 8) and top (0 to 1 of the column height) place it; columnSpan makes it that many columns wide, up to the columns the layout has (a wide panel that would run off the right edge starts further left); height and padding are in pixels (height 60 to 1600, padding 0 to 120). automatic lists fields to clear back to their automatic value. Returns the placement now in effect.');
}

function registerPlacementCommands({ add, change, processEntries }) {
  const { randomUUID } = require('node:crypto');
  const str = { type: 'string' }, obj = { type: 'object' }, int = { type: 'integer' };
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

module.exports = { registerPlacementCommands, suggestedPlacement, validateNumericPlacement, sizeSummary, arrangePlacement, registerPanelLayout };
