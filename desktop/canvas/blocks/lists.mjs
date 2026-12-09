// Nested lists: how deep a list item may go, and the branches a theme draws from an item to its
// sub-items (the 1930s theme: square branches from each circle; `dark` draws none). The page's
// list items and the h-nav entries of widgets both use it. Pure; the renderer applies it with
// paintBranches.

export const MAX_LEVEL = 4;   // a list item's level: 0 (top) to MAX_LEVEL

export const levelOf = block => (block?.kind === 'listItem' ? clampLevel(block.level) : -1);
export function clampLevel(value) {
  const level = Number(value);
  return Number.isInteger(level) ? Math.max(0, Math.min(MAX_LEVEL, level)) : 0;
}

// The level an item may take after Tab (+1) or Shift+Tab (-1): never deeper than one below the
// item before it, so every sub-item has a parent.
export function nextLevel(level, step, previous = -1) {
  const wanted = clampLevel(level + step);
  return step > 0 ? Math.min(wanted, Math.max(0, previous + 1)) : wanted;
}

// For a run of items by level (-1 for anything that is not a list item, which ends a list):
// per item, stem (a line from its marker down to its bottom: it has sub-items) and rails[d - 1]
// for d = 1…MAX_LEVEL (the vertical line of depth d runs through the whole item: a later
// sibling at depth d follows before the list rises above it).
export function branches(levels) {
  return levels.map((level, index) => {
    if (level < 0) return null;
    const stem = index + 1 < levels.length && levels[index + 1] > level;
    const rails = [];
    for (let depth = 1; depth <= MAX_LEVEL; depth++) {
      let continues = false;
      if (depth <= level) {
        for (let k = index + 1; k < levels.length && levels[k] >= depth; k++) {
          if (levels[k] === depth) { continues = true; break; }
        }
      }
      rails.push(continues);
    }
    return { level, stem, rails };
  });
}

// Put an item's level and branches on its node, as custom properties the stylesheets read.
export function paintBranches(node, branch) {
  if (!branch) {
    for (const name of ['--level', '--stem', '--rail-1', '--rail-2', '--rail-3', '--rail-4']) node.style.removeProperty(name);
    return;
  }
  node.style.setProperty('--level', String(branch.level));
  node.style.setProperty('--stem', branch.stem ? '1' : '0');
  branch.rails.forEach((on, index) => node.style.setProperty('--rail-' + (index + 1), on ? '1' : '0'));
}
