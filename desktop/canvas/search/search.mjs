// Workspace search: Ctrl+F (Cmd+F) opens a bar over the page and finds text on every page,
// headings and body alike, through the host's canvas.search; choosing a result opens its page
// through canvas.goto, which scrolls to the block and highlights it.
//
// In a live terminal or shell panel Ctrl+F belongs to the program running there (readline's
// forward-char, less and vim's page down), so it is passed through; the search key with Shift
// added (Ctrl+Shift+F) opens search from anywhere, a terminal included.
import { call, element } from '../../ui/ui.mjs';
import { actionOf } from '../../ui/keys.mjs';
import { attachScrollbar } from '../../ui/scrollbar.mjs';

const WAIT = 120;     // ms of quiet typing before a search is sent
const LIMIT = 50;     // results shown at once; the count says how many there are in all

// Text split into plain and marked pieces wherever one of the words occurs, case ignored.
function markWords(text, words) {
  const wanted = [...new Set(words.map(word => word.toLowerCase()).filter(Boolean))];
  if (!wanted.length) return [{ text, mark: false }];
  const pattern = new RegExp(wanted.sort((a, b) => b.length - a.length).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  const pieces = [];
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) pieces.push({ text: text.slice(at, match.index), mark: false });
    pieces.push({ text: match[0], mark: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), mark: false });
  return pieces;
}

