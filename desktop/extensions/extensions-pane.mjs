// Settings, Extensions: the extensions this book may mount or leave out (book-mounts.cjs). Each has
// a switch: on, its tools are there for agents and its topic is in the guide; off, they are not,
// and what it wrote stays on the pages. The choice is kept in the book.
import { call, element } from '../ui/ui.mjs';

export async function extensionsPane() {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  async function load() {
    const { extensions } = await call('extension.list');
    const group = element('section', 'settings-group');
    group.append(element('h3', '', 'In this book'),
      element('p', 'quiet settings-note', 'Parts of Adam that this book has or leaves out. One that is on gives agents its tools; turned off, its tools go and what it made stays on the pages. The choice is kept in the book.'));
    for (const extension of extensions) {
      const card = element('article', 'entry');
      card.dataset.extension = extension.name;
      const head = element('header');
      const label = element('label', 'setting-check');
      const input = element('input');
      input.type = 'checkbox';
      input.checked = extension.mounted;
      label.append(input, element('span', '', extension.title));
      const state = element('span', 'entry-state', extension.mounted ? 'On' : 'Off');
      if (extension.mounted) state.dataset.ready = 'true';
      head.append(label, state);
      input.addEventListener('change', async () => {
        status.textContent = '';
        input.disabled = true;
        try { await call(input.checked ? 'extension.mount' : 'extension.unmount', { name: extension.name }); }
        catch (error) { status.textContent = error.message; }
        await load();
      });
      card.append(head, element('p', 'quiet', extension.summary),
        element('p', 'quiet row-detail', extension.mounted ? 'Tools: ' + extension.tools.join(', ') + (extension.guide.length ? ' · Guide: ' + extension.guide.join(', ') : '') : 'Its tools and guide topics are there when it is on.'));
      group.append(card);
    }
    if (!extensions.length) group.append(element('p', 'quiet h-empty', 'None.'));
    node.replaceChildren(group, status);
  }
  await load();
  return { node, live: true };
}
