// The text block as a node. A page's text is a block on the page like a picture or a widget: it
// stands somewhere and is some size (canvases.mjs frameOf; the whole page until it is put
// elsewhere), and what does not fit in it goes on in the same block on the next page. With the
// layout key held it is outlined, with a tab at its top left and a grip on each of its four
// sides: the tab dragged moves it, a side dragged sizes it. Moved or sized, it is drawn to the
// lines near it (the page's edges and middle, the soft grid, the free nodes: guides.mjs), which
// are shown, and the page is laid out as it would be; letting go keeps it, Esc or letting go of
// the key puts it back.
import { isLayoutKey, layoutHeld, layoutKeyName } from '../../ui/keys.mjs';
import { SNAP, snapMove, snapSide, within } from '../layout/guides.mjs';

const SIDES = ['left', 'right', 'top', 'bottom'];
const LEAST = 60;   // the least a side is dragged to, in the page's pixels (the frame has its own least share)

// app: { canvas, box(): the page measured (main.mjs freeBox), rect(): the text block's rectangle
//        on the page, lines(): the lines it can rest on, frameFor(rect): the frame of a rectangle
//        (null: the whole page), preview(frame | undefined), save(frame), showGuides(guides),
//        clearGuides(), scale(), isNarrow(), snapping() }
export function installFrame(app) {
  const { canvas } = app;
  const piece = (className, side) => {
    const node = document.createElement('div');
    node.className = className;
    node.dataset.overlay = 'true';
    if (side) node.dataset.side = side;
    node.contentEditable = 'false';
    node.setAttribute('aria-hidden', 'true');
    return node;
  };
  const outline = piece('text-frame');
  const tab = piece('text-frame-tab');
  tab.textContent = 'Text';
  const grips = SIDES.map(side => piece('text-frame-grip', side));
  const all = [outline, tab, ...grips];
  let shown = false;
  let held = null;   // the drag under way
  const draw = (rect = app.rect()) => {
    const geo = app.box();
    const left = geo.left + rect.left, top = geo.top + rect.top;
    Object.assign(outline.style, { left: left + 'px', top: top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
    Object.assign(tab.style, { left: left + 'px', top: top + 'px' });
    for (const grip of grips) {
      const side = grip.dataset.side;
      Object.assign(grip.style, side === 'left' || side === 'right'
        ? { left: (side === 'left' ? left : left + rect.width) + 'px', top: top + 'px', height: rect.height + 'px', width: '' }
        : { top: (side === 'top' ? top : top + rect.height) + 'px', left: left + 'px', width: rect.width + 'px', height: '' });
    }
    for (const node of all) if (node.parentElement !== canvas) canvas.append(node);
  };
  const show = () => { shown = true; tab.title = 'Drag to move the text block; drag a side to size it (' + layoutKeyName() + ' held)'; draw(); };
  const hide = () => { if (!shown) return; shown = false; for (const node of all) node.remove(); };

  document.addEventListener('pointermove', event => {
    if (held) return;
    if (!layoutHeld(event) || app.isNarrow() || document.body.classList.contains('dragging') || document.body.classList.contains('resizing')) { hide(); return; }
    show();
  }, true);
  window.addEventListener('keydown', event => { if (!held && isLayoutKey(event) && !app.isNarrow() && !event.repeat) show(); }, true);
  window.addEventListener('keyup', event => { if (!held && isLayoutKey(event)) hide(); }, true);
  window.addEventListener('blur', () => { if (!held) hide(); });

  // A drag of the tab (move) or of a side (size): the same gesture.
  const press = (event, side) => {
    if (event.button !== 0 || !layoutHeld(event) || app.isNarrow()) return;
    event.preventDefault();
    event.stopPropagation();
    const start = app.rect();
    const page = (() => { const geo = app.box(); return { width: geo.wide, height: geo.high }; })();
    const lines = app.lines();
    const origin = { x: event.clientX, y: event.clientY };
    const pointerId = event.pointerId;
    let next = start;
    held = { side };
    document.body.classList.add('resizing');
    const move = ev => {
      if (ev.pointerId !== pointerId) return;
      if (!layoutHeld(ev)) { stop({ type: 'cancel' }); return; }
      const dx = (ev.clientX - origin.x) / app.scale(), dy = (ev.clientY - origin.y) / app.scale();
      const reach = app.snapping() ? SNAP / app.scale() : -1;
      let found;
      if (!side) found = snapMove(within({ ...start, left: start.left + dx, top: Math.max(0, Math.min(page.height - start.height, start.top + dy)) }, page), lines, reach);
      else {
        const asked = side === 'left' ? { ...start, left: start.left + dx, width: start.width - dx } : side === 'right' ? { ...start, width: start.width + dx }
          : side === 'top' ? { ...start, top: start.top + dy, height: start.height - dy } : { ...start, height: start.height + dy };
        found = snapSide(asked, side, lines, reach, LEAST);
      }
      // (On the page: no side past its edge.)
      const rect = found.rect;
      const left = Math.max(0, rect.left), top = Math.max(0, rect.top);
      next = { left, top, width: Math.min(page.width - left, rect.width - (left - rect.left)), height: Math.min(page.height - top, rect.height - (top - rect.top)) };
      app.showGuides(found.guides);
      const frame = app.frameFor(next);
      app.preview(frame);
      draw(app.rect());
    };
    const key = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); stop({ type: 'cancel' }); } };
    const up = ev => { if (ev.type === 'keyup' && !isLayoutKey(ev)) return; stop({ type: 'cancel' }); };
    function stop(ev) {
      if (ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerup', stop, true);
      document.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', stop);
      held = null;
      document.body.classList.remove('resizing');
      app.clearGuides();
      const moved = next !== start;
      // Kept first, then the page as it would be is let go of: it is the page as it is now.
      if (ev.type === 'pointerup' && moved) app.save(app.frameFor(next));
      app.preview(undefined);
      if (ev.type === 'pointerup' && layoutHeld(ev)) draw(); else hide();
    }
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', stop, true);
    document.addEventListener('pointercancel', stop, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', stop, { once: true });
  };
  tab.addEventListener('pointerdown', event => press(event, null));
  for (const grip of grips) grip.addEventListener('pointerdown', event => press(event, grip.dataset.side));
  return { hide, redraw: () => { if (shown && !held) draw(); } };
}
