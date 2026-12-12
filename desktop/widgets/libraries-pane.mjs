// Settings, Widgets: the external libraries scripted widgets may load. A library is code the
// user chooses to trust, so this is where it is added, approved when an agent asks for it, and
// removed.
import { askFirst, button, call, commandList, element } from '../ui/ui.mjs';

function field(text, placeholder, hint) {
  const label = element('label', 'setting h-field', text);
  const input = element(hint === 'multi' ? 'textarea' : 'input', hint === 'multi' ? 'h-textarea' : 'h-input');
  if (input.tagName === 'INPUT') { input.type = 'text'; input.autocomplete = 'off'; }
  input.placeholder = placeholder;
  label.append(input);
  if (hint && hint !== 'multi') label.append(element('span', 'quiet setting-hint', hint));
  return { label, input };
}
const failed = text => { const node = element('p', 'result', text); node.dataset.ok = 'false'; return node; };
const size = bytes => bytes < 1024 ? bytes + ' bytes' : bytes < 1048576 ? Math.round(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';

export async function librariesPane() {
  const node = element('div', 'settings-pane');
  const status = element('p', 'error quiet h-notice h-bad');
  const guard = fn => async () => { status.textContent = ''; try { await fn(); await load(); } catch (err) { status.textContent = err.message; } };
  async function load() {
    const { libraries, requests } = await call('library.list');
    const group = element('section', 'settings-group');
    group.append(element('h3', '', 'Widget libraries'),
      element('p', 'quiet settings-note', 'Code that scripted widgets may load to draw charts, graphs and diagrams. Each is fetched once, kept with its hash and served to widgets from Adam; a widget names the exact version it uses.'));
    for (const request of requests) {
      const card = element('article', 'entry');
      const head = element('header');
      head.append(element('h4', '', request.library), element('span', 'entry-state', 'Asked for by ' + request.requestedBy));
      card.append(head, ...(request.reason ? [element('p', 'quiet', request.reason)] : []),
        ...request.sources.map(source => element('p', 'quiet row-detail', source)),
        ...(request.lastError ? [failed(request.lastError)] : []),
        commandList('settings-actions',
          button('Approve', guard(() => call('library.approve', { library: request.library }))),
          button('Decline', guard(() => call('library.decline', { library: request.library })))));
      group.append(card);
    }
    for (const library of libraries) {
      const card = element('article', 'entry');
      const head = element('header');
      const state = element('span', 'entry-state', 'Installed');
      state.dataset.ready = 'true';
      head.append(element('h4', '', library.library), state);
      const files = element('details', 'disclosure h-disclosure');
      const rows = element('ul', 'rows');
      for (const file of library.files) {
        const line = element('li', 'row');
        line.dataset.allowed = 'true';
        line.append(element('span', 'row-name', file.format), element('span', 'quiet', size(file.size)),
          element('span', 'quiet row-detail', file.source + ' · ' + file.integrity));
        rows.append(line);
      }
      files.append(element('summary', 'quiet', library.files.length + (library.files.length === 1 ? ' file' : ' files') + ' · added by ' + library.addedBy + ' · ' + new Date(library.addedAt).toLocaleDateString()), rows);
      card.append(head, files, commandList('settings-actions', askFirst('Remove', 'Remove ' + library.library + '? Widgets that load it stop working', guard(() => call('library.remove', { library: library.library })))));
      group.append(card);
    }
    if (!libraries.length && !requests.length) group.append(element('p', 'quiet h-empty', 'None yet. Add one here, or ask the assistant for a chart or diagram and approve the library it asks for.'));
    const name = field('Name', 'uplot');
    const version = field('Version', '1.6.31', 'Exact; no ranges.');
    const sources = field('Files', 'One URL or absolute path per line: the single-file build and any stylesheet', 'multi');
    const pair = element('div', 'settings-pair');
    pair.append(name.label, version.label);
    const adder = element('details', 'disclosure h-disclosure');
    adder.append(element('summary', 'quiet', 'Add a library'), pair, sources.label, commandList('settings-actions', button('Add', guard(() =>
      call('library.install', { name: name.input.value.trim(), version: version.input.value.trim(), sources: sources.input.value.split('\n').map(line => line.trim()).filter(Boolean) })))));
    group.append(adder);
    node.replaceChildren(group, status);
  }
  await load();
  return { node, live: true };
}
