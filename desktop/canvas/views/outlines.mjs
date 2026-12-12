// Two keys show the page's layout, each for its own gesture.
//
// The layout key (Ctrl; Cmd on a Mac), held, outlines what can be moved and resized: the page and
// every block on it, as the box it is. A block is dragged by pressing anywhere on it (drag.mjs,
// moves.mjs), and made wider or narrower by its sides (edges.mjs); page numbers and chapters show
// they can be grabbed too. The wheel over a block scales what it holds (the paragraph, table or
// formula under the pointer, a widget's content), over a picture makes it wider or narrower, and
// with Shift turns the block about its middle.
//
// The size key (Alt; Option on a Mac), held, marks the room at a widget's inner edge, and the
// wheel there changes its padding. Letting go of the key hides the marks and scrolling is normal
// again.
//
// Ctrl with the wheel never zooms the page.
import { ADJUSTERS, adjust } from '../layout/layout.mjs';
import { isLayoutKey, isSizeKey, layoutHeld, sizeHeld } from '../../ui/keys.mjs';

const SHOW_AFTER = 150;   // ms a key is held alone before what it shows shows, so Ctrl+C does not flash it
const SAVE_AFTER = 450;   // ms after the last notch before an adjustment is saved

// panelOf(id), previewPanel(id, node, key, value), savePanel(id, key, value): a panel's placement.
// blockValue(id, key), previewBlock(id, node, key, value), saveBlock(id, key, value): a block's
// own scale. turn: { step, of(nodeId), preview(nodeId, turn), save(nodeId, degrees) }.
// widen: { of(nodeId) → its width, preview(nodeId, width), save(nodeId, width) }: a picture.
export function installOutlines({ canvas, panelOf, previewPanel, savePanel, blockValue, previewBlock, saveBlock, widen = null, turn = null }) {
  let shown = false;
  let timer = null;
  let target = null;           // { kind, node, panelId? }
  let pendingPanel = null;     // { panelId, key, value }
  let pendingBlock = null;     // { blockId, key, value }
  let wheelNode = null;        // the node the layout key's wheel is changing
  let pendingTurn = null;      // { id, turn, flip }: a node as the wheel turns it
  let pendingWidth = null;     // { id, width }: a picture's width, while the wheel turns
  let saveTimer = null;
  let rest = 0;                // part of a notch carried over from a fine-grained trackpad
  // The room at a widget's edge is a band that may be narrow or nothing at all (no padding yet):
  // it is found, and shown, at least this wide on the screen.
  const BAND = 10;
  let last = null;             // where the pointer last was
  const region = document.createElement('div');
  region.className = 'layout-region';
  region.dataset.overlay = 'true';
  const readout = document.createElement('div');
  readout.className = 'layout-readout';
  readout.hidden = true;
  document.body.append(readout);

  const flush = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (pendingBlock) { const change = pendingBlock; pendingBlock = null; saveBlock(change.blockId, change.key, change.value); }
    if (pendingPanel) { const change = pendingPanel; pendingPanel = null; savePanel(change.panelId, change.key, change.value); }
    if (pendingTurn) { const change = pendingTurn; pendingTurn = null; turn.save(change.id, change.turn); }
    if (pendingWidth) { const change = pendingWidth; pendingWidth = null; widen.save(change.id, change.width); }
  };
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, SAVE_AFTER); };

  // mode: 'move' (the layout key: what can be moved and resized is outlined) or 'size' (the
  // size key: the region the wheel would change is marked).
  let mode = null;
  const show = (next = 'move') => {
    clearTimeout(timer);
    timer = null;
    if (shown && mode === next) return;
    if (shown) hide();
    shown = true;
    mode = next;
    document.body.classList.add(next === 'size' ? 'layout-sizing' : 'layout-outlines');
    // The pointer selects by resting on something: what it is over is marked as soon as the
    // marks show, before it moves.
    if (next === 'size' && last && !document.body.classList.contains('dragging')) {
      const found = regionAt(document.elementFromPoint(last.x, last.y), last.x, last.y);
      mark(found);
      describe(found, last.x, last.y);
    }
  };
  const hide = () => {
    clearTimeout(timer);
    timer = null;
    rest = 0;
    flush();
    if (!shown) return;
    shown = false;
    mode = null;
    document.body.classList.remove('layout-outlines', 'layout-sizing');
    mark(null);
    readout.hidden = true;
  };
  const held = event => (mode === 'size' ? sizeHeld(event) : layoutHeld(event));

  // What the size key's wheel changes under a point: a widget's padding, at its inner edge.
  // band: the rectangle of the room it is (the screen's pixels), with the widths of its sides.
  const regionAt = (element, x, y) => {
    if (!element?.closest || !canvas.contains(element)) return null;
    const panel = element.closest('.panel:not(.voice)');
    if (!panel || !panelOf(panel.dataset.panelId)) return null;
    // Its padding is the room inside its edge: at the sides and the foot (the head is at the top).
    const r = panel.getBoundingClientRect();
    const wide = Math.max(BAND, Number(panelOf(panel.dataset.panelId)?.placement?.padding) || 0);
    const edge = x - r.left < wide || r.right - x < wide || r.bottom - y < wide;
    return edge ? { kind: 'panel', part: 'padding', node: panel, panelId: panel.dataset.panelId, band: { rect: r, left: wide, right: wide, bottom: wide, top: 0 } } : null;
  };
  // What the layout key's wheel changes under a point: the content of the block under it (a
  // paragraph, a table, a formula: its scale) or of a widget, in a node of the page.
  const nodeAt = element => {
    if (!element?.closest || !canvas.contains(element)) return null;
    const node = element.closest('#canvas .node');
    const nodeId = node?.dataset.nodeId ?? null;
    const panel = element.closest('#canvas .panel:not(.voice)');
    if (panel) return panelOf(panel.dataset.panelId) ? { kind: 'node', part: 'panel', node: panel, panelId: panel.dataset.panelId, nodeId, frame: node } : null;
    const block = element.closest('#canvas .block') ?? (node?.dataset.type !== 'text' ? node?.querySelector('.block') : null);
    return block?.dataset.blockId ? { kind: 'node', part: 'block', node: block, blockId: block.dataset.blockId, nodeId, frame: node } : null;
  };
  const adjusterFor = found => ADJUSTERS[found.kind][found.part];
  const currentValue = (found, adjuster) => {
    if (adjuster.store === 'block') return pendingBlock?.blockId === found.blockId && pendingBlock.key === adjuster.key ? pendingBlock.value : blockValue(found.blockId, adjuster.key) ?? 1;
    if (pendingPanel?.panelId === found.panelId && pendingPanel.key === adjuster.key) return pendingPanel.value;
    const stored = panelOf(found.panelId)?.placement?.[adjuster.key];
    if (Number.isFinite(stored)) return stored;
    // (A scale not set is as it is: 1. A padding not set is none.)
    return adjuster.key === 'scale' ? 1 : 0;
  };
  // The region the wheel would change is marked: a band drawn over the room at a widget's edge
  // (in pixels of the page, inside the canvas).
  const mark = found => {
    target = found;
    const band = found?.band;
    if (!band) { region.remove(); return; }
    const origin = canvas.getBoundingClientRect();
    const style = region.style;
    style.left = (band.rect.left - origin.left) + 'px';
    style.top = (band.rect.top - origin.top) + 'px';
    style.width = (band.rect.right - band.rect.left) + 'px';
    style.height = (band.rect.bottom - band.rect.top) + 'px';
    style.borderWidth = [band.top, band.right, band.bottom, band.left].map(side => (side ?? 0) + 'px').join(' ');
    region.dataset.part = found.part;
    if (!region.isConnected) canvas.append(region);
  };
  const say = (text, x, y) => {
    readout.textContent = text;
    readout.hidden = false;
    readout.style.left = Math.round(x + 14) + 'px';
    readout.style.top = Math.round(y + 16) + 'px';
  };
  const describe = (found, x, y) => {
    if (!found) { readout.hidden = true; return; }
    const adjuster = adjusterFor(found);
    say(adjuster.label + '  ' + adjuster.show(currentValue(found, adjuster)), x, y);
  };

  window.addEventListener('keydown', event => {
    const next = isLayoutKey(event) ? 'move' : isSizeKey(event) ? 'size' : null;
    if (next) {
      if (event.repeat || (shown && mode === next)) return;
      // Alt with the layout key held is not the size key; and nothing changes while something is
      // dragged or resized.
      if (next === 'size' && layoutHeld(event)) return;
      if (document.body.classList.contains('dragging') || document.body.classList.contains('resizing')) return;
      clearTimeout(timer);
      timer = setTimeout(() => show(next), SHOW_AFTER);
      return;
    }
    // The key is part of a shortcut (Ctrl+C, Alt+F, …): nothing shows for it.
    if (timer || shown) hide();
  }, true);
  window.addEventListener('keyup', event => { if (isLayoutKey(event) || isSizeKey(event) || (shown && !held(event))) hide(); }, true);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  // A keyup that went elsewhere (a dialog, another window) is caught by the next pointer event.
  document.addEventListener('pointermove', event => {
    last = { x: event.clientX, y: event.clientY };
    if (shown && !held(event)) { hide(); return; }
    if (!shown && timer && !layoutHeld(event) && !sizeHeld(event)) { hide(); return; }
    if (mode !== 'size') return;
    // While something is dragged (drag.mjs) only its drop is shown.
    if (document.body.classList.contains('dragging')) { mark(null); readout.hidden = true; return; }
    const found = regionAt(event.target, event.clientX, event.clientY);
    mark(found);
    describe(found, event.clientX, event.clientY);
  }, true);
  document.addEventListener('pointerdown', event => { if ((shown || timer) && !layoutHeld(event) && !sizeHeld(event)) hide(); }, true);

  window.addEventListener('wheel', event => {
    // The size key: a widget's padding. The layout key: the content of the node under the
    // pointer. Ctrl with the wheel never zooms the page.
    const sizing = sizeHeld(event);
    const scaling = !sizing && layoutHeld(event);
    if (event.ctrlKey && !sizing && !scaling) { event.preventDefault(); return; }
    if (!sizing && !scaling) return;
    event.preventDefault();      // no page zoom, and no scrolling while adjusting
    show(sizing ? 'size' : 'move');
    // (A grip drawn over the page is not what is scaled: what is under it is.)
    const under = event.target?.dataset?.overlay === 'true'
      ? document.elementsFromPoint(event.clientX, event.clientY).find(node => node.dataset?.overlay !== 'true') ?? event.target : event.target;
    // The node the wheel began on keeps it until its change is saved: made larger it may move
    // out from under the pointer.
    const kept = scaling && (pendingBlock || pendingWidth || pendingPanel || pendingTurn) && wheelNode?.node.isConnected ? wheelNode : null;
    const found = sizing ? regionAt(under, event.clientX, event.clientY) : kept ?? nodeAt(under);
    if (scaling) wheelNode = found;
    // Another region than the last notch was for: what was carried over is not this one's.
    if (found?.node !== target?.node || found?.part !== target?.part) rest = 0;
    mark(found);
    if (!found) { readout.hidden = true; return; }
    // A mouse notch is about 100 pixels; trackpads send many small deltas, carried over.
    // (With Shift held some systems send the wheel as a sideways one.)
    const delta = event.deltaY || event.deltaX;
    const pixels = event.deltaMode === 1 ? delta * 33 : event.deltaMode === 2 ? delta * 400 : delta;
    rest += -pixels / 100;
    const steps = Math.trunc(rest);
    if (!steps) return;
    rest -= steps;
    // With Shift too, over a block of the page: it is turned about its middle, a step a notch
    // (up: clockwise), and what is selected with it.
    if (scaling && event.shiftKey && turn && found.nodeId) {
      const id = found.nodeId;
      const now = pendingTurn?.id === id ? pendingTurn : turn.of(id);
      if (!now) return;
      if (pendingTurn && pendingTurn.id !== id) flush();
      const degrees = (((Math.round(now.turn / turn.step) + steps) * turn.step % 360) + 540) % 360 - 180;
      pendingTurn = { id, turn: degrees === -180 ? 180 : degrees, flip: now.flip };
      turn.preview(id, pendingTurn);
      say('Turned  ' + pendingTurn.turn + '°', event.clientX, event.clientY);
      saveSoon();
      return;
    }
    // A picture is as wide as its block: the wheel makes the block wider or narrower, by a
    // twentieth of the page a notch.
    if (scaling && widen && found.part === 'block' && found.frame?.dataset.type === 'image') {
      const id = found.nodeId;
      if (pendingWidth && pendingWidth.id !== id) flush();
      const now = pendingWidth?.width ?? widen.of(id);
      if (!Number.isFinite(now)) return;
      const width = Math.max(0.05, Math.min(1, Math.round((now + steps * 0.05) * 100) / 100));
      pendingWidth = { id, width };
      widen.preview(id, width);
      say('Width  ' + Math.round(width * 100) + '% of the page', event.clientX, event.clientY);
      saveSoon();
      return;
    }
    const adjuster = adjusterFor(found);
    const value = adjust(adjuster, currentValue(found, adjuster), steps);
    if (adjuster.store === 'block') {
      if (pendingBlock && pendingBlock.blockId !== found.blockId) flush();
      pendingBlock = { blockId: found.blockId, key: adjuster.key, value };
      previewBlock(found.blockId, found.node, adjuster.key, value);
    } else {
      if (pendingPanel && (pendingPanel.panelId !== found.panelId || pendingPanel.key !== adjuster.key)) flush();
      pendingPanel = { panelId: found.panelId, key: adjuster.key, value };
      previewPanel(found.panelId, found.node, adjuster.key, value);
    }
    describe(found, event.clientX, event.clientY);
    saveSoon();
  }, { passive: false, capture: true });

  return { hide, get shown() { return shown; }, get mode() { return mode; } };
}
