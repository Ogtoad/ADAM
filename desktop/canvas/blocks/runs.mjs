export function sameMarks(a, b) {
  // A formula is one unit: two side by side never merge into one.
  if (a.marks?.includes('math') || b.marks?.includes('math')) return false;
  return a.link === b.link && a.color === b.color && JSON.stringify(a.marks || []) === JSON.stringify(b.marks || []);
}

export function appendRun(runs, run) {
  if (!run.text) return;
  if (!run.color) { const { color: _none, ...rest } = run; run = rest; }
  if (runs.length && sameMarks(runs.at(-1), run)) runs.at(-1).text += run.text;
  else runs.push(run);
}

export function length(runs) {
  return runs.reduce((sum, run) => sum + run.text.length, 0);
}

export function splitRuns(runs, offset) {
  let i = 0;
  const head = [];
  const tail = [];
  for (const run of runs) {
    const cut = Math.max(0, offset - i);
    appendRun(head, { ...run, text: run.text.slice(0, cut) });
    appendRun(tail, { ...run, text: run.text.slice(cut) });
    i += run.text.length;
  }
  return [head, tail];
}
