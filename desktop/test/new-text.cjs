// New ▸ Text by hand, as the checks do it (main.mjs startSizing): a right click on the page at
// `point` (screen pixels), New, Text; the new block follows the pointer, which is moved to `end`
// with no button held; a click there sets its size and starts writing in it.
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function newText({ send, js, wait }, point, end) {
  send({ type: 'mouseMove', x: point.x, y: point.y });
  send({ type: 'mouseDown', x: point.x, y: point.y, button: 'right', clickCount: 1 });
  send({ type: 'mouseUp', x: point.x, y: point.y, button: 'right', clickCount: 1 });
  const entry = (label) => `[...document.querySelectorAll('#context button')].find(n => n.textContent.trim() === ${JSON.stringify(label)})`;
  for (const label of ['New', 'Text']) {
    await wait(() => js(`!!${entry(label)}`), 4000).catch(async (error) => { throw Error(error.message + ' — the page menu has ' + JSON.stringify(await js(`[...document.querySelectorAll('#context button')].map(n => n.textContent.trim())`))); });
    await js(`${entry(label)}.click()`);
  }
  await wait(() => js(`!!document.querySelector('#canvas .node[data-sizing="true"]')`), 4000);
  for (let step = 1; step <= 8; step++) { send({ type: 'mouseMove', x: Math.round(point.x + (end.x - point.x) * step / 8), y: Math.round(point.y + (end.y - point.y) * step / 8) }); await pause(25); }
  send({ type: 'mouseDown', x: end.x, y: end.y, button: 'left', clickCount: 1 });
  send({ type: 'mouseUp', x: end.x, y: end.y, button: 'left', clickCount: 1 });
  await wait(() => js(`document.getElementById('canvas').dataset.editing === 'true'`), 4000)
    .catch(async (error) => { throw Error(error.message + ' — not writing after the click that set its size; sizing: ' + await js(`!!document.querySelector('#canvas .node[data-sizing="true"]')`)); });
}

module.exports = { newText };
