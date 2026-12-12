// The page is the canvas element: a sheet of one shape, as large as fits the window. What stands on
// it is placed in shares of it (nodes.mjs: x and width of its width, y and height of its height,
// from -0.5 to 0.5 on both axes), so nothing here is in the page's own pixels any more: a node's
// box on the screen is its share of the canvas's box. Type is drawn as much larger than on a page
// of REFERENCE pixels as the page is, by the side it is smaller on (nodes.mjs typeScaleOf).
import { typeScaleOf } from '../blocks/nodes.mjs';

// How much larger than at REFERENCE size type is drawn on a page this size.
export const typeScale = (width, height) => typeScaleOf({ width, height });

// The canvas's box on the screen: { left, top, width, height } (never 0 wide or high).
export function viewportOf(canvas) {
  const r = canvas.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width || 1, height: r.height || 1 };
}
// A point of the screen ({ x, y }, client pixels) as a place on the page, in shares.
export const toShare = (view, point) => ({ x: (point.x - view.left) / view.width - 0.5, y: (point.y - view.top) / view.height - 0.5 });
// A place on the page (shares) as a point of the screen.
export const toScreen = (view, place) => ({ x: view.left + (place.x + 0.5) * view.width, y: view.top + (place.y + 0.5) * view.height });
// A box of the screen (a DOMRect) as a box on the page, in shares: { x, y, width, height }.
export const rectToShare = (view, rect) => ({ x: (rect.left - view.left) / view.width - 0.5, y: (rect.top - view.top) / view.height - 0.5, width: rect.width / view.width, height: rect.height / view.height });
// A node's place as CSS: left and top from its top-left corner, width as a share of the page's.
export const cssPlace = node => ({ left: (node.x + 0.5) * 100 + '%', top: (node.y + 0.5) * 100 + '%', width: node.width * 100 + '%' });
