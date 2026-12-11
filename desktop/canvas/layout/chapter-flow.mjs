// A layout address names a position in chapter content. It remains meaningful when
// the number of columns or the amount of text before that position changes.
export const address = (block, offset) => 'flow:' + encodeURIComponent(block) + ':' + offset;
export function decodeAddress(id) {
  const match = /^flow:(.*):(\d+)$/.exec(id);
  if (!match) return null;
  try { return { id: decodeURIComponent(match[1]), offset: Number(match[2]) }; } catch { return null; }
}

function joinRuns(left, right) {
  const result = left.slice();
  for (const run of right) {
    const last = result.at(-1);
    if (last && last.color === run.color && last.size === run.size && last.font === run.font && last.link === run.link &&
        JSON.stringify(last.marks) === JSON.stringify(run.marks))
      result[result.length - 1] = { ...last, text: last.text + run.text };
    else result.push(run);
  }
  return result;
}

export function sections(pages) {
  const groups = [];
  for (const page of pages) {
    if (!groups.length || !decodeAddress(page.id)) groups.push({ id: page.id, blocks: [] });
    const blocks = groups.at(-1).blocks;
    for (const { flowColumn, flowTop, ...block } of page.blocks) {
      const prev = blocks.at(-1);
      if (block.logicalId && prev && (prev.logicalId ?? prev.id) === block.logicalId &&
          prev.kind === block.kind && prev.align === block.align && prev.level === block.level) {
        prev.runs = joinRuns(prev.runs, block.runs);
      } else {
        const first = { ...block };
        // A paragraph break or a style change inside a former continuation
        // gives its trailing passage a separate logical identity.
        if (first.logicalId && (first.logicalId === first.id || blocks.some(b => b.id === first.logicalId))) delete first.logicalId;
        blocks.push(first);
      }
    }
  }
  return groups;
}

export function freeRegions(items, height) {
  const regions = [];
  let y = 0;
  for (const item of [...items].sort((a,b) => a.top - b.top)) {
    const top = Math.min(height, Math.max(0, item.top));
    if (top > y) regions.push({ top: y, height: top - y });
    y = Math.max(y, Math.min(height, item.top + item.height));
  }
  if (y < height) regions.push({ top: y, height: height-y });
  return regions;
}

export function columnSpace(items, height) {
  const gaps = freeRegions(items, height);
  return {
    freeRegions: gaps,
    available: gaps.reduce((total, gap) => total + gap.height, 0),
    largestFree: gaps.reduce((best, gap) => gap.height > best.height ? gap : best, { top: height, height: 0 }),
  };
}
