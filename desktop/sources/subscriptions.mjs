// Subscriptions from the host arrive as MessagePorts: the host answers `adam.subscribe`
// with an id and transfers a port carrying that id. Frames come over the port in order.
// Without a subscribing bridge (older preload), callers fall back to snapshot polling.
const pendingPorts = new Map();   // id -> port that arrived before its subscription was registered
const attached = new Map();       // id -> onFrame

// The most ports kept waiting for their subscription: the host opens no more subscriptions than this.
export const PENDING_LIMIT = 64;

// Keep a port until its subscription is registered. Past the limit the one that has waited
// longest is closed and let go, so nothing can pile ports up here.
export function holdPort(pending, id, port, limit = PENDING_LIMIT) {
  pending.get(id)?.close?.();
  pending.delete(id);
  pending.set(id, port);
  while (pending.size > limit) {
    const [oldest, waiting] = pending.entries().next().value;
    waiting.close?.();
    pending.delete(oldest);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', event => {
    // Only the preload posts these, from this window: a frame's message is not a subscription.
    if (event.source !== window) return;
    const id = event.data?.adamSubscription;
    const port = event.ports?.[0];
    if (typeof id !== 'string' || !port) return;
    const onFrame = attached.get(id);
    if (onFrame) wire(port, onFrame);
    else holdPort(pendingPorts, id, port);
  });
}

function wire(port, onFrame) {
  port.onmessage = event => onFrame(event.data);
  port.start?.();
}

export const supported = () => typeof window !== 'undefined' && typeof window.adam?.subscribe === 'function';

// Open a subscription; onFrame receives every frame. Returns a close function.
export async function openSubscription(request, onFrame) {
  const { id } = await window.adam.subscribe(request);
  attached.set(id, onFrame);
  const early = pendingPorts.get(id);
  if (early) { pendingPorts.delete(id); wire(early, onFrame); }
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    attached.delete(id);
    pendingPorts.delete(id);
    window.adam.unsubscribe?.(id).catch?.(() => {});
  };
}
