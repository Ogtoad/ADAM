// Import and older books can carry a widget's last value alongside its placement.
// Consume that value once, before reconciliation creates entries with defaults.
function restoreWidgetRows({ canvas, sources, sourceId, placements, freshEntry }) {
  if (!canvas.widgetStates) return;
  const stored = canvas.widgetStates();
  if (!stored.size) return;
  sources.transaction(() => {
    const known = new Set(sources.entries(sourceId).map(entry => entry.id));
    const changes = [];
    for (const [id, state] of stored) {
      if (!known.has(id) && placements.has(id))
        changes.push({ op: 'add', entry: { ...freshEntry(placements.get(id)), ...state, id } });
    }
    if (changes.length) sources.apply(sourceId, { batchId: require('node:crypto').randomUUID(), changes });
    canvas.clearWidgetStates();
  });
}

module.exports = { restoreWidgetRows };
