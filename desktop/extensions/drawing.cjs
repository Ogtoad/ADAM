// Drawings: pictures a mount draws from a source and puts on a page. The host gives a mount
// that draws this capability as an input (workspace.cjs); the mount's tool calls it.
//
//   draw(tool, { svg, source, alt? }, place): put the picture on a page, as canvas.write places
//     one (place: { x?, y?, width?, page?, pageId?, align?, rotate?, mirror? }), or in place of one
//     the same package drew before (place: { replace: blockId }).
//
// The picture is an image block that keeps what it was drawn from (block.drawn: { by, source,
// ratio }; by: the package's id), so it is placed, moved, sized, exported and kept in the page's
// history as any picture is, and reads back as its source. It is fitted: too tall for its room,
// it is made narrower, keeping its shape (canvas-write.cjs writeBlocks, fit).
const { randomUUID } = require('node:crypto');
const N = require('../canvas/blocks/nodes.mjs');
const images = require('../canvas/blocks/images.cjs');

// The size an SVG says it has, in pixels: its width and height (pt, px or bare numbers), else its viewBox.
function svgSize(svg) {
  const tag = String(svg).match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const length = (name) => {
    const found = tag.match(new RegExp('\\s' + name + '\\s*=\\s*["\']\\s*([\\d.]+)\\s*(pt|px)?\\s*["\']', 'i'));
    return found ? Number.parseFloat(found[1]) * (found[2]?.toLowerCase() === 'pt' ? 4 / 3 : 1) : NaN;
  };
  let width = length('width'), height = length('height');
  if (!(width > 0 && height > 0)) {
    const box = tag.match(/\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
    width = Number.parseFloat(box?.[1]); height = Number.parseFloat(box?.[2]);
  }
  if (!(width > 0 && height > 0)) throw Error('The drawing has no size: an SVG with a width and height, or a viewBox');
  return { width, height };
}

// The image block of a drawing, and the width it has at its own size (a share of the page's).
function drawnBlock(by, { svg, source, alt }, align = 'left') {
  if (typeof source !== 'string' || source.length > images.DRAWN.source) throw Error('The source is at most ' + images.DRAWN.source / 1024 + ' KB of text');
  const size = svgSize(svg);
  const src = images.svgSource(svg);
  if (src.length > images.LIMITS.src) throw Error('The drawing is larger than ' + images.LIMITS.src / 1024 + ' KB: draw less in one block');
  const ratio = Math.min(100, Math.max(0.0001, Math.round(size.height / size.width * 10000) / 10000));
  const text = typeof alt === 'string' ? alt.trim().slice(0, images.LIMITS.alt) : '';
  return {
    block: { id: randomUUID(), kind: 'image', align, runs: [], src, ...(text ? { alt: text } : {}), drawn: { by, source, ratio } },
    natural: Math.min(1, Math.max(N.LEAST_WIDTH, N.round(size.width / N.REFERENCE.width))),
  };
}

// by: the id of the package that draws. canvas(): { writeBlocks, read } of canvas-write.cjs.
function createDrawing({ by, canvas }) {
  return async function draw(tool, drawing, place = {}) {
    const { block, natural } = drawnBlock(by, drawing, place.align ?? 'left');
    if (place.replace) {
      const old = canvas().read().blocks.find((item) => item.id === place.replace);
      if (old && old.drawn?.by !== by) throw Error(tool + ': block ' + place.replace + ' is not a ' + by + ' drawing: replace takes the blockId of one this tool wrote');
    }
    const given = Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined));
    const result = await canvas().writeBlocks(tool, [block], place.replace ? given : { ...given, width: place.width ?? natural }, { fit: true });
    // scale: how large it is drawn, 1 its own size (its text as large as the book's, about).
    return { ...result, scale: Math.round(result.nodes[0].width / natural * 100) / 100 };
  };
}

module.exports = { createDrawing, drawnBlock, svgSize };
