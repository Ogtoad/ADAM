// What the storage migrations (chapter-blocks.cjs, to-nodes.cjs) read of an older book: a layout
// address names a position in chapter content, and sections join the parts of a paragraph that
// was cut between pages back into one block.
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
