// Two keys show the page's layout, each for its own gesture.
//
// The layout key (Ctrl; Cmd on a Mac), held, outlines what can be moved and resized: the page,
// its columns with the gaps between them, the blocks and the panels. A block or panel is dragged
// by pressing anywhere on it (drag.mjs, moves.mjs), and made wider or narrower by its sides
// (edges.mjs); page numbers and chapters show they can be grabbed too.
//
// The size key (Alt; Option on a Mac), held, marks the region under the pointer, and the wheel
// changes it: over content it scales it (the page as drawn, from the room beside it; the
// document's text, over a column), and over the room around content it changes that room (the
// page's margin, a column's padding, the gap between two columns, a panel's padding). See
// ADJUSTERS. Letting go of the key hides the marks and scrolling is normal again.
//
// Ctrl with the wheel never zooms the page.
import { ADJUSTERS, adjust } from '../layout/layout.mjs';
import { pageRect, scale } from '../layout/scale.mjs';
import { isLayoutKey, isSizeKey, layoutHeld, sizeHeld } from '../../ui/keys.mjs';

const SHOW_AFTER = 150;   // ms a key is held alone before what it shows shows, so Ctrl+C does not flash it
const SAVE_AFTER = 450;   // ms after the last notch before an adjustment is saved

// canvasValue(key): the canvas in view's own value, or the book's; previewCanvas(patch) and
// saveCanvas(patch): its layout (canvases.mjs).
// blockValue(id, key), previewBlock(id, node, key, value), saveBlock(id, key, value): a block's
// own size (a picture's).
export function installOutlines({ canvas, config, previewConfig, saveConfig, panelOf, previewPanel, savePanel, canvasValue, previewCanvas, saveCanvas, blockValue, previewBlock, saveBlock, widenCell = null, turn = null }) {
  let shown = false;
  let timer = null;
  let target = null;           // { kind, node, panelId? }
  let pendingConfig = null;
  let pendingPanel = null;     // { panelId, key, value }
  let pendingCanvas = null;    // the canvas's layout as the wheel has it, not saved yet
  let pendingBlock = null;     // { blockId, key, value }
  let wheelNode = null;        // the node the layout key's wheel is changing
  let pendingTurn = null;      // { id, turn, flip }: a free node as the wheel turns it
  let pendingSpan = null;      // { blockId, col, span }: a free picture's width, while the wheel turns
  let saveTimer = null;
  let rest = 0;                // part of a notch carried over from a fine-grained trackpad
  // The room around content is a band that may be narrow or nothing at all (no padding yet):
  // it is found, and shown, at least this wide on the screen.
  const BAND = 10;
  let last = null;             // where the pointer last was
  const region = document.createElement('div');
  region.className = 'layout-region';
  region.dataset.overlay = 'true';
  const readout = document.createElement('div');
  readout.className = 'layout-readout';
  readout.hidden = true;
  const guides = document.createElement('div');
  guides.className = 'layout-guides';
  guides.dataset.overlay = 'true';
  document.body.append(readout);

  const flush = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (pendingConfig) { const patch = pendingConfig; pendingConfig = null; saveConfig(patch); }
    if (pendingCanvas) { const patch = pendingCanvas; pendingCanvas = null; saveCanvas(patch); }
    if (pendingBlock) { const change = pendingBlock; pendingBlock = null; saveBlock(change.blockId, change.key, change.value); }
    if (pendingPanel) { const change = pendingPanel; pendingPanel = null; savePanel(change.panelId, change.key, change.value); }
    if (pendingTurn) { const change = pendingTurn; pendingTurn = null; turn.save(change.id, change.turn); }
    if (pendingSpan) { const change = pendingSpan; pendingSpan = null; widenCell.save(change.group, change.blockId, change.col, change.span, change.was); }
  };
  const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(flush, SAVE_AFTER); };

  // The gaps between columns, drawn as hairlines down their middle.
  const drawGuides = () => {
    const columns = [...canvas.querySelectorAll(':scope > .column')];
    const box = pageRect(canvas);
    guides.replaceChildren(...columns.slice(1).map((column, index) => {
      const left = pageRect(columns[index]).right;
      const right = pageRect(column).left;
      const line = document.createElement('i');
      line.style.left = Math.round((left + right) / 2 - box.left) + 'px';
      return line;
    }));
    if (!guides.isConnected) canvas.append(guides);
  };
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
    drawGuides();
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
    guides.remove();
    readout.hidden = true;
  };
  const held = event => (mode === 'size' ? sizeHeld(event) : layoutHeld(event));

  // What is under a point: { kind: page | column | panel, part: size | padding | gap, node,
  // panelId?, band? }. band: the rectangle of the room it is (the screen's pixels), with the
  // widths of its sides, for the mark.
  const within = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  const regionAt = (element, x, y) => {
    // The page is drawn at a scale and does not fill the window: from the room beside it, the
    // page as a whole is scaled.
    if (element === document.body || element === document.documentElement) return { kind: 'page', part: 'size', node: canvas };
    if (!element?.closest || !canvas.contains(element)) return null;
    if (element.closest('.panel.voice')) return null;
    let panel = element.closest('.panel:not(.voice)');
    const space = !panel && element.closest('.panel-space');
    if (space) panel = canvas.querySelector(':scope > .panel[data-panel-id="' + CSS.escape(space.dataset.spaceFor) + '"]');
    if (panel) {
      if (!panelOf(panel.dataset.panelId)) return null;
      const found = { kind: 'panel', node: panel, panelId: panel.dataset.panelId };
      // Its padding is the room inside its edge: at the sides and the foot (the head is at the top).
      const r = panel.getBoundingClientRect();
      const wide = Math.max(BAND, (Number(panelOf(found.panelId)?.placement?.padding) || 0) * scale());
      const edge = x - r.left < wide || r.right - x < wide || r.bottom - y < wide;
      // (Inside it, nothing: a panel is as tall as its content.)
      return edge ? { ...found, part: 'padding', band: { rect: r, left: wide, right: wide, bottom: wide, top: 0 } } : null;
    }
    const columns = [...canvas.querySelectorAll(':scope > .column')];
    const column = element.closest('.column') ?? columns.find(node => within(node.getBoundingClientRect(), x, y));
    if (column) {
      const r = column.getBoundingClientRect();
      const wide = Math.max(BAND, (Number(config().columnPadding) || 0) * scale());
      const edge = x - r.left < wide || r.right - x < wide;
      if (edge) return { kind: 'column', part: 'padding', node: column, band: { rect: r, left: wide, right: wide, top: 0, bottom: 0 } };
      // Anywhere over a column: how many columns the canvas has (what is in it is scaled with the
      // layout key, nodeAt).
      return { kind: 'column', part: 'count', node: column };
    }
    // Between two columns: the gap. Anywhere else on the page: its margin.
    const rects = columns.map(node => node.getBoundingClientRect());
    const after = rects.findIndex((r, index) => index > 0 && x > rects[index - 1].right && x < r.left && y >= r.top && y <= r.bottom);
    if (after > 0) {
      const gap = { left: rects[after - 1].right, right: rects[after].left, top: rects[after].top, bottom: rects[after].bottom };
      return { kind: 'column', part: 'gap', node: columns[after], band: { rect: gap, fill: true } };
    }
    const r = canvas.getBoundingClientRect();
    const margin = Math.max(BAND, (Number.parseFloat(getComputedStyle(canvas).paddingLeft) || 0) * scale());
    return { kind: 'page', part: 'padding', node: canvas, band: { rect: r, left: margin, right: margin, top: 0, bottom: 0 } };
  };
  // The node under a point, for the layout key with the wheel: a block (a paragraph, a picture, a
  // table, …) or a panel, whose content is scaled.
  const nodeAt = element => {
    if (!element?.closest || !canvas.contains(element)) return null;
    const panel = element.closest('#canvas .panel:not(.voice)');
    if (panel) return panelOf(panel.dataset.panelId) ? { kind: 'node', part: 'panel', node: panel, panelId: panel.dataset.panelId } : null;
    const block = element.closest('#canvas .block');
    const blockId = block?.dataset.blockId ?? block?.dataset.echoOf;
    return blockId ? { kind: 'node', part: 'block', node: blocks(blockId) ?? block, blockId } : null;
  };
  const blocks = id => canvas.querySelector('.block[data-block-id="' + CSS.escape(id) + '"]');
  const adjusterFor = found => ADJUSTERS[found.kind][found.part] ?? ADJUSTERS[found.kind].size ?? ADJUSTERS[found.kind].padding;
  const currentValue = (found, adjuster) => {
    if (adjuster.store === 'config') return pendingConfig?.[adjuster.key] ?? config()[adjuster.key];
    if (adjuster.store === 'canvas') return pendingCanvas?.[adjuster.key] ?? canvasValue(adjuster.key);
    if (adjuster.store === 'block') return pendingBlock?.blockId === found.blockId && pendingBlock.key === adjuster.key ? pendingBlock.value : blockValue(found.blockId, adjuster.key) ?? 1;
    if (pendingPanel?.panelId === found.panelId && pendingPanel.key === adjuster.key) return pendingPanel.value;
    const stored = panelOf(found.panelId)?.placement?.[adjuster.key];
    if (Number.isFinite(stored)) return stored;
    // (A scale not set is as it is: 1. A padding not set is none.)
    return adjuster.key === 'scale' ? 1 : 0;
  };
  // The region the wheel would change is marked: content by its container's outline, the room
  // around content by a band drawn over that room (in the page's own pixels, inside the canvas).
  const mark = found => {
    if (target?.node !== found?.node || target?.part !== found?.part) {
      if (target) delete target.node.dataset.layoutTarget;
      if (found?.part === 'size' || found?.part === 'count') found.node.dataset.layoutTarget = 'true';
    }
    target = found;
    const band = found?.band;
    if (!band) { region.remove(); return; }
    const origin = canvas.getBoundingClientRect();
    const k = scale();
    const style = region.style;
    style.left = (band.rect.left - origin.left) / k + 'px';
    style.top = (band.rect.top - origin.top) / k + 'px';
    style.width = (band.rect.right - band.rect.left) / k + 'px';
    style.height = (band.rect.bottom - band.rect.top) / k + 'px';
    style.borderWidth = band.fill ? '0' : [band.top, band.right, band.bottom, band.left].map(side => (side ?? 0) / k + 'px').join(' ');
    region.dataset.fill = String(Boolean(band.fill));
    region.dataset.part = found.part;
    if (!region.isConnected) canvas.append(region);
  };
  const describe = (found, x, y) => {
    if (!found) { readout.hidden = true; return; }
    const adjuster = adjusterFor(found);
    readout.textContent = adjuster.label + '  ' + adjuster.show(currentValue(found, adjuster));
    readout.hidden = false;
    readout.style.left = Math.round(x + 14) + 'px';
    readout.style.top = Math.round(y + 16) + 'px';
  };

  window.addEventListener('keydown', event => {
    const next = isLayoutKey(event) ? 'move' : isSizeKey(event) ? 'size' : null;
    if (next) {
      if (event.repeat || (shown && mode === next)) return;
      // Alt with the layout key held is the move's own (that block alone), not the size key; and
      // nothing changes while something is dragged or resized.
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
    // The size key: the canvas's layout (columns, gaps, margins). The layout key: the content of
    // the node under the pointer. Ctrl with the wheel never zooms the page.
    const sizing = sizeHeld(event);
    const scaling = !sizing && layoutHeld(event);
    if (event.ctrlKey && !sizing && !scaling) { event.preventDefault(); return; }
    if (!sizing && !scaling) return;
    event.preventDefault();      // no page zoom, and no scrolling while adjusting
    show(sizing ? 'size' : 'move');
    // (A grip drawn over the page is not what is scaled: what is under it is.)
    const under = event.target?.dataset?.overlay === 'true'
      ? document.elementsFromPoint(event.clientX, event.clientY).find(node => node.dataset?.overlay !== 'true') ?? event.target : event.target;
    // The node the wheel began on keeps it until its change is saved: made smaller or larger it
    // may move on the page, out from under the pointer.
    const held = scaling && (pendingBlock || pendingSpan || pendingPanel || pendingTurn) && wheelNode?.node.isConnected ? wheelNode : null;
    const found = sizing ? regionAt(under, event.clientX, event.clientY) : held ?? nodeAt(under);
    if (scaling) wheelNode = found;
    // Another region than the last notch was for: what was carried over is not this one's.
    if (found?.node !== target?.node || found?.part !== target?.part) rest = 0;
    mark(found);
    if (!found) { readout.hidden = true; return; }
    const adjuster = adjusterFor(found);
    // A mouse notch is about 100 pixels; trackpads send many small deltas, carried over.
    // (With Shift held some systems send the wheel as a sideways one.)
    const delta = event.deltaY || event.deltaX;
    const pixels = event.deltaMode === 1 ? delta * 33 : event.deltaMode === 2 ? delta * 400 : delta;
    rest += -pixels / 100;
    const steps = Math.trunc(rest);
    if (!steps) return;
    rest -= steps;
    // With Shift too, over a free node: it is turned about its middle, a step a notch (up:
    // clockwise), and what is selected with it.
    if (scaling && event.shiftKey && turn && found.node.dataset.free) {
      const id = found.blockId ?? found.panelId;
      const now = pendingTurn?.id === id ? pendingTurn : turn.of(id);
      if (!now) return;
      if (pendingTurn && pendingTurn.id !== id) flush();
      const degrees = (((Math.round(now.turn / turn.step) + steps) * turn.step % 360) + 540) % 360 - 180;
      pendingTurn = { id, turn: degrees === -180 ? 180 : degrees, flip: now.flip };
      turn.preview(id, pendingTurn);
      readout.textContent = 'Turned  ' + pendingTurn.turn + '°';
      readout.hidden = false;
      readout.style.left = Math.round(event.clientX + 14) + 'px';
      readout.style.top = Math.round(event.clientY + 16) + 'px';
      saveSoon();
      return;
    }
    // A free picture is as wide as it is made: the wheel makes it wider or narrower.
    if (scaling && found.part === 'block' && widenCell && found.node.dataset.free && found.node.dataset.kind === 'image') {
      // (From the width the wheel has given it so far: what is drawn is not saved yet.)
      if (pendingSpan && pendingSpan.blockId !== found.blockId) flush();
      const now = pendingSpan ?? (drawn => ({ blockId: found.blockId, ...drawn, was: drawn.span, group: widenCell.group(found.blockId) }))(widenCell.of(found.node));
      const span = Math.max(widenCell.step, Math.min(widenCell.count() - now.col + 1, now.span + steps * widenCell.step));
      pendingSpan = { ...now, span };
      found.node.style.width = (found.node.offsetWidth * span / (pendingSpan?.span ?? now.span)) + 'px';
      saveSoon();
      readout.textContent = 'Width  ' + Math.round(span / widenCell.count() * 100) + '% of the page';
      readout.hidden = false;
      readout.style.left = Math.round(event.clientX + 14) + 'px';
      readout.style.top = Math.round(event.clientY + 16) + 'px';
      return;
    }
    // (A grid's size steps through the sizes it comes in.)
    const value = adjust(adjuster, currentValue(found, adjuster), steps);
    if (adjuster.store === 'config') {
      pendingConfig = { ...pendingConfig, [adjuster.key]: value };
      previewConfig(pendingConfig);
      requestAnimationFrame(drawGuides);
    } else if (adjuster.store === 'block') {
      if (pendingBlock && pendingBlock.blockId !== found.blockId) flush();
      pendingBlock = { blockId: found.blockId, key: adjuster.key, value };
      previewBlock(found.blockId, found.node, adjuster.key, value);
    } else if (adjuster.store === 'canvas') {
      pendingCanvas = { ...pendingCanvas, [adjuster.key]: value };
      previewCanvas(pendingCanvas);
      requestAnimationFrame(drawGuides);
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
