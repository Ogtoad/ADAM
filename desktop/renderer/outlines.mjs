// Holding Ctrl shows the canvas's layout containers: the page area, the columns with the gaps
// between them, and the panels; and what can be moved by Ctrl-dragging it (blocks, panel headers,
// page numbers, chapters in the chapter list; drag.mjs, moves.mjs) shows it can be grabbed. Scrolling over one while Ctrl is held adjusts it: its size or
// its padding, whichever the workspace's ctrlScrollAdjusts switch says (see ADJUSTERS). Releasing
// Ctrl hides the outlines and scrolling is normal again. Ctrl+wheel never zooms the page.
import { ADJUSTERS, adjust } from './layout.mjs';
import { pageRect, unscaled } from './scale.mjs';
import { isLayoutKey, layoutHeld } from './keys.mjs';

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

  const containerAt = element => {
    // The page is drawn at a scale and does not fill the window: the room around it is the
    // page's too, as its margins were when it did.
    if (element === document.body || element === document.documentElement) return { kind: 'page', node: canvas };
    if (!element?.closest || !canvas.contains(element)) return null;
    const panel = element.closest('.panel:not(.voice)');
    if (panel) return panelOf(panel.dataset.panelId) ? { kind: 'panel', node: panel, panelId: panel.dataset.panelId } : null;
    const space = element.closest('.panel-space');
    if (space) {
      const node = canvas.querySelector(':scope > .panel[data-panel-id="' + CSS.escape(space.dataset.spaceFor) + '"]');
      return node ? { kind: 'panel', node, panelId: space.dataset.spaceFor } : null;
    }
    if (element.closest('.panel.voice')) return null;
    const column = element.closest('.column');
    if (column) return { kind: 'column', node: column };
    return { kind: 'page', node: canvas };
  };
  const adjusterFor = found => ADJUSTERS[found.kind][config().ctrlScrollAdjusts === 'padding' ? 'padding' : 'size'];
  const currentValue = (found, adjuster) => {
    if (adjuster.store === 'config') return pendingConfig?.[adjuster.key] ?? config()[adjuster.key];
    if (pendingPanel?.panelId === found.panelId && pendingPanel.key === adjuster.key) return pendingPanel.value;
    const stored = panelOf(found.panelId)?.placement?.[adjuster.key];
    if (Number.isFinite(stored)) return stored;
    // Nothing stored yet: start from what is on screen.
    if (adjuster.key === 'height') { const body = found.node.querySelector(':scope > .panel-body'); return body ? pageRect(body).height : adjuster.min; }
    return 0;
  };
  const mark = found => {
    if (target?.node !== found?.node) {
      if (target) delete target.node.dataset.layoutTarget;
      if (found) found.node.dataset.layoutTarget = 'true';
    }
    target = found;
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
    if (!layoutHeld(event)) { if (shown || timer) hide(); return; }
    if (!shown) return;
    // While something is dragged (drag.mjs) only its drop is shown.
    if (document.body.classList.contains('dragging')) { mark(null); readout.hidden = true; return; }
    const found = containerAt(event.target);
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
    const found = containerAt(event.target);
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
