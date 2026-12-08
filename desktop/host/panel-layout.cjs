// Where a panel sits and how big it is, kept in its placement: the column it starts in, how many
// columns it spans (1 or 2, snapped by the user's resize handle), its vertical offset, and the
// height and inner padding the user set with Ctrl+scroll. The renderer reads the same fields.
const LIMITS = Object.freeze({ span: 8, height: [60, 1600], padding: [0, 120] });

const inRange = (value, [min, max]) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

// Throws a named error for a placement size field that is out of range; absent fields are fine.
function validateSize(placement) {
  if (placement.columnSpan !== undefined &&
    (!Number.isInteger(placement.columnSpan) || placement.columnSpan < 1 || placement.columnSpan > LIMITS.span))
    throw Error('columnSpan must be a whole number from 1 to ' + LIMITS.span);
  if (placement.height !== undefined && !inRange(placement.height, LIMITS.height))
    throw Error('height must be a number of pixels from ' + LIMITS.height.join(' to '));
  if (placement.padding !== undefined && !inRange(placement.padding, LIMITS.padding))
    throw Error('padding must be a number of pixels from ' + LIMITS.padding.join(' to '));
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
  for (const key of ['column', 'top', 'columnSpan', 'height', 'padding']) {
    if (patch[key] === undefined) continue;
    if (patch[key] === null && key !== 'column') delete next[key];
    else next[key] = patch[key];
  }
  // A place asked for by column and height is that place: the panel is no longer a box in the
  // text after a paragraph (renderer/anchors.mjs).
  if (patch.column != null || patch.top != null) { delete next.flow; delete next.rank; delete next.starts; }
  if (next.column !== undefined && (!Number.isInteger(next.column) || next.column < 1 || next.column > 8))
    throw Error('column must be a whole number from 1 to 8');
  if (next.top !== undefined && !inRange(next.top, [0, 1])) throw Error('top must be a number from 0 to 1');
  validateSize(next);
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

module.exports = { suggestedPlacement, LIMITS, validateSize, sizeSummary, arrangePlacement, registerPanelLayout };
