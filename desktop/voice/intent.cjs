const PRESENTATION = [
  /^(?:show|open)(?: me)? (?:the )?processes(?: panel)?$/i,
  /^(?:highlight|select|show) (?:the )?(?:block|paragraph) \d+$/i,
  /^(?:search|find|retrieve) recent changes(?: for .+)?$/i,
  /^(?:(?:what is|what's|show|check) )?(?:the )?(?:handoff|worker) status$/i,
];
const REQUEST_PREFIX =
  /^(?:please[, ]+|(?:can|could|would|will) you\s+|(?:i need|i want|i'd like) you to\s+)+/i;
const REQUEST_WORKER = /^(?:have|ask|get) (?:a|the) (?:worker|agent|text orchestrator)(?: to)?\s+/i;
const WORKER_RESPONSE = /^(?:explain|answer|tell me|describe|say|find|compare)\s+(?<object>.+)$/i;
const DELIVERABLE =
  /^(?:write|draft|compose|create|prepare|produce|generate|build|implement|compile|summarize|research|investigate|review|audit|fix|refactor|test|run|update|edit|translate)\s+(?<object>.+)$/is;
const BARE_REFERENCE =
  /^(?:it|that|this|the same thing|(?:this|that|the last|the previous) (?:task|request|assignment)|something|anything)(?: (?:again|now|please))*$/i;
const DELEGATE = /^(?:delegate|hand (?:this )?off|dispatch|assign)\b/i;
const CANCEL =
  /^(?:(?:please|now)[, ]+)*(?:never[ -]?mind|forget (?:it|that|the (?:task|request|assignment))|scratch that|(?:don't|do not) (?:do (?:that|it)|delegate|dispatch|start|run|write|draft|make|build|continue|send)\b.*|(?:cancel|stop|abort)(?: (?:it|that|this|(?:the|my|that|this|last|previous|current) (?:task|request|assignment|handoff|job|work)|working on (?:that|it)))?(?: now| please)?)$/i;
const CORRECTION =
  /(?:^|[.!?;,:—]\s*)(?<cue>actually|(?:no[, ]+)?(?:wait|hold on|scratch that|correction)|no,|instead)(?=\s|[,.:!?]|$)[,.:!?]?\s*/gi;
const REPORTED_SPEECH =
  /\b(?:says?|saying|words?|phrase|called|named|titled|quoted|including|ending with)\s*$/i;
const SPOKEN_RETRACTION =
  /\s+(?<cue>never[ -]?mind|scratch that|cancel that|forget it)(?:[.!?]+)?$/i;
const INLINE_CANCEL =
  /[.!?;,:—]\s*(?<cue>never[ -]?mind|forget (?:it|that)|(?:please\s+)?(?:cancel|stop|abort)\b|(?:actually[, ]+)?(?:don't|do not)\b)/gi;

// Preserve offsets while ignoring speech quoted as examples or as deliverable content.
function outsideQuotes(text) {
  return text.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']+'(?!\w)/g, (quote) =>
    'x'.repeat(quote.length),
  );
}

function clean(text) {
  return text.trim().replace(/[.!?]+$/, '');
}

function explicitRequest(text, delegated = false) {
  const command = clean(text.replace(/[‘’]/g, "'").replace(REQUEST_PREFIX, ''));
  const worker = REQUEST_WORKER.test(command);
  const request = command.replace(REQUEST_WORKER, '');
  if (!worker && !delegated && PRESENTATION.some((pattern) => pattern.test(request)))
    return 'presentation';

  if (
    /(?:^|[,.;:]\s*|\s)\b(?:if|unless|after)\s+(?:i|we)\s+(?:say|ask|tell|confirm|approve|decide|check)\b/i.test(
      outsideQuotes(request),
    )
  )
    return 'conversation';

  const deliverable = request.match(DELIVERABLE)?.groups.object;
  if (deliverable && !BARE_REFERENCE.test(deliverable)) return 'work';
  const workerResponse = (worker || delegated) && request.match(WORKER_RESPONSE)?.groups.object;
  if (workerResponse && !BARE_REFERENCE.test(workerResponse)) return 'work';
  if (DELEGATE.test(request)) {
    const clauses = request.split(
      /[:;.!?]\s+|\b(?:to )?(?:a|the) (?:worker|agent|text orchestrator)(?: to)?\s+/i,
    );
    const assignment = clauses.slice(1).some((clause) => explicitRequest(clause, true) === 'work');
    if (assignment) return 'work';
    if (
      /^(?:delegate|assign|dispatch)\s+(?:the (?:task|work) of )?(?:writing|drafting|reviewing|researching|summarizing|fixing|implementing)\s+\S/i.test(
        request,
      )
    )
      return 'work';
  }
  return 'conversation';
}

function classify(value) {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  const normalized = text.replace(/[‘’]/g, "'");
  const plain = outsideQuotes(normalized);
  if (!plain || /^[“"'‘]/.test(text) || /^(?:if|suppose|imagine|hypothetically)\b/i.test(plain))
    return { kind: 'conversation', text };

  const command = clean(normalized.replace(REQUEST_PREFIX, ''));
  if (CANCEL.test(command)) return { kind: 'cancel', text };

  function priorWork(position) {
    const before = clean(normalized.slice(0, position));
    return !REPORTED_SPEECH.test(before) && explicitRequest(before) === 'work';
  }

  // Embedded cues need a preceding assignment. Question and quotation
  // contexts can mention correction words without authorizing a new request.
  for (const match of plain.matchAll(INLINE_CANCEL)) {
    const suffix = clean(normalized.slice(match.index + match[0].length - match.groups.cue.length));
    if (priorWork(match.index) && CANCEL.test(suffix.split(/[.!?;]\s+/, 1)[0]))
      return { kind: 'cancel', text };
  }
  const spoken = plain.match(SPOKEN_RETRACTION);
  if (spoken && priorWork(spoken.index)) return { kind: 'cancel', text };

  let correction;
  for (const cue of plain.matchAll(CORRECTION)) {
    if (!correction) {
      if (cue.index === 0 || priorWork(cue.index)) correction = cue;
      continue;
    }
    const preceding = clean(plain.slice(correction.index + correction[0].length, cue.index));
    if (!preceding || explicitRequest(preceding) === 'work') correction = cue;
  }
  if (correction) {
    const cue = correction;
    const revised = text.slice(cue.index + cue[0].length).replace(/^instead[, ]+/i, '');
    if (
      CANCEL.test(clean(revised.replace(/[‘’]/g, "'"))) ||
      (!revised && /^scratch that$/i.test(cue.groups.cue))
    )
      return { kind: 'cancel', text };
    if (explicitRequest(revised) === 'work') return { kind: 'replace', text: revised };
    if (
      cue.index > 0 ||
      !/^actually$/i.test(cue.groups.cue) ||
      /^(?:i meant|make (?:it|that)|use)\b/i.test(revised)
    )
      return { kind: 'hold', text };
    return { kind: 'conversation', text };
  }

  const kind = explicitRequest(text);
  if (kind === 'presentation') {
    return { kind, text: command.replace(/^what's\b/i, 'what is') };
  }
  return { kind, text };
}

module.exports = { classify };
