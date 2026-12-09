// Holding Ctrl shows the canvas's layout containers: the page area, the columns with the gaps
// between them, and the panels; and what can be moved by Ctrl-dragging it (blocks, panel headers,
// page numbers, chapters in the chapter list; drag.mjs, moves.mjs) shows it can be grabbed. Scrolling over one while Ctrl is held adjusts it: the wheel
// changes the region under the pointer, which is marked: over content it scales it (the page as
// drawn, from the room beside it; the document's text, over a column; a panel's content
// region), and over the room around content it changes that room (the page's margin, a column's
// padding, the gap between two columns, a panel's padding). See ADJUSTERS. Releasing
// Ctrl hides the outlines and scrolling is normal again. Ctrl+wheel never zooms the page.
import { ADJUSTERS, adjust } from '../layout/layout.mjs';
import { pageRect, scale } from '../layout/scale.mjs';
import { isLayoutKey, layoutHeld } from '../../ui/keys.mjs';

const SHOW_AFTER = 150;   // ms Ctrl is held alone before the outlines show, so Ctrl+C does not flash them
const SAVE_AFTER = 450;   // ms after the last notch before an adjustment is saved

export function installOutlines({ canvas, config, previewConfig, saveConfig, panelOf, previewPanel, savePanel }) {
  let shown = false;
  let timer = null;
  let target = null;           // { kind, node, panelId? }
  let pendingConfig = null;
  let pendingPanel = null;     // { panelId, key, value }
  let saveTimer = null;
  let rest = 0;                // part of a notch carried over from a fine-grained trackpad
  // The room around content is a band that may be narrow or nothing at all (no padding yet):
  // it is found, and shown, at least this wide on the screen.
  const BAND = 10;
  let last = null;             // where the pointer last was
  const region = document.createElement('div');
  region.className = 'layout-region';
  const readout = document.createElement('div');
  readout.className = 'layout-readout';
  readout.hidden = true;
  const guides = document.createElement('div');
  guides.className = 'layout-guides';
  document.body.append(readout);

  const flush = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (pendingConfig) { const patch = pendingConfig; pendingConfig = null; saveConfig(patch); }
    if (pendingPanel) { const change = pendingPanel; pendingPanel = null; savePanel(change.panelId, change.key, change.value); }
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
  const show = () => {
    clearTimeout(timer);
    timer = null;
    if (shown) return;
    shown = true;
    document.body.classList.add('layout-outlines');
    drawGuides();
    // The pointer selects by resting on something: what it is over is marked as soon as the
    // outlines show, before it moves.
    if (last && !document.body.classList.contains('dragging')) {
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
    document.body.classList.remove('layout-outlines');
    mark(null);
    guides.remove();
    readout.hidden = true;
  };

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
      return edge ? { ...found, part: 'padding', band: { rect: r, left: wide, right: wide, bottom: wide, top: 0 } } : { ...found, part: 'size' };
    }
    const columns = [...canvas.querySelectorAll(':scope > .column')];
    const column = element.closest('.column') ?? columns.find(node => within(node.getBoundingClientRect(), x, y));
    if (column) {
      const r = column.getBoundingClientRect();
      const wide = Math.max(BAND, (Number(config().columnPadding) || 0) * scale());
      const edge = x - r.left < wide || r.right - x < wide;
      return edge ? { kind: 'column', part: 'padding', node: column, band: { rect: r, left: wide, right: wide, top: 0, bottom: 0 } } : { kind: 'column', part: 'size', node: column };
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
  const adjusterFor = found => ADJUSTERS[found.kind][found.part] ?? ADJUSTERS[found.kind].size;
  const currentValue = (found, adjuster) => {
    if (adjuster.store === 'config') return pendingConfig?.[adjuster.key] ?? config()[adjuster.key];
    if (pendingPanel?.panelId === found.panelId && pendingPanel.key === adjuster.key) return pendingPanel.value;
    const stored = panelOf(found.panelId)?.placement?.[adjuster.key];
    if (Number.isFinite(stored)) return stored;
    // Nothing stored yet: start from what is on screen.
    if (adjuster.key === 'height') { const body = found.node.querySelector(':scope > .panel-body'); return body ? pageRect(body).height : adjuster.min; }
    return 0;
  };
  // The region the wheel would change is marked: content by its container's outline, the room
  // around content by a band drawn over that room (in the page's own pixels, inside the canvas).
  const mark = found => {
    if (target?.node !== found?.node || target?.part !== found?.part) {
      if (target) delete target.node.dataset.layoutTarget;
      if (found?.part === 'size') found.node.dataset.layoutTarget = 'true';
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
    if (isLayoutKey(event)) {
      if (!event.repeat && !shown && !timer) timer = setTimeout(show, SHOW_AFTER);
      return;
    }
    // Ctrl is part of a shortcut (Ctrl+C, Ctrl+F, …): no outlines for it.
    if (timer || shown) hide();
  }, true);
  window.addEventListener('keyup', event => { if (isLayoutKey(event) || !layoutHeld(event)) hide(); }, true);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  // A keyup that went elsewhere (a dialog, another window) is caught by the next pointer event.
  document.addEventListener('pointermove', event => {
    last = { x: event.clientX, y: event.clientY };
    if (!layoutHeld(event)) { if (shown || timer) hide(); return; }
    if (!shown) return;
    // While something is dragged (drag.mjs) only its drop is shown.
    if (document.body.classList.contains('dragging')) { mark(null); readout.hidden = true; return; }
    const found = regionAt(event.target, event.clientX, event.clientY);
    mark(found);
    describe(found, event.clientX, event.clientY);
  }, true);
  document.addEventListener('pointerdown', event => { if (!layoutHeld(event) && (shown || timer)) hide(); }, true);

  window.addEventListener('wheel', event => {
    // Ctrl with the wheel never zooms the page, whichever key is the layout key.
    if (event.ctrlKey && !layoutHeld(event)) { event.preventDefault(); return; }
    if (!layoutHeld(event)) return;
    event.preventDefault();      // no page zoom, and no scrolling while adjusting
    show();
    const found = regionAt(event.target, event.clientX, event.clientY);
    // Another region than the last notch was for: what was carried over is not this one's.
    if (found?.node !== target?.node || found?.part !== target?.part) rest = 0;
    mark(found);
    if (!found) { readout.hidden = true; return; }
    const adjuster = adjusterFor(found);
    // A mouse notch is about 100 pixels; trackpads send many small deltas, carried over.
    const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
    rest += -pixels / 100;
    const steps = Math.trunc(rest);
    if (!steps) return;
    rest -= steps;
    const value = adjust(adjuster, currentValue(found, adjuster), steps);
    if (adjuster.store === 'config') {
      pendingConfig = { ...pendingConfig, [adjuster.key]: value };
      previewConfig(pendingConfig);
      requestAnimationFrame(drawGuides);
    } else {
      if (pendingPanel && (pendingPanel.panelId !== found.panelId || pendingPanel.key !== adjuster.key)) flush();
      pendingPanel = { panelId: found.panelId, key: adjuster.key, value };
      previewPanel(found.panelId, found.node, adjuster.key, value);
    }
    describe(found, event.clientX, event.clientY);
    saveSoon();
  }, { passive: false, capture: true });

  return { hide, get shown() { return shown; } };
}
