// Menu entries for the files and folders linked to the voice conversation's context: adding
// them through the host's picker, and seeing and removing them from the voice card's menu.
import { call, notice } from '../../ui/ui.mjs';

// What a link is called: its path within the workspace, or the last part of its path (either separator).
export const linkName = link => link.relative && link.relative !== '.' ? link.relative : link.path.split(/[\\/]/).filter(Boolean).at(-1) ?? link.path;
const name = linkName;

async function pick(kind) {
  const result = await call('context.pick', { kind });
  if (result.cancelled) return;
  const count = result.added.length + result.refreshed.length;
  notice(count === 1 ? 'Added ' + name([...result.added, ...result.refreshed][0]) + ' to the context' : 'Added ' + count + ' items to the context');
}

// The picker on most systems chooses files or folders, not both, so the entry asks which.
export const addToContext = () => ({
  label: 'Add file or directory to context',
  submenu: [
    { label: 'Files…', run: () => pick('files') },
    { label: 'Directories…', run: () => pick('directories') },
  ],
});

// What is linked now, each entry removing its link; empty when nothing is.
export async function contextSection() {
  let links = [];
  try { ({ links } = await call('context.list')); } catch { return []; }
  if (!links.length) return [];
  return [{ title: 'In context' }, ...links.map(link => ({
    label: name(link),
    hint: link.missing ? 'missing · remove' : 'remove',
    run: async () => { await call('context.remove', { link: link.id }); notice('Removed ' + name(link) + ' from the context'); },
  }))];
}
