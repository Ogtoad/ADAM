// The mounts a book may have or leave out. Fixed built-ins (the guide, the export formats, Git)
// are made when a book opens (workspace.cjs); these are the ones with a switch: each is mounted
// unless the book says to leave it out, and that is kept in the book (the document 'extensions':
// { unmounted: [mount ids] }), so it goes with the file.
//
// optional: [{ id, title, summary, extension, inputs() }]: id is the mount's (its tools are
// <id>.<port>), extension the package, inputs() what the host gives it when it is mounted.
// Unmounting disposes the mount: its tools and guide topics go, and what it wrote stays.
const { topicPort } = require('./guide/topics.cjs');
const commandPort = Object.freeze({ kind: 'request', type: 'adam.command/v1' });

function createBookMounts({ registry, doc, optional }) {
  const named = (id) => {
    const found = optional.find((item) => item.id === id);
    if (!found) throw Error('There is no extension ' + JSON.stringify(id) + ' to mount or unmount. The extensions: ' + (optional.map((item) => item.id).join(', ') || 'none') + ' (extension.list).');
    return found;
  };
  const left = () => { try { const kept = doc.read().unmounted; return Array.isArray(kept) ? kept.filter((id) => typeof id === 'string') : []; } catch { return []; } };
  const live = new Map();
  const mount = (item) => { if (!live.has(item.id)) live.set(item.id, registry.mount(item.id, item.extension, item.inputs?.() ?? {})); };
  const unmount = (item) => { const mounted = live.get(item.id); if (!mounted) return; mounted.dispose(); live.delete(item.id); };
  const describe = (item) => ({ name: item.id, package: item.extension.id, title: item.title ?? item.id, summary: item.summary ?? '', mounted: live.has(item.id),
    // (What it adds, read from its ports while it is mounted.)
    tools: registry.ports(commandPort).filter((ref) => ref.mountId === item.id).map((ref) => ref.mountId + '.' + ref.name),
    guide: registry.ports(topicPort).filter((ref) => ref.mountId === item.id).map((ref) => registry.resolve(ref, topicPort).topic) });
  for (const item of optional) if (!left().includes(item.id)) mount(item);
  return {
    list: () => optional.map(describe),
    set(id, on) {
      const item = named(id);
      if (on) mount(item); else unmount(item);
      doc.write({ unmounted: [...new Set([...left().filter((other) => other !== id), ...(on ? [] : [id])])].sort() });
      return describe(item);
    },
  };
}

function registerBookMounts({ add, mounts }) {
  const name = { type: 'string', maxLength: 64 };
  add('extension.list', {}, [], () => ({ extensions: mounts.list() }),
    'List the extensions this book may mount or leave out, each with its name, what it is for, whether it is mounted, and the tools and guide topics it adds while it is.');
  add('extension.mount', { name }, ['name'], (a) => mounts.set(a.name, true),
    'Mount an extension in this book (a name from extension.list): its tools are there to call and its guide topics to read.');
  add('extension.unmount', { name }, ['name'], (a) => mounts.set(a.name, false),
    'Unmount an extension in this book: its tools and its guide topics go. What it wrote stays on the pages as it is.');
}

module.exports = { createBookMounts, registerBookMounts };
