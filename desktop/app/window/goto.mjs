// Go to: a quick way round the book (the `goto` key, Mod+P). One field and a list under it: the
// book's chapters, the pages of the chapter showing and every heading of the book, narrowed as
// words are typed (all of them, in any order); with a few letters typed, also where those words
// are in the text. A number is a page of the chapter showing. Arrow keys choose, Enter goes
// there, Esc closes. Nothing is changed: it only turns the window.
import { call, element, get, notice } from '../../ui/ui.mjs';

const MOST = 40;          // entries shown at once
const SEARCH_FROM = 3;    // letters typed before the text is searched
const SEARCH_AFTER = 160; // ms after the last key

// What is typed against an entry: every word in it; one that begins the entry, or a word of it,
// comes before one that is only somewhere in it. Null: not a match.
export function rank(label, words) {
  const text = label.toLowerCase();
  let score = 0;
  for (const word of words) {
    const at = text.indexOf(word);
    if (at === -1) return null;
    score += at === 0 ? 0 : /[\s·:,.(\-–]/.test(text[at - 1]) ? 1 : 2;
  }
  return score;
}
// The entries that match, best first, in the order given among equals (chapters, pages, headings).
export function narrowed(entries, query, most = MOST) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries.slice(0, most);
  const page = /^\d+$/.test(query.trim()) ? Number(query.trim()) : null;
  return entries.map((entry, order) => ({ entry, order, score: entry.kind === 'page' && entry.number === page ? -1 : rank(entry.label + ' ' + (entry.detail ?? ''), words) }))
    .filter(item => item.score !== null).sort((a, b) => a.score - b.score || a.order - b.order).slice(0, most).map(item => item.entry);
}

export function openGoto({ setModal }) {
  const dialog = get('dialog');
  if (dialog.open) return dialog.dataset.view === 'goto';
  if (document.querySelector('dialog[open]')) return false;
  dialog.dataset.view = 'goto';
  const field = element('input', 'goto-field h-field');
  field.type = 'text';
  field.placeholder = 'Go to a chapter, a page, a heading, or words in the text';
  field.setAttribute('aria-label', 'Go to');
  field.autocomplete = 'off';
  field.spellcheck = false;
  const list = element('ul', 'goto-list');
  list.setAttribute('role', 'listbox');
  let entries = [];      // { kind: chapter | page | heading | text, label, detail, go() }
  let found = [];        // where the words typed are in the text
  let shown = [];
  let chosen = 0;
  let closed = false;
  const go = async entry => {
    dialog.close();
    try { await entry.go(); } catch (error) { notice(error); }
  };
  const draw = () => {
    shown = [...narrowed(entries, field.value), ...found].slice(0, MOST);
    chosen = Math.max(0, Math.min(chosen, shown.length - 1));
    list.replaceChildren(...shown.map((entry, at) => {
      const item = element('li', 'goto-entry');
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(at === chosen));
      item.dataset.kind = entry.kind;
      item.append(element('span', 'goto-kind quiet', entry.kindLabel), element('span', 'goto-label', entry.label));
      if (entry.detail) item.append(element('span', 'goto-detail quiet', entry.detail));
      item.addEventListener('pointermove', () => { if (chosen !== at) { chosen = at; mark(); } });
      item.addEventListener('click', event => { event.preventDefault(); go(entry); });
      return item;
    }));
    if (!shown.length) list.append(element('li', 'goto-entry quiet', field.value.trim() ? 'Nothing found' : 'Loading…'));
  };
  const mark = () => {
    [...list.children].forEach((item, at) => item.setAttribute?.('aria-selected', String(at === chosen)));
    list.children[chosen]?.scrollIntoView({ block: 'nearest' });
  };
  // Where the words typed are in the text, a moment after the last key.
  let timer = null;
  const search = () => {
    clearTimeout(timer);
    const text = field.value.trim();
    if (text.length < SEARCH_FROM || /^\d+$/.test(text)) { found = []; return; }
    timer = setTimeout(async () => {
      try {
        const result = await call('canvas.search', { text, limit: 12 });
        if (closed || field.value.trim() !== text) return;
        found = result.results.filter(hit => hit.blockId && !['heading1', 'heading2'].includes(hit.kind)).map(hit => ({
          kind: 'text', kindLabel: 'Text', label: hit.text, detail: [hit.chapterTitle, hit.page ? 'page ' + hit.page : ''].filter(Boolean).join(' · '),
          go: () => call('canvas.goto', { blockId: hit.blockId }),
        }));
        draw();
      } catch {}
    }, SEARCH_AFTER);
  };
  field.addEventListener('input', () => { chosen = 0; found = []; draw(); search(); });
  field.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (shown.length) { chosen = (chosen + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; mark(); }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (shown[chosen]) go(shown[chosen]);
    }
  });
  get('dialog-form').replaceChildren(field, list);
  dialog.addEventListener('close', () => { closed = true; clearTimeout(timer); delete dialog.dataset.view; setModal(false); }, { once: true });
  dialog.showModal();
  setModal(true);
  field.focus();
  draw();
  // The book as it is now: its chapters, the pages of the one showing, and every heading.
  (async () => {
    const [chapters, pages, outline] = await Promise.all([
      call('chapter.list', {}).catch(() => ({ chapters: [] })),
      call('page.list', {}).catch(() => []),
      call('canvas.search', { kinds: ['heading1', 'heading2'], limit: 500 }).catch(() => ({ results: [] })),
    ]);
    if (closed) return;
    const several = chapters.chapters.length > 1;
    entries = [
      ...(several ? chapters.chapters.map(chapter => ({ kind: 'chapter', kindLabel: 'Chapter', label: chapter.title || 'Chapter ' + chapter.number, detail: chapter.current ? 'showing' : '',
        go: () => call('chapter.open', { chapterId: chapter.chapterId ?? chapter.id }) })) : []),
      ...pages.map(page => ({ kind: 'page', kindLabel: 'Page ' + page.number, number: page.number, label: page.title || 'Page ' + page.number, detail: page.current ? 'showing' : '',
        go: () => call('page.show', { number: page.number }) })),
      ...outline.results.filter(hit => hit.blockId).map(hit => ({ kind: 'heading', kindLabel: hit.kind === 'heading1' ? 'Title' : 'Heading', label: hit.text,
        detail: [several ? hit.chapterTitle : '', hit.page ? 'page ' + hit.page : ''].filter(Boolean).join(' · '), go: () => call('canvas.goto', { blockId: hit.blockId }) })),
    ];
    draw();
  })();
  return true;
}
