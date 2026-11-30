// A widget's live state (its values, rows, text and the user's responses) is served from the
// workspace's live store, where widget.set writes it and the renderer subscribes to it. Both are in
// the book's file; the widget's row keeps a copy of its state as well, so a widget carries its
// values with it wherever its row goes (an import into another book): it is
// copied to the row shortly after every change and when the book closes, and put back in the live
// store when the book opens and the store has none for that widget.
const { randomUUID } = require('node:crypto');

function keepWidgetRows({ canvas, sources, user, scope, sourceId, delayMs = 400 }) {
  const mine = () => new Set(canvas.panels().filter((panel) => panel.kind === 'widget').map((panel) => panel.id));
  const live = () => sources.entries(sourceId);
  const apply = (changes) => changes.length && sources.apply(sourceId, { batchId: randomUUID(), changes });
  function snapshot() {
    clearTimeout(timer);
    timer = null;
    const ids = mine();
    return canvas.keepWidgetStates(new Map(live().filter((entry) => ids.has(entry.id)).map((entry) => [entry.id, entry])));
  }
  // Put the open book's kept states into the live store where it has none (the live store is the
  // newer one when both have a widget, as after a crash before the copy was made).
  function restore() {
    const present = new Set(live().map((entry) => entry.id));
    const ids = mine();
    apply([...canvas.widgetStates()].filter(([id]) => ids.has(id) && !present.has(id)).map(([, entry]) => ({ op: 'add', entry })));
  }
  let timer = null;
  const unsubscribe = sources.subscribe(user, { selector: { scope, sourceIds: [sourceId] }, start: { mode: 'live' } }, (frame) => {
    if (frame.kind !== 'event' || timer) return;
    timer = setTimeout(() => { try { snapshot(); } catch {} }, delayMs);
    timer.unref?.();
  });
  canvas.hooks.beforeClose = () => snapshot();
  restore();
  return { snapshot, restore, close() { try { snapshot(); } catch {} unsubscribe(); } };
}

module.exports = { keepWidgetRows };
