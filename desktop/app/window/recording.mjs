import { webAddress } from '../../browser/address.mjs';
import { button, call, element, formFocusOrigin, get, notice } from '../../ui/ui.mjs';

export function recordingOverlay({ onVisibility }) {
  const dialog = element('dialog', 'recording-overlay');
  dialog.id = 'recording-overlay';
  const heading = element('h2', 'h-title');
  heading.id = 'recording-title';
  dialog.setAttribute('aria-labelledby', heading.id);

  const controls = element('form', 'browser-controls');
  const address = element('input', 'browser-address h-input');
  address.setAttribute('aria-label', 'Browser address');
  const go = button('Go');
  go.type = 'submit';
  controls.append(address, go);

  const status = element('p', 'browser-recording');
  status.setAttribute('role', 'status');
  const message = element('p', 'browser-notice');
  message.hidden = true;
  const surface = element('div', 'recording-surface');
  const stop = button('Stop', finish);
  const keep = element('input');
  keep.type = 'checkbox';
  const keepLabel = element('label', '', 'Keep browser on the page ');
  keepLabel.append(keep);
  const actions = element('div', 'recording-actions');
  actions.append(keepLabel, stop);
  dialog.append(heading, controls, status, message, surface, actions);
  document.body.append(dialog);

  let recording;
  let previousFocus;

  let lastBounds;
  let stopping = false;

  function layout() {
    if (!recording || !dialog.open) return;
    const rect = surface.getBoundingClientRect();
    const bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    const next = JSON.stringify(bounds);
    if (next === lastBounds) return;
    lastBounds = next;
    call('browser.recordingBounds', { sessionId: recording.sessionId, bounds }).catch(notice);
  }
  new ResizeObserver(layout).observe(surface);
  window.addEventListener('resize', layout);

  function close() {
    if (!dialog.open) return;
    dialog.close();
    recording = undefined;
    lastBounds = undefined;
    onVisibility();
    if (previousFocus?.isConnected && !previousFocus.closest('dialog:not([open])'))
      previousFocus.focus({ preventScroll: true });
    else get('book')?.focus({ preventScroll: true });
    previousFocus = undefined;
  }

  function show(next) {
    if (!dialog.open) {
      const previousDialog = document.activeElement?.closest('dialog') ?? document.querySelector('#dialog[open]');
      previousFocus = previousDialog ? formFocusOrigin(previousDialog) : document.activeElement;
      recording = next;
      stopping = false;
      stop.disabled = false;
      keep.checked = false;
      keepLabel.hidden = !next.temporary;
      message.hidden = true;
      address.value = next.url ?? '';
      heading.textContent = 'Recording “' + next.name + '”';
      dialog.showModal();
      onVisibility();
      stop.focus();
      requestAnimationFrame(layout);
    }
    recording = next;
    status.textContent = next.requests + (next.requests === 1 ? ' request recorded' : ' requests recorded');
  }

  async function finish() {
    if (!recording || stopping) return;
    stopping = true;
    stop.disabled = true;
    try {
      const result = await call('browser.stopRecording', { recording: recording.recordingId, ...(keep.checked && { keep: true }) });
      close();
      notice(result.note ?? ('Recorded “' + result.name + '”: ' + result.requests + ' requests, ' + result.apiCalls + ' API calls'), 8000);
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    } finally {
      stopping = false;
      stop.disabled = false;
    }
  }

  controls.onsubmit = async event => {
    event.preventDefault();
    if (!recording) return;
    try {
      const result = await call('browser.recordingNavigate', { sessionId: recording.sessionId, url: webAddress(address.value) });
      address.value = result.url;
      if (result.failed) throw Error(result.failed);
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    }
  };
  dialog.addEventListener('cancel', event => { event.preventDefault(); finish(); });

  return {
    get open() { return dialog.open; },
    close,
    event({ type, payload }) {
      if (type === 'browser.recording.changed') {
        if (payload.recording?.status === 'recording') show(payload.recording);
        else if (payload.sessionId === recording?.sessionId) close();
      } else if (recording && payload?.sessionId === recording.sessionId) {
        if (type === 'browser.login.saved')
          message.textContent = (payload.updated ? 'Updated saved login “' : 'Saved login “') + payload.name + '” for ' + payload.site;
        else if (type === 'browser.login.skipped')
          message.textContent = 'Sign-in on ' + payload.site + ' not saved: ' + payload.reason;
        else return;
        message.hidden = false;
      }
    },
  };
}
