import { length, splitRuns } from '../blocks/runs.mjs';

function checkOffset(block, offset) {
  if (!Array.isArray(block.runs) || ['image', 'math', 'table'].includes(block.kind)) {
    throw Error('A selection must begin and end in text.');
  }
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > length(block.runs)) {
    throw Error('Selection offset is outside its block.');
  }
  let end = 0;
  for (const run of block.runs) {
    const start = end;
    end += run.text.length;
    if (offset > start && offset < end) {
      if (run.marks?.includes('math')) throw Error('An inline formula must be selected whole.');
      if (/[\uD800-\uDBFF]/.test(run.text[offset - start - 1]) && /[\uDC00-\uDFFF]/.test(run.text[offset - start])) {
        throw Error('Selection offset splits a Unicode character.');
      }
    }
  }
}

// blocks: the chapter's blocks in reading order: page by page, each page top to bottom, then left
// to right (export.cjs pagesOf).
export function selectionBlocks(blocks, { start, end } = {}) {
  if (!start || !end) throw Error('Exporting a selection requires a start and end.');
  const first = blocks.findIndex(block => block.id === start.blockId);
  const last = blocks.findIndex(block => block.id === end.blockId);
  if (first < 0 || last < 0) throw Error('The selection is outside the chosen chapter.');
  if (last < first || (first === last && end.offset <= start.offset)) throw Error('Select text in reading order.');
  checkOffset(blocks[first], start.offset);
  checkOffset(blocks[last], end.offset);
  const result = blocks.slice(first, last + 1).flatMap((block, index, range) => {
    if (index !== 0 && index !== range.length - 1) return [block];
    const from = index === 0 ? start.offset : 0;
    const to = index === range.length - 1 ? end.offset : length(block.runs);
    if (from === to) return [];
    if (!from && to === length(block.runs)) return [block];
    const [, remaining] = splitRuns(block.runs, from);
    const [runs] = splitRuns(remaining, to - from);
    return [{ ...block, runs }];
  });
  if (!result.length) throw Error('The selection is empty.');
  return result;
}
