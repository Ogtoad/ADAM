// A layout address names a position in chapter content. It remains meaningful when
// the number of columns or the amount of text before that position changes.
export const address = (block, offset) => 'flow:' + encodeURIComponent(block) + ':' + offset;
export function decodeAddress(id) {
  const match = /^flow:(.*):(\d+)$/.exec(id);
  if (!match) return null;
  try { return { id: decodeURIComponent(match[1]), offset: Number(match[2]) }; } catch { return null; }
}

const size = block => block.runs.reduce((n, r) => n + r.text.length, 0);
const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
export function sentenceCut(text, fit) {
  if (fit >= text.length) return text.length;
  let end = 0;
  for (const part of segmenter.segment(text)) {
    const next = part.index + part.segment.length;
    if (next > fit) break;
    end = next;
  }
  if (end) return end;
  if (fit && /[\uD800-\uDBFF]/.test(text[fit - 1])) fit--;
  return fit;
}

export function joinRuns(left, right) {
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

// Convert a displayed fragment's local offset into a stable chapter address.
export function passagePoint(pages, fragment, offset = 0) {
  const id = fragment.logicalId ?? fragment.id;
  if (fragment.id === id) return { id, offset };
  for (const page of pages) for (const block of page.blocks) {
    if (block.id === fragment.id) return { id, offset };
    if ((block.logicalId ?? block.id) === id) offset += size(block);
  }
}

export function locateOffset(pages, id, offset) {
  let base = 0;
  let last;
  for (const page of pages) for (const block of page.blocks) {
    if ((block.logicalId ?? block.id) !== id) continue;
    const count = size(block);
    last = { page, block, offset: Math.min(count, Math.max(0, offset - base)) };
    if (offset < base + count) return last;
    base += count;
  }
  return last;
}

// measure(block, room) returns the measured height and the last character that fits.
// holes gives the reserved intervals of a column, in pixels from its top.
export function paginate(group, { count, height, holes, measure, splitRuns, handle = (_,id) => id, spanOf = block => block.span ?? 1 }) {
  const pages = [];
  let page, column, y, reservations;
  function begin(id) { page = { id: handle(pages.length,id), blocks: [] }; pages.push(page); reservations = Array.from({length: count}, () => []); column = 1; y = 0; }
  begin(group.id);
  for (const original of group.blocks) {
    let block = original;
    const root = block.logicalId ?? block.id;
    let offset = 0;
    const requested = Math.min(count, block.column ?? 1);
    if (requested > column) { column = requested; y = 0; }
    y = Math.max(y, (block.top ?? 0) * height);
    let attempts = 0;
    for (;;) {
      const span = Math.min(count, Math.max(1, spanOf(block)));
      if (column + span - 1 > count) {
        if (page.blocks.length) begin(address(root, offset));
        else column = count - span + 1;
      }
      const intervals = [];
      for (let ci = column; ci < column + span; ci++)
        intervals.push(...holes(page.id, ci, span), ...reservations[ci - 1]);
      intervals.sort((a,b) => a[0] - b[0]);
      let bottom = height;
      for (const [a, b] of intervals) {
        if (b <= y) continue;
        if (a <= y) y = b;
        else { bottom = a; break; }
      }
      const room = bottom - y;
      const measured = measure(block, Math.max(0, room), span, column, y);
      const text = block.runs.map(r => r.text).join('');
      const canSplit = ['paragraph', 'listItem', 'heading1', 'heading2', 'code'].includes(block.kind);
      const fits = measured.height <= room + 1;
      let cut = fits ? text.length : canSplit ? sentenceCut(text, measured.fit) : 0;
      // Try the next region before breaking the first sentence when it fits there.
      if (!fits && cut && (y > 0 || bottom < height) && attempts === 0) {
        const first = segmenter.segment(text)[Symbol.iterator]().next().value?.segment;
        if (first && first.length > cut && measure({ ...block, runs: splitRuns(block.runs, first.length)[0] }, height, span, column, 0).height <= height)
          cut = 0;
      }
      const force = attempts > count * (intervals.length + 2);
      if (fits || cut || force) {
        const split = !fits && cut > 0 && cut < text.length;
        const [head, tail] = split ? splitRuns(block.runs, cut) : [block.runs, null];
        const part = { ...block, ...(offset || split ? { logicalId: root } : {}), runs: head, flowColumn: column, flowTop: y };
        page.blocks.push(part);
        for (let ci = column + 1; ci < column + span; ci++)
          reservations[ci - 1].push([y, split ? bottom : y + measured.height]);
        if (!tail) { y += measured.height; break; }
        offset += cut;
        block = { ...original, id: 'fragment:' + encodeURIComponent(root) + ':' + offset, logicalId: root, runs: tail };
        delete block.column; delete block.top;
        attempts = 0;
      }
      attempts++;
      if (bottom < height) y = bottom;
      else if (column < count) { column++; y = 0; }
      else if (!page.blocks.length) { column = 1; y = 0; }
      else begin(address(root, offset));
    }
  }
  return pages;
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
