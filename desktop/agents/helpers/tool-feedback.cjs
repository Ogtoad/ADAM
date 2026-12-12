// What every tool call answers an agent with: how it went, before anything else.
//   outcome 'done'               it was done as asked.
//   outcome 'done_with_changes'  it was done, but not exactly as asked: changes says what differs
//                                (a tool gives them as `changes`, a list of sentences) and what is
//                                left for the agent to put right (doesNotFit).
//   outcome 'failed'             nothing was done: because says why, and what would work.
// A tool that reads answers 'done' with what it read.
'use strict';

const plain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// What a tool's own result already says about not being done exactly as asked, read as changes:
// a result cut short, something skipped, dropped, missing or refused, a wait that timed out,
// nothing changed because it was so already. (Each as the tool names it, at the top of its result.)
const some = (value) => (Array.isArray(value) ? value.length > 0 : typeof value === 'number' ? value > 0 : typeof value === 'string' ? value.length > 0 : value === true);
const told = (value) => (typeof value === 'string' ? value : Array.isArray(value) ? value.length + ' (' + JSON.stringify(value).slice(0, 300) + ')' : typeof value === 'number' ? String(value) : '');
const SIGNS = [
  ['truncated', (r) => 'The result is cut short: not everything is in it.' + (typeof r.note === 'string' ? ' ' + r.note : '')],
  ['cut', (r) => 'The result is cut short' + (told(r.cut) ? ': ' + told(r.cut) : '') + '.'],
  ['more', (r) => 'There is more than is given here: ' + told(r.more) + ' left out.'],
  ['skipped', (r) => 'Some of it was skipped: ' + (told(r.skipped) || 'see skipped') + '.'],
  ['dropped', (r) => 'Some of it was dropped: ' + (told(r.dropped) || 'see dropped') + '.'],
  ['missing', (r) => 'Some of what was asked for was not found: ' + (told(r.missing) || 'see missing') + '.'],
  ['refused', (r) => 'Some of it was refused: ' + (told(r.refused) || 'see refused') + '.'],
  // (A result too long to give at once: results.cjs keeps the whole of it.)
  ['partial', (r) => (r.resultId ? 'Only the beginning of the result is here; the whole is kept as ' + r.resultId + ' (result.read, result.search).' : 'It was done in part' + (told(r.partial) ? ': ' + told(r.partial) : '') + '.')],
  ['timedOut', () => 'The wait ended before anything came: nothing was received.'],
  ['warning', (r) => told(r.warning) || 'See warning.'],
  ['notEnded', (r) => told(r.notEnded)],
  ['unchanged', () => 'Nothing was changed: it was so already.'],
  ['already', () => 'Nothing new was made: it was there already.'],
];
function signs(result) {
  // (dropped as a name is what a tool was asked to drop; as a count or a list, what was lost.)
  const lines = SIGNS.filter(([key]) => some(result[key]) && !(key === 'dropped' && typeof result[key] === 'string')).map(([, say]) => say(result));
  if (result.created === false) lines.push('Nothing new was made: the existing one was returned.' + (typeof result.note === 'string' ? ' ' + result.note : ''));
  if (result.revoked === true) lines.push('The wait ended: access to what was waited on was taken away.');
  if (result.told === false) lines.push('The voice did not take it in time: it was not told. Try again, or leave it.');
  if (result.passed === false) lines.push('It was not recorded: no turn of yours was waiting for it.');
  return lines;
}
// One line for something a tool held to a limit: what was asked, what was used, and why.
const held = (name, asked, used, why) => (asked !== undefined && asked !== used ? [name + ' was asked as ' + JSON.stringify(asked) + ' and is ' + JSON.stringify(used) + ': ' + why + '.'] : []);

function answered(result) {
  if (!plain(result)) return { outcome: 'done', result: result ?? null };
  if (typeof result.outcome === 'string') return result;
  const { changes, ...rest } = result;
  const list = [...(Array.isArray(changes) ? changes.filter((item) => typeof item === 'string' && item) : []), ...(rest.doesNotFit?.do ? [rest.doesNotFit.do] : []), ...signs(rest)];
  return list.length ? { outcome: 'done_with_changes', changes: list, ...rest } : { outcome: 'done', ...rest };
}
const failure = (tool, error) => ({ outcome: 'failed', tool, because: String(error?.message ?? error) });
const failed = (tool, error) => JSON.stringify(failure(tool, error));

module.exports = { answered, failed, failure, held };
