export const get = id => document.getElementById(id);
export const call = (name, args = {}) => window.adam.call(name, args);
export const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
// Button rows are <menu> lists: <menu class><li><button/></li>…</menu>
export const listItem = (...nodes) => { const li = element('li'); li.append(...nodes); return li; };
// The button role a row gives its buttons (DESIGN.md, components): rows of actions are filled
// buttons, rows of tools are quiet ones; the main action (type submit, or .primary) is primary.
const FILLED_ROWS = ['run-actions', 'decision-actions', 'shell-approval', 'widget-actions', 'settings-actions', 'model-actions'];
const QUIET_ROWS = ['actions', 'panel-tools', 'panel-actions'];
export function buttonRole(node, row) {
  if (node.tagName !== 'BUTTON' || /\bh-button/.test(node.className)) return node;
  const kinds = row.split(/\s+/);
  if (node.type === 'submit' || node.classList.contains('primary')) node.classList.add('h-button-primary');
  else if (kinds.some(kind => FILLED_ROWS.includes(kind))) node.classList.add('h-button');
  else if (kinds.some(kind => QUIET_ROWS.includes(kind))) node.classList.add('h-button-quiet');
  return node;
}
export function commandList(className, ...buttons) {
  const list = element('menu', className);
  list.append(...buttons.filter(Boolean).map(node => listItem(buttonRole(node, className))));
  return list;
}
export function button(label, action, className) {
  const node = element('button', className, label);
  node.type = 'button';
  node.onclick = action;
  return node;
}
// Copying from a menu goes the same way the keyboard shortcut does: the browser's own copy
// command for a selection, and the host's clipboard for a given piece of text. Neither depends
// on the page being granted clipboard access.
export async function copyText(text) {
  const value = String(text ?? '');
  if (window.frame?.copy) { await window.frame.copy(value); return; }
  const holder = element('textarea');
  holder.value = value;
  holder.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  document.body.append(holder);
  const selection = getSelection();
  const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index)) : [];
  holder.select();
  const copied = document.execCommand('copy');
  holder.remove();
  selection?.removeAllRanges();
  for (const range of ranges) selection.addRange(range);
  if (!copied) await navigator.clipboard.writeText(value);
}
// The current selection, exactly as Ctrl+C would copy it (formatting included).
export async function copySelection() {
  if (document.execCommand('copy')) return;
  await copyText(getSelection()?.toString() ?? '');
}
let noticeTimer;
export function notice(value, timeout = 6500) {
  clearTimeout(noticeTimer);
  const status = get('message');
  status.textContent = value instanceof Error ? value.message : String(value ?? '');
  if (timeout) noticeTimer = setTimeout(() => { status.textContent = ''; }, timeout);
}
export function form(title, fields, action, onVisibility = () => {}, submitLabel = 'Open') {
  const dialog = get('dialog');
  if (dialog.open) return;
  const body = get('dialog-form');
  body.replaceChildren(element('h2', 'h-title', title));
  const controls = {};
  for (const field of fields) {
    const label = element('label', 'h-field', field.label);
    const input = element(field.options ? 'select' : field.multiline ? 'textarea' : 'input', field.options ? 'h-select' : field.multiline ? 'h-textarea' : 'h-input');
    input.autocomplete = 'off';
    input.required = field.required !== false;
    if (field.options) for (const option of field.options) {
      const node = element('option', '', option.label);
      node.value = option.id;
      input.append(node);
    }
    else if (!field.multiline) input.type = field.type || 'text';
    if (field.value !== undefined) input.value = field.value;
    controls[field.key] = input;
    label.append(input);
    body.append(label);
  }
  const error = element('p', 'error quiet h-field-error h-bad');
  const submit = button(submitLabel);
  submit.type = 'submit';
  body.append(error, commandList('actions', button('Cancel', () => dialog.close()), submit));
  body.onsubmit = async event => {
    event.preventDefault();
    submit.disabled = true;
    error.textContent = '';
    try {
      await action(Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.value])));
      dialog.close();
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
    }
  };
  dialog.addEventListener('close', () => onVisibility(false), { once: true });
  dialog.showModal();
  onVisibility(true);
}

// A design token's value as the page has it now (tokens.css, the theme), for things CSS does not
// reach: canvases and terminals.
export const tokenValue = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// A value that actually changed (DESIGN.md: is-recently-updated): marked once, when it is first
// on screen, for as long as the theme's highlight lasts (--motion-updated); then it is as before.
// Rendering the same value again marks nothing; only callers that saw a change call this.
const flash = node => {
  node.classList.remove('is-recently-updated');
  void node.offsetWidth;   // restart the highlight if it is still running
  node.classList.add('is-recently-updated');
  const ms = Number.parseFloat(tokenValue('--motion-updated')) * (/ms$/.test(tokenValue('--motion-updated')) ? 1 : 1000) || 1600;
  clearTimeout(node.updatedTimer);
  node.updatedTimer = setTimeout(() => node.classList.remove('is-recently-updated'), ms);
};
const firstSeen = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver(entries => { for (const entry of entries) if (entry.isIntersecting) { firstSeen.unobserve(entry.target); flash(entry.target); } })
  : null;
export function markUpdated(node) {
  if (!node) return;
  if (firstSeen) firstSeen.observe(node);
  else flash(node);
}
