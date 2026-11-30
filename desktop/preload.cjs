const { contextBridge, ipcRenderer } = require('electron');
function listen(channel, fn) {
  const listener = (_event, payload) => fn(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}
// A subscription's frames travel on a MessagePort the main process transfers here; the port
// is handed to the page world with the subscription id so the renderer can match them up.
ipcRenderer.on('subscription:port', (event, { id }) => {
  window.postMessage({ adamSubscription: id }, '*', event.ports);
});
contextBridge.exposeInMainWorld('adam', {
  call: (name, args = {}) => ipcRenderer.invoke('workspace:command', name, args),
  onEvent: (fn) => listen('workspace:event', fn),
  subscribe: (request) => ipcRenderer.invoke('subscription:open', request),
  unsubscribe: (id) => ipcRenderer.invoke('subscription:close', id),
});
contextBridge.exposeInMainWorld('frame', {
  close: () => ipcRenderer.invoke('window:close'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
});
contextBridge.exposeInMainWorld('voice', {
  settings: () => ipcRenderer.invoke('settings:read'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  runtime: () => ipcRenderer.invoke('runtime'),
  account: () => ipcRenderer.invoke('account'),
  login: () => ipcRenderer.invoke('login'),
  observe: (key, event) => ipcRenderer.invoke('turn:observe', key, event),
  start: (offer, key) => ipcRenderer.invoke('start', offer, key),
  stop: (ended) => ipcRenderer.invoke('stop', ended === 'user' ? 'user' : 'lost'),
  onEvent: (fn) => listen('voice:event', fn),
});
