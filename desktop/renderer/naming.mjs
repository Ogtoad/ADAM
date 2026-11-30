// Naming in place, with no dialog: a name on screen (the chapter selector, the book control, an
// entry of a menu) turns into a text field holding it. Enter keeps the name, Escape or leaving the
// field puts the name back as it was, and an empty name does nothing. The control is hidden while
// the field shows rather than replaced, so a render that updates it meanwhile leaves the field be.
import { element, notice } from './ui.mjs';

export const cleanName = value => String(value ?? '').replace(/\s+/g, ' ').trim();

// node: the button to name in place. submit(name) does the work; when it fails the field stays,
// with the error in the status line, so the name can be corrected.
export function nameInPlace(node, { value = '', label, placeholder = '', submit, done = () => {} }) {
  if (!node?.isConnected || node.hidden || node.dataset.naming) return null;
  const input = element('input', 'h-input naming');
  input.type = 'text';
  input.value = value;
  input.placeholder = placeholder;
  input.maxLength = 200;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', label);
  let finished = false;
  let busy = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    input.remove();
    node.style.removeProperty('display');
    delete node.dataset.naming;
    done();
  };
  input.addEventListener('keydown', async event => {
    if (event.isComposing) return;
    // The field's keys are its own: Enter and Escape reach nothing else (the page, a menu).
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(); return; }
    if (event.key !== 'Enter') { event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
    const name = cleanName(input.value);
    if (!name || busy) { if (!name) finish(); return; }
    if (name === cleanName(value)) { finish(); return; }
    busy = true;
    input.disabled = true;
    try {
      await submit(name);
      finish();
    } catch (error) {
      notice(error);
      busy = false;
      input.disabled = false;
      input.focus();
    }
  });
  input.addEventListener('blur', () => { if (!busy) setTimeout(finish); });
  node.dataset.naming = 'true';
  node.style.display = 'none';
  node.after(input);
  input.focus();
  input.select();
  return input;
}