export function installSearch({ openSession } = {}) {
  const bar = element('section', 'search h-dialog');
  bar.id = 'search';
  bar.hidden = true;
  bar.setAttribute('role', 'search');
  const input = element('input');
  input.type = 'search';
  input.placeholder = 'Search every page';
  input.setAttribute('aria-label', 'Search the workspace');
  input.setAttribute('aria-controls', 'search-results');
  input.setAttribute('aria-autocomplete', 'list');
  input.spellcheck = false;
  const scope = element('select');
  scope.setAttribute('aria-label', 'Search scope');
  const scopes = { pages: 'Pages', all: 'Entire book', resources: 'Book resources', sessions: 'Helper sessions',
    conversation: 'Conversations and notes', changes: 'Changes', results: 'Retained results' };
  for (const [value, label] of Object.entries(scopes)) scope.add(new Option(label, value));
  const detail = element('pre', 'search-record');
  detail.tabIndex = 0;
  detail.hidden = true;
  const status = element('p', 'search-status');
  status.setAttribute('role', 'status');
  const list = element('ol', 'search-results');
  list.id = 'search-results';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Results');
  bar.append(input, scope, status, list, detail);
  document.body.append(bar);
  attachScrollbar(list, { label: 'Results' });

  let results = [];
  let active = -1;
  let timer;
  let asked = 0;        // the number of the latest search sent; older answers are dropped
  let returnTo = null;  // where focus and the caret were before the bar opened
  let running = Promise.resolve();   // the search whose answer the list will show next

  const select = (index) => {
    active = results.length ? (index + results.length) % results.length : -1;
    for (const [i, node] of [...list.children].entries()) node.setAttribute('aria-selected', String(i === active));
    const node = list.children[active];
    if (node) { input.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };

  const show = (found, words) => {
    results = found.results;
    list.replaceChildren(...results.map((result, index) => {
      const item = element('li', 'search-result');
      item.id = 'search-result-' + index;
      item.setAttribute('role', 'option');
      item.dataset.kind = result.kind;
      const chapter = result.chapter ? result.chapter + '. ' + result.chapterTitle + ' · ' : '';
      // A hit in another chapter has no page number: that chapter is not laid out in the window.
      const where = result.label ?? (result.pinned ? 'Pinned' : chapter + (result.page ? 'Page ' + result.page + (result.title ? ' · ' + result.title : '') : 'Another chapter'));
      const head = element('span', 'search-where', where);
      if (!result.blockId) head.append(element('span', 'search-kind', result.kind));
      const excerpt = element('span', 'search-excerpt');
      for (const piece of markWords(result.text, words)) excerpt.append(piece.mark ? element('mark', '', piece.text) : document.createTextNode(piece.text));
      item.append(head, excerpt);
      item.addEventListener('pointerdown', event => event.preventDefault());   // keep focus in the input
      item.addEventListener('click', () => go(index));
      item.addEventListener('pointermove', () => { if (active !== index) select(index); });
      return item;
    }));
    const shown = results.length;
    status.dataset.empty = String(!shown);
    status.textContent = !shown ? (scope.value === 'pages' ? 'Nothing on any page matches “' : 'No matches for “') + input.value.trim() + '”.'
      : found.matches > shown ? 'Showing ' + shown + ' of ' + found.matches + ' matches. Keep typing to narrow them.'
        : shown === 1 ? '1 match' : shown + ' matches';
    select(0);
  };

  const search = async () => {
    const text = input.value.trim();
    const mine = ++asked;
    detail.hidden = true;
    detail.textContent = '';
    list.hidden = false;
    if (!text) {
      results = [];
      list.replaceChildren();
      status.textContent = '';
      delete status.dataset.empty;
      select(-1);
      return;
    }
    try {
      const found = await call('book.search', { text: text.slice(0, 200), limit: LIMIT,
        scopes: scope.value === 'all' ? Object.keys(scopes).filter(name => name !== 'all') : [scope.value] });
      if (mine === asked && !bar.hidden) show(found, text.split(/\s+/));
    } catch (err) {
      if (mine !== asked) return;
      results = [];
      list.replaceChildren();
      status.dataset.empty = 'true';
      status.textContent = err?.message ?? String(err);
    }
  };

  const open = () => {
    if (bar.hidden) {
      const selection = document.getSelection();
      returnTo = { node: document.activeElement, range: selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null };
      bar.hidden = false;
      if (input.value.trim()) running = search();
    }
    input.focus();
    input.select();
  };

  const close = ({ restore = true } = {}) => {
    if (bar.hidden) return;
    clearTimeout(timer);
    timer = null;
    asked++;
    bar.hidden = true;
    const back = returnTo;
    returnTo = null;
    if (!restore || !back?.node?.isConnected || back.node === document.body) { input.blur(); return; }
    back.node.focus({ preventScroll: true });
    // The caret comes back only where focus was: a leftover selection elsewhere would pull focus away.
    if (back.range && back.node.contains(back.range.startContainer)) {
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(back.range);
    }
  };

  async function go(index) {
    const result = results[index];
    if (!result || bar.hidden) return;
    if (result.label !== undefined) {
      const mine = ++asked;
      try {
        const record = await call('book.readHit', { ref: result.ref });
        if (mine !== asked || bar.hidden) return;
        if (result.kind === 'session' && openSession) {
          close({ restore: false });
          openSession(result.ref.id);
          return;
        }
        detail.textContent = record.text ?? record.part ?? JSON.stringify(record, null, 2);
        detail.hidden = false;
        list.hidden = true;
        status.textContent = result.label;
        detail.focus();
      } catch (error) {
        if (mine === asked) status.textContent = error.message;
      }
      return;
    }
    const where = result.blockId ? { blockId: result.blockId } : result.panelId ? { panelId: result.panelId } : { page: result.page };
    if (result.chapterId) where.chapterId = result.chapterId;
    close({ restore: false });
    try { await call('canvas.goto', where); }
    catch (err) {
      open();
      status.dataset.empty = 'true';
      status.textContent = err?.message ?? String(err);
    }
  }

  scope.addEventListener('change', () => { clearTimeout(timer); timer = null; running = search(); });
  bar.addEventListener('keydown', event => {
    if (event.key === 'Escape' && event.target !== input) {
      event.preventDefault();
      event.stopPropagation();
      if (detail.hidden) close();
      else { detail.hidden = true; list.hidden = false; input.focus(); }
    }
  });
  input.addEventListener('input', () => {
    asked++;
    results = [];
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; running = search(); }, WAIT);
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); select(active + (event.key === 'ArrowDown' ? 1 : -1)); }
    else if (event.key === 'Enter') {
      event.preventDefault();
      // Enter before the pause is over searches now; either way it opens the chosen result of
      // what is typed, never of an older search.
      if (timer) { clearTimeout(timer); timer = null; running = search(); }
      const mine = asked;
      const chosen = running.then(() => { if (mine === asked && !bar.hidden) return go(Math.max(active, 0)); });
      chosen.catch(() => {});
    }
  });
  // A click anywhere else puts the bar away and leaves focus where the click put it.
  document.addEventListener('pointerdown', event => { if (!bar.hidden && !bar.contains(event.target)) close({ restore: false }); }, true);
  // Capture, so the shortcut is seen before the canvas, a panel or a terminal acts on it.
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
    // In a terminal the bound key goes to the program there. With Shift added it opens search
    // from anywhere, a terminal included, unless that key is itself bound to something; a search
    // key that has Shift in it opens search in a terminal as it is.
    const inTerminal = Boolean(event.target.closest?.('.xterm'));
    const own = actionOf(event);
    const shifted = event.shiftKey && own === null && actionOf({ key: event.key, code: event.code, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: false });
    const asked = inTerminal ? (event.shiftKey && own === 'search') || shifted === 'search' : own === 'search' || shifted === 'search';
    if (!asked) return;
    event.preventDefault();
    event.stopPropagation();
    open();
  }, true);
  return { open, close, element: bar };
}
