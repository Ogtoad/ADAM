const ownsInput = 'input, textarea, select, [contenteditable="true"], .terminal-surface, .xterm, .browser-surface, iframe, #search';

export function windowOwnsKey(event, canvas, document) {
  if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return false;
  return event.target === canvas || !event.target.closest?.(ownsInput);
}
