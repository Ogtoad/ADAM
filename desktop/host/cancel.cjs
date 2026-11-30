// Cancellation that no handler has to remember. A command runs inside a scope that carries its
// cancel signal through every await, timer and callback it starts. Once the command is cancelled
// (it timed out, or its caller's command was), the backend itself stops what it was doing:
// requests it has in flight are aborted, processes it started are killed, and anything it tries
// to write afterwards is refused. A handler that ignores its signal can still sit waiting, but it
// can no longer change anything, reach the network, or keep a process alive.
//
// A process started in a scope is owned by it (the process law, processes.cjs): it is killed with
// its whole tree when the command is cancelled, and also when the command returns while the process
// is still running, unless something longer-lived adopted it (processes.launch with an owner).
const { AsyncLocalStorage } = require('node:async_hooks');
const childProcess = require('node:child_process');

const scope = new AsyncLocalStorage();
const current = () => scope.getStore()?.signal;
// Run fn as the command that owns signal. When fn settles, the processes it started and left
// running are killed: the command was their owner.
function within(signal, name, fn) {
  const store = { signal, name, children: new Set(), ended: false };
  const result = scope.run(store, () => Promise.resolve().then(fn));
  const end = () => {
    store.ended = true;
    for (const child of store.children) require('./processes.cjs').killTree(child);
    store.children.clear();
  };
  result.then(end, end);
  return result;
}
// Start something that must outlive the command that happened to start it (a shared server).
const detached = (fn) => scope.exit(fn);
// Called wherever state is written: a cancelled command writes nothing more.
function checkpoint() {
  const signal = current();
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : Error('The operation was cancelled');
}

let installed = false;
function install() {
  if (installed) return;
  installed = true;
  // Requests: a command's requests end with it.
  const fetch = globalThis.fetch;
  if (fetch) globalThis.fetch = (input, init = {}) => {
    const signal = current();
    if (!signal) return fetch(input, init);
    return fetch(input, { ...init, signal: init.signal ? AbortSignal.any([init.signal, signal]) : signal });
  };
  // Processes: one started by a command is killed when the command is cancelled.
  for (const method of ['spawn', 'execFile', 'exec', 'fork']) {
    const original = childProcess[method];
    childProcess[method] = function (...args) {
      const child = original.apply(this, args);
      const store = scope.getStore();
      const signal = store?.signal;
      if (signal && child?.kill) {
        // The whole tree goes, not only the process itself (processes.cjs).
        const stop = () => require('./processes.cjs').killTree(child);
        if (signal.aborted || store.ended) stop();
        else {
          store.children?.add(child);
          signal.addEventListener('abort', stop, { once: true });
          child.once('exit', () => { signal.removeEventListener('abort', stop); store.children?.delete(child); });
        }
      }
      return child;
    };
  }
}

module.exports = { within, current, detached, checkpoint, install };
