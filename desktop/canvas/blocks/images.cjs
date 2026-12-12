// Images in canvas documents. A document carries its images inline as data URIs, so nothing is
// fetched when a page is shown. SVG is shown through an <img>, which runs no scripts and loads
// nothing external; it is normalized here so that it renders and scales there.
const LIMITS = { src: 512 * 1024, alt: 500 };
const TYPES = ['svg+xml', 'png', 'jpeg', 'gif', 'webp'];
const DATA = /^data:image\/(svg\+xml|png|jpeg|gif|webp)((?:;[^;,]*)*),/i;

// An <img> only renders SVG that declares its namespace, and only scales SVG that has a viewBox.
function normalizeSvg(svg) {
  const open = svg.match(/<svg\b[^>]*>/i);
  if (!open) throw Error('The SVG has no <svg> element');
  let tag = open[0];
  const attribute = (name) => tag.match(new RegExp('\\s' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'))?.[1];
  const insert = (text) => { tag = tag.replace(/^<svg\b/i, '<svg ' + text); };
  if (!attribute('xmlns')) insert('xmlns="http://www.w3.org/2000/svg"');
  if (!attribute('viewBox')) {
    const width = Number.parseFloat(attribute('width'));
    const height = Number.parseFloat(attribute('height'));
    const absolute = (value) => /^\s*[\d.]+(px)?\s*$/.test(value ?? '');
    if (width > 0 && height > 0 && absolute(attribute('width')) && absolute(attribute('height')))
      insert('viewBox="0 0 ' + width + ' ' + height + '"');
  }
  return svg.slice(0, open.index) + tag + svg.slice(open.index + open[0].length);
}
const svgSource = (svg) => 'data:image/svg+xml,' + encodeURIComponent(normalizeSvg(svg.trim()));

// A data URI as given by an agent, checked and (for SVG) normalized. Throws when it is not an image we show.
function imageSource(raw) {
  const src = String(raw ?? '').trim();
  const match = src.match(DATA);
  if (!match) throw Error('Images must be data URIs of type ' + TYPES.map((type) => 'image/' + type).join(', '));
  let result = src;
  if (match[1].toLowerCase() === 'svg+xml') {
    const payload = src.slice(match[0].length);
    let svg;
    try { svg = /;base64/i.test(match[2]) ? Buffer.from(payload, 'base64').toString('utf8') : decodeURIComponent(payload); }
    catch { throw Error('The SVG data URI is not valid percent-encoding'); }
    result = svgSource(svg);
  }
  if (result.length > LIMITS.src) throw Error('The image is larger than ' + LIMITS.src / 1024 + ' KB');
  return result;
}
const validImage = (block) => typeof block.src === 'string' && block.src.length <= LIMITS.src && DATA.test(block.src) &&
  (block.alt === undefined || (typeof block.alt === 'string' && block.alt.length <= LIMITS.alt));

// What a picture drawn by an extension keeps beside the picture: by (the extension's name), source
// (what it was drawn from, as written) and ratio (the drawing's height over its width).
const DRAWN = { source: 64 * 1024 };
const validDrawn = (drawn) => drawn !== null && typeof drawn === 'object' && !Array.isArray(drawn) &&
  typeof drawn.by === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(drawn.by) &&
  typeof drawn.source === 'string' && drawn.source.length <= DRAWN.source &&
  typeof drawn.ratio === 'number' && Number.isFinite(drawn.ratio) && drawn.ratio > 0 && drawn.ratio <= 100 &&
  Object.keys(drawn).every((key) => ['by', 'source', 'ratio'].includes(key));

module.exports = { LIMITS, DRAWN, imageSource, svgSource, validImage, validDrawn };
