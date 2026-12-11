import { webAddress } from '../../browser/address.mjs';
import { button, call, element, formFocusOrigin, get, notice } from '../../ui/ui.mjs';

// The browser over the window: the one a recording is shown in, and the one the page menu's
// Browser… opens (which records from the start). It has tabs, each a browser session of its own,
// and everything every tab sends and receives goes into the one recording (browser.cjs openTab).
export function recordingOverlay({ onVisibility }) {
  const dialog = element('dialog', 'recording-overlay');
  dialog.id = 'recording-overlay';
  const heading = element('h2', 'h-title');
  heading.id = 'recording-title';
  dialog.setAttribute('aria-labelledby', heading.id);

  // The tabs, and + for a new one: the address typed next opens in it.
  const strip = element('div', 'browser-tabs');
  strip.setAttribute('role', 'tablist');
  strip.setAttribute('aria-label', 'Browser tabs');
  const add = button('+', () => { adding = true; address.value = ''; address.placeholder = 'Address for the new tab'; address.focus(); });
  add.className = 'browser-tab-new';
  add.title = 'New tab';
  add.setAttribute('aria-label', 'New tab');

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
  const stop = button('Stop', () => finish());
  stop.title = 'Stop recording and close the browser; the recording is kept';
  const discard = button('Discard', () => finish({ discard: true }));
  discard.className = 'browser-discard';
  discard.title = 'Close the browser and throw the recording away';
  const keep = element('input');
  keep.type = 'checkbox';
  const keepLabel = element('label', '', 'Keep browser on the page ');
  keepLabel.append(keep);
  const actions = element('div', 'recording-actions');
  actions.append(keepLabel, discard, stop);
  dialog.append(heading, strip, controls, status, message, surface, actions);
  document.body.append(dialog);

  let recording;
  let previousFocus;
  let adding = false;

  let lastBounds;
  let stopping = false;

  function layout(force = false) {
    if (!recording || !dialog.open) return;
    const rect = surface.getBoundingClientRect();
    const bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    const next = JSON.stringify(bounds) + recording.sessionId;
    if (next === lastBounds && !force) return;
    lastBounds = next;
    call('browser.recordingBounds', { sessionId: recording.sessionId, bounds }).catch(notice);
  }
  new ResizeObserver(() => layout()).observe(surface);
  window.addEventListener('resize', () => layout());

  function close() {
    if (!dialog.open) return;
    dialog.close();
    recording = undefined;
    lastBounds = undefined;
    adding = false;
    onVisibility();
    if (previousFocus?.isConnected && !previousFocus.closest('dialog:not([open])'))
      previousFocus.focus({ preventScroll: true });
    else get('book')?.focus({ preventScroll: true });
    previousFocus = undefined;
  }

  const label = tab => { if (tab.title) return tab.title; try { return new URL(tab.url).host || tab.url; } catch { return tab.url || 'New tab'; } };
  function drawTabs(next) {
    const tabs = next.tabs ?? [{ sessionId: next.sessionId, url: next.url, title: '', current: true }];
    strip.replaceChildren(...tabs.map(tab => {
      const item = element('div', 'browser-tab');
      item.dataset.sessionId = tab.sessionId;
      if (tab.current) item.dataset.current = 'true';
      const show = button(label(tab), () => { if (!tab.current) call('browser.tabShow', { sessionId: tab.sessionId }).catch(notice); });
      show.className = 'browser-tab-show';
      show.setAttribute('role', 'tab');
      show.setAttribute('aria-selected', String(Boolean(tab.current)));
      show.title = tab.url || '';
      const shut = button('×', () => closeTab(tab.sessionId));
      shut.className = 'browser-tab-close';
      shut.setAttribute('aria-label', 'Close tab ' + label(tab));
      item.append(show, shut);
      return item;
    }), add);
  }

  async function closeTab(sessionId) {
    try {
      const result = await call('browser.tabClose', { sessionId });
      // The last tab stops the recording, as Stop does.
      if (result?.recordingId) { close(); notice(stoppedNote(result), 8000); }
    } catch (error) { message.textContent = error.message; message.hidden = false; }
  }

  function show(next) {
    const switched = recording && recording.sessionId !== next.sessionId;
    if (!dialog.open) {
      const previousDialog = document.activeElement?.closest('dialog') ?? document.querySelector('#dialog[open]');
      previousFocus = previousDialog ? formFocusOrigin(previousDialog) : document.activeElement;
      recording = next;
      stopping = false;
      stop.disabled = discard.disabled = false;
      keep.checked = false;
      message.hidden = true;
      address.value = next.url ?? '';
      heading.textContent = 'Recording “' + next.name + '”';
      dialog.showModal();
      onVisibility();
      stop.focus();
      requestAnimationFrame(() => layout(true));
    }
    recording = next;
    keepLabel.hidden = !next.temporary;
    drawTabs(next);
    // Another tab shows: its address, and the overlay's place for its view.
    if (switched) { adding = false; address.placeholder = ''; requestAnimationFrame(() => layout(true)); }
    if ((switched || document.activeElement !== address) && !adding) address.value = next.url ?? '';
    status.textContent = next.requests + (next.requests === 1 ? ' request recorded' : ' requests recorded')
      + ((next.tabs?.length ?? 1) > 1 ? ' in ' + next.tabs.length + ' tabs' : '');
  }

  const stoppedNote = result => result.note ?? ('Recorded “' + result.name + '”: ' + result.requests + ' requests, ' + result.apiCalls + ' API calls');
  async function finish({ discard: away = false } = {}) {
    if (!recording || stopping) return;
    stopping = true;
    stop.disabled = discard.disabled = true;
    try {
      const result = await call('browser.stopRecording', { recording: recording.recordingId, ...(keep.checked && !away && { keep: true }) });
      if (away) await call('browser.removeRecording', { recording: result.recordingId });
      close();
      notice(away ? 'Browser closed; the recording was discarded' : stoppedNote(result), 8000);
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    } finally {
      stopping = false;
      stop.disabled = discard.disabled = false;
    }
  }

  controls.onsubmit = async event => {
    event.preventDefault();
    if (!recording) return;
    try {
      if (adding) {
        adding = false;
        address.placeholder = '';
        await call('browser.tabOpen', { url: webAddress(address.value) });
        return;
      }
      const result = await call('browser.recordingNavigate', { sessionId: recording.sessionId, url: webAddress(address.value) });
      address.value = result.url;
      if (result.failed) throw Error(result.failed);
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    }
  };
  address.addEventListener('keydown', event => {
    if (event.key === 'Escape' && adding) { event.preventDefault(); event.stopPropagation(); adding = false; address.placeholder = ''; address.value = recording?.url ?? ''; }
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); if (!adding) finish(); });

  return {
    get open() { return dialog.open; },
    close,
    event({ type, payload }) {
      if (type === 'browser.recording.changed') {
        if (payload.recording?.status === 'recording') show(payload.recording);
        // The recording stopped (from here or by an agent): the overlay of any of its tabs closes.
        else if (recording && (recording.tabs ?? [recording]).some(tab => tab.sessionId === payload.sessionId)) close();
      } else if (recording && payload?.sessionId && (recording.tabs ?? [recording]).some(tab => tab.sessionId === payload.sessionId)) {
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

// The page menu's Browser…: the overlay at an address, recording from the start under a name of
// the moment (the user can discard it when done).
export function openBrowserOverlay({ form, setModal }) {
  const at = new Date();
  const two = n => String(n).padStart(2, '0');
  const name = 'Browsing ' + at.getFullYear() + '-' + two(at.getMonth() + 1) + '-' + two(at.getDate()) + ' ' + two(at.getHours()) + ':' + two(at.getMinutes()) + ':' + two(at.getSeconds());
  form('Browser', [{ key: 'url', label: 'Address' }], ({ url }) => call('browser.record', { name, url: webAddress(url) }), setModal, 'Open');
}
