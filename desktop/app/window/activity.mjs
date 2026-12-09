import { button, call, commandList, element, get } from '../../ui/ui.mjs';

export function openActivity({ subscribe, setModal, runId }) {
  const dialog = get('dialog');
  if (dialog.open) return dialog.dataset.view === 'activity';
  if (document.querySelector('dialog[open]')) return false;
  dialog.dataset.view = 'activity';
  const list = element('ul', 'activity-list');
  const log = element('pre', 'output');
  let selection = null;
  const readLog = async id => {
    selection = id;
    try {
      const result = await call('agent.logs', { runId: id });
      if (selection === id) log.textContent = result.entries.map(entry => entry.text).join('\n');
    } catch (error) {
      if (selection === id) log.textContent = error.message;
    }
  };
  get('dialog-form').replaceChildren(element('h2', 'h-title', 'Activity'), list, log,
    commandList('actions', button('Close', () => dialog.close())));
  const stop = subscribe('workspace.processes', ({ entries, error }) => {
    list.replaceChildren();
    for (const row of entries) {
      const item = element('li');
      const label = row.label || row.id;
      if (row.runId || row.kind === 'subagent') item.append(button(label, () => readLog(row.runId || row.id)));
      else item.append(document.createTextNode(label));
      const details = [row.runState, row.activity, row.cleanup].filter(Boolean);
      if (details.length) item.append(document.createTextNode(' · ' + details.join(' · ')));
      list.append(item);
    }
    if (!entries.length) list.append(element('li', 'quiet', error?.message || 'No activity'));
  });
  dialog.addEventListener('close', () => { selection = null; delete dialog.dataset.view; stop(); setModal(false); }, { once: true });
  if (runId) readLog(runId);
  dialog.showModal();
  setModal(true);
  return true;
}
