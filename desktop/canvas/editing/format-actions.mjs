export const marks = [
  { id: 'bold', label: 'Bold' },
  { id: 'italic', label: 'Italic' },
  { id: 'underline', label: 'Underline' },
];

export function formatActions({ target, editing, readRuns, changeBlock, canvas, intend }) {
  const applies = nodes => nodes.length > 0 && nodes.every(node =>
    !['image', 'math', 'table', 'code'].includes(node.dataset.kind));

  function perform(id, nodes) {
    if (!applies(nodes)) return false;
    const wasEditing = editing();
    if (!wasEditing) canvas.contentEditable = 'true';
    intend({});
    try {
      document.execCommand(id, false);
      for (const node of nodes) changeBlock(node, readRuns(node));
    } finally {
      if (!wasEditing) canvas.contentEditable = 'false';
    }
    return true;
  }

  return {
    entries(nodes, restore) {
      if (!applies(nodes)) return [];
      return marks.map(({ id, label }) => ({
        id, label, current: document.queryCommandState(id),
        run: () => { const resolved = restore(); if (resolved) perform(id, resolved); },
      }));
    },
    key(id) {
      if (!marks.some(mark => mark.id === id)) return false;
      return perform(id, target());
    },
  };
}
