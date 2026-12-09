import { locateOffset, passagePoint } from './chapter-flow.mjs';

// Pick a passage from measured block boxes on the destination page. A stored
// offset is relative to the whole logical paragraph, including earlier pages.
export function passageAt(pages, placement, geometry) {
  if (placement.kind !== 'page' || placement.pageId !== geometry?.pageId) return;
  const page = pages.find(p => p.id === placement.pageId);
  if (!page) return;
  const blocks = new Map(page.blocks.map(block => [block.id, block]));
  const column = placement.column ?? 1;
  let best;
  for (const col of geometry.columns ?? []) {
    const y = (placement.top ?? 0) * (col.height ?? geometry.height);
    for (const item of col.items ?? []) {
      const block = blocks.get(item.id);
      if (!block || item.visible === false || item.kind !== 'block') continue;
      const across = Math.abs(column - col.column);
      const distance = Math.max(0, item.top - y, y - item.top - item.height);
      if (!best || across < best.across || (across === best.across && distance < best.distance))
        best = { block, across, distance };
    }
  }
  return best && passagePoint(pages, best.block);
}

// Recompute a placement only when it moves, its passage disappears or a legacy
// placement first gains measurements. A page handle can also change by reflow.
export function anchorPlacement(pages, placement, old, geometry) {
  if (placement?.kind !== 'page') return;
  const previous = old?.passage;
  const home = previous && locateOffset(pages, previous.id, previous.offset)?.page.id;
  const moved = old?.kind !== 'page' || old.column !== placement.column || old.top !== placement.top ||
    (old.pageId !== placement.pageId && home !== placement.pageId);
  const passage = !moved && home ? previous : passageAt(pages, placement, geometry);
  if (passage) placement.passage = passage;
  else if (moved || !placement.passage || !locateOffset(pages, placement.passage.id, placement.passage.offset))
    delete placement.passage;
}
