// Large tool results. A result too long to hand a model whole is not cut: it is kept whole in the
// book (a kept file, librorum-file.cjs) and the caller gets a handle: where it is, how big, its
// beginning, and how to look inside. result.search greps it and result.read reads a range of it,
// both served from the book; an agent with a shell can use the file directly, because the result
// is also materialised as a real file in the book's runtime folder when it is kept (gone when the
// book closes; result.read still answers from the book). Text is kept as it is and anything else
// as indented JSON, so both are line-oriented.
const { randomUUID } = require('node:crypto');
const { folderFiles } = require('../../books/librorum-file.cjs');

const ID = /^res-[0-9a-f]{8}$/;

// files: the kept-file store to use (the book's, under results/); without one, the folder dir.
function createResults({ dir, files = folderFiles(dir), ownership, keep = 60, maxAgeMs = 24 * 3_600_000, preview = 4000 }) {
  let owners = {};
  if (ownership) {
    try { owners = ownership.read() ?? {}; } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const nameOf = (resultId) => resultId + (files.exists(resultId + '.txt') ? '.txt' : '.json');
  const prune = () => {
    const kept = files.list('').map((item) => ({ name: item.path, at: Date.parse(item.modified) })).sort((a, b) => b.at - a.at);
    for (const [index, item] of kept.entries()) {
      if (index >= keep || Date.now() - item.at > maxAgeMs) {
        files.remove(item.name);
        delete owners[item.name.split('.')[0]];
      }
    }
  };
  prune();
  const load = (resultId) => {
    if (!ID.test(String(resultId))) throw Error('Unknown result ' + resultId + '. A resultId looks like res-1a2b3c4d.');
    try { return files.read(nameOf(resultId)).toString('utf8'); }
    catch { throw Error('Unknown result ' + resultId + '. Results are kept for a day; run the tool again.'); }
  };

  // The value itself when it is small; otherwise a handle to where the whole of it is kept.
  function hold(value, { threshold = 60000, tool, owner } = {}) {
    const compact = typeof value === 'string' ? value : JSON.stringify(value ?? null);
    if (compact.length <= threshold) return value;
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 1);
    const resultId = 'res-' + randomUUID().slice(0, 8);
    const name = resultId + (typeof value === 'string' ? '.txt' : '.json');
    files.write(name, text);
    const file = files.materialise(name);
    if (owner) owners[resultId] = owner;
    prune();
    ownership?.write(owners);
    const part = text.slice(0, Math.min(preview, threshold));
    return {
      partial: true, resultId, ...(tool ? { tool } : {}), file, format: typeof value === 'string' ? 'text' : 'json',
      totalChars: text.length, totalLines: text.split('\n').length, part, next: part.length,
      note: 'This result is ' + text.length.toLocaleString('en-US') + ' characters, too long to hand over at once, so it was kept whole in the book and in the file above. part is only its beginning, not a complete document. ' +
        'Find what you need with result.search (resultId and a pattern), read a range with result.read (resultId with fromLine and lines, or offset), or open the file yourself if you have a shell. Or ask the tool for less.',
    };
  }

  // offset: a range by characters, as before. fromLine and lines: a range by lines.
  function read({ resultId, offset, fromLine, lines = 200, chars = 10000 }) {
    const text = load(resultId);
    if (fromLine !== undefined) {
      const all = text.split('\n');
      const from = Math.max(1, Math.min(fromLine, all.length));
      const count = Math.max(1, Math.min(lines, 2000));
      let part = all.slice(from - 1, from - 1 + count).join('\n');
      const cut = part.length > 40000;
      if (cut) part = part.slice(0, 40000);
      const last = from + count - 1;
      return { resultId, totalLines: all.length, fromLine: from, part, ...(cut ? { cut: 'These lines are longer than 40,000 characters; read by offset instead.' } : {}), nextLine: !cut && last < all.length ? last + 1 : null };
    }
    const from = Math.max(0, Math.min(offset ?? 0, text.length));
    const part = text.slice(from, from + Math.max(1, Math.min(chars, 40000)));
    return { resultId, totalChars: text.length, offset: from, part, next: from + part.length < text.length ? from + part.length : null };
  }

  // grep: lines that match, each with its line number and a little of what surrounds it.
  function search({ resultId, pattern, regex = false, ignoreCase = true, context = 0, limit = 50 }) {
    const text = load(resultId);
    let matcher;
    try { matcher = new RegExp(regex ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ignoreCase ? 'i' : ''); }
    catch (error) { throw Error('result.search: the pattern is not a valid regular expression: ' + error.message); }
    const all = text.split('\n');
    const around = Math.max(0, Math.min(context, 10));
    const most = Math.max(1, Math.min(limit, 200));
    // A matching line can itself be enormous (one long string): show the part around the match.
    const show = (line, at = 0) => line.length <= 400 ? line : (at > 150 ? '…' : '') + line.slice(Math.max(0, at - 150), at + 250) + (at + 250 < line.length ? '…' : '');
    const matches = [];
    let total = 0;
    all.forEach((line, index) => {
      const found = matcher.exec(line);
      if (!found) return;
      total++;
      if (matches.length >= most) return;
      matches.push({ line: index + 1, text: show(line, found.index),
        ...(around ? { before: all.slice(Math.max(0, index - around), index).map((l) => show(l)), after: all.slice(index + 1, index + 1 + around).map((l) => show(l)) } : {}) });
    });
    return { resultId, pattern, totalLines: all.length, matchingLines: total, matches, ...(total > matches.length ? { note: 'Showing the first ' + matches.length + ' of ' + total + ' matching lines; narrow the pattern or raise limit.' } : {}) };
  }

  function mayFind(id, caller) {
    return caller.window || owners[id] === (caller.kind === 'worker' ? caller.runId : caller.kind === 'voice' ? 'voice' : null);
  }
  function* searchable(caller) {
    prune();
    for (const file of files.list('')) {
      const id = file.path.replace(/\.(txt|json)$/, '');
      if (ID.test(id) && mayFind(id, caller)) yield { id, text: load(id) };
    }
  }
  return { hold, read, search, searchable, mayFind };
}

function registerResults({ add, results }) {
  const str = { type: 'string' };
  const int = { type: 'integer' };
  add('result.read', { resultId: str, offset: int, fromLine: int, lines: int }, ['resultId'], (a) => results.read(a),
    'Read part of a result that was too long to return at once. By lines: fromLine and lines (default 200), continuing from nextLine. By characters: offset, continuing from next. next or nextLine is null at the end.');
  add('result.search', { resultId: str, pattern: { type: 'string', maxLength: 500 }, regex: { type: 'boolean' }, ignoreCase: { type: 'boolean' }, context: int, limit: int }, ['resultId', 'pattern'], (a) => results.search(a),
    'Search inside a result that was too long to return at once, like grep: the lines containing pattern (plain text unless regex is true), each with its line number, and context lines before and after if asked. Then read around a hit with result.read fromLine.');
}

module.exports = { createResults, registerResults };
