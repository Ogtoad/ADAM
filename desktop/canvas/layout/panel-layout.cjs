// What a panel keeps of its own besides where it stands: the inner padding (set with the wheel
// and the size key) and the scale of its content (Ctrl and the wheel). Where it stands is its
// node's (a panel on a page is a widget block, canvas-places.cjs) or, pinned over every page, its
// placement's { x, y, width }.
const P = require('./canvas-places.cjs');

const PATCH_FIELDS = ['padding', 'scale'];
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const numericRules = {
  padding: [value => inRange(value, 0, 120), 'padding must be a number of pixels from 0 to 120'],
  scale: [value => inRange(value, 0.5, 3), 'scale must be a number from 0.5 to 3'],
};

// Callers supply their field order and may keep their own error wording.
function validateNumericPlacement(placement, fields = PATCH_FIELDS, errors = {}) {
  for (const key of fields) {
    const [valid, message] = numericRules[key];
    const value = placement[key];
    if (value !== undefined && !valid(value)) throw Error(errors[key] ?? message);
  }
}

// A patch to a placement: null clears a field back to automatic.
function arrangePlacement(placement, patch) {
  const next = { ...placement };
  for (const key of PATCH_FIELDS) {
    if (patch[key] === undefined) continue;
    if (patch[key] === null) delete next[key];
    else next[key] = patch[key];
  }
  validateNumericPlacement(next);
  return next;
}

function registerPanelLayout({ add, canvas, save }) {
  const num = { type: 'number' };
  add('panel.arrange', { panelId: { type: 'string' }, padding: num, scale: num, automatic: { type: 'array' } }, ['panelId'],
    async ({ panelId, automatic = [], ...patch }) => {
      for (const key of automatic) {
        if (!PATCH_FIELDS.includes(key)) throw Error('automatic takes padding or scale, not ' + key);
        patch[key] = null;
      }
      for (let attempt = 0; ; attempt++) {
        const doc = canvas.read();
        const panel = doc.panels.find((item) => item.id === panelId);
        if (!panel) throw Error('Unknown panel ' + panelId);
        if (panel.kind === 'voice') throw Error('The voice card floats over the canvas and has no padding or scale of its own');
        panel.placement = arrangePlacement(panel.placement, patch);
        try {
          const saved = await save({ baseRevision: doc.revision, canvas: doc });
          return { panelId, placement: panel.placement, revision: saved?.revision ?? doc.revision + 1 };
        } catch (error) {
          if (attempt >= 3 || !/conflict|revision/i.test(error.message)) throw error;
        }
      }
    },
    'Set a panel\'s padding (pixels, 0 to 120) or the scale of its content (0.5 to 3; the user does it with Ctrl and the wheel over it). automatic lists fields to clear back to their automatic value. Where a panel stands and how wide it is, is canvas.place\'s. Returns the placement now in effect.');
}

// The raw panel commands of an outside client: a panel put on a page or pinned over every page,
// by revision. panel.placement is { kind: 'page', x?, y?, width?, page?, pageId? } (it is a block
// of that page: placed there, where it must fit, or where there is room) or { kind: 'workspace',
// x?, y?, width? }.
function registerPlacementCommands({ add, change }) {
  const { randomUUID } = require('node:crypto');
  const str = { type: 'string' }, obj = { type: 'object' }, int = { type: 'integer' };
  add('canvas.placePanel', { baseRevision: int, panel: obj }, ['baseRevision', 'panel'], (a) =>
    change(a.baseRevision, (doc) => {
      if (!a.panel || typeof a.panel !== 'object' || typeof a.panel.kind !== 'string') throw Error('canvas.placePanel: panel is { id?, kind, config, placement }');
      const asked = a.panel.placement ?? { kind: 'page' };
      if (!['page', 'workspace'].includes(asked.kind)) throw Error('canvas.placePanel: placement.kind is page (a block of a page) or workspace (pinned over every page)');
      const id = a.panel.id || randomUUID();
      const existing = doc.panels.find((p) => p.id === id);
      const { x, y, width, page, pageId, ...kept } = asked;
      const panel = { ...a.panel, id, placement: { ...validated(kept) } };
      doc.panels = doc.panels.filter((p) => p.id !== id);
      doc.panels.push(panel);
      if (asked.kind === 'workspace') {
        P.removeNode(doc, id);
        panel.placement = P.pinnedPlacement('canvas.placePanel', panel.placement, { x, y, width });
        P.makeWayForPinned(doc);   // (the blocks under it make way on every page)
        return;
      }
      // (A panel already on a page stays where it stands unless a place is given.)
      const standing = existing && doc.nodes.some((node) => node.id === id);
      if (standing && x === undefined && width === undefined && page === undefined && pageId === undefined) { panel.placement = { ...P.stripPlacement(panel.placement), kind: 'page' }; return; }
      P.placeWidget('canvas.placePanel', doc, panel, { x, y, width }, { pageId: P.pageOf('canvas.placePanel', doc, { page, pageId }) });
    }),
  );
  add('canvas.pin', { baseRevision: int, panelId: str }, ['baseRevision', 'panelId'], (a) =>
    change(a.baseRevision, (doc) => {
      const panel = doc.panels.find((p) => p.id === a.panelId);
      if (!panel) throw Error('Unknown panel');
      // (Pinned where it stood on its page, when it stood on one.)
      const node = doc.nodes.find((item) => item.id === panel.id);
      P.removeNode(doc, panel.id);
      panel.placement = P.pinnedPlacement('canvas.pin', panel.placement, node ? { x: node.x, y: node.y, width: node.width, height: node.height } : {});
      P.makeWayForPinned(doc);
    }),
  );
}
const validated = (placement) => { validateNumericPlacement(placement); return P.stripPlacement(placement); };

module.exports = { registerPlacementCommands, validateNumericPlacement, arrangePlacement, registerPanelLayout };
