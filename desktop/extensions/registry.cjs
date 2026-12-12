// One registry per open book. It wires trusted, bundled JavaScript inside the host.
// Public calls still go through their consumer's authority boundary (Commands, LiveSources, etc.).
const validName = value => typeof value === 'string' && value.trim().length > 0;
const kinds = new Set(['state', 'event', 'request']);
const matches = (port, filter) => Object.entries(filter).every(([key, value]) => port[key] === value);

function cleanup(actions) {
  const errors = [];
  for (const action of actions.reverse()) {
    try { action(); } catch (error) { errors.push(error); }
  }
  if (errors.length) throw new AggregateError(errors, 'Extension cleanup failed: ' + errors.map(e => e.message).join(', '));
}

class MountRegistry {
  #mounts = new Map();
  #watchers = new Set();
  #closed = false;
  #changing = false;

  // Registration, projection and disposal are synchronous. Prohibit nested mutations from
  // consumer callbacks so that rollback can never remove a newer registration.
  #change(work) {
    if (this.#closed) throw Error('Extension registry is closed');
    if (this.#changing) throw Error('Extension registry is changing');
    this.#changing = true;
    try { return work(); } finally { this.#changing = false; }
  }

  mount(id, definition, inputs = {}) {
    return this.#change(() => {
      if (!validName(id) || !validName(definition?.id) || typeof definition.activate !== 'function')
        throw Error('Invalid extension mount');
      if (this.#mounts.has(id)) throw Error('Duplicate extension mount: ' + id);
      const mount = { id, lifetime: new AbortController(), ports: new Map(), dependencies: new Set(), cleanups: [] };
      let activating = true;
      const duringActivation = () => { if (!activating) throw Error('Extension activation has ended: ' + id); };
      const ctx = {
        id, signal: mount.lifetime.signal,
        provide: (name, port) => {
          duringActivation();
          if (!validName(name) || !kinds.has(port?.kind) || !validName(port.type) || port.value === undefined)
            throw Error('Invalid extension port on ' + id);
          if (mount.ports.has(name)) throw Error('Duplicate extension port: ' + id + '/' + name);
          mount.ports.set(name, { ref: Object.freeze({ mountId: id, name, kind: port.kind, type: port.type }), value: port.value });
        },
        bind: (ref, contract) => {
          duringActivation();
          const value = this.resolve(ref, contract);
          mount.dependencies.add(ref.mountId);
          return value;
        },
        onDispose: fn => {
          duringActivation();
          if (typeof fn !== 'function') throw Error('Expected extension cleanup function');
          mount.cleanups.push(fn);
        },
      };
      try {
        const result = definition.activate(Object.freeze(ctx), inputs);
        if (result && typeof result.then === 'function') {
          Promise.resolve(result).catch(() => {});
          throw Error('Extension activation must register synchronously');
        }
        activating = false;
        this.#mounts.set(id, mount);
        for (const watcher of this.#watchers) {
          for (const port of mount.ports.values()) this.#attach(watcher, port);
        }
      } catch (error) {
        activating = false;
        try { this.#remove(mount); } catch (failure) { throw new AggregateError([error, failure], 'Extension activation and rollback failed: ' + id); }
        throw error;
      }
      return Object.freeze({ id, dispose: () => {
        if (this.#mounts.get(id) !== mount) return;
        this.#change(() => {
          for (const other of this.#mounts.values()) {
            if (other.dependencies.has(id)) throw Error(other.id + ' still depends on ' + id);
          }
          this.#remove(mount);
        });
      } });
    });
  }

  resolve({ mountId, name }, contract) {
    const port = this.#mounts.get(mountId)?.ports.get(name);
    if (!port) throw Error('Missing extension port: ' + mountId + '/' + name);
    if (!validName(contract?.kind) || !validName(contract.type) || !matches(port.ref, contract))
      throw Error('Incompatible extension port: ' + mountId + '/' + name);
    return port.value;
  }

  ports(filter = {}) {
    const found = [];
    for (const mount of this.#mounts.values()) {
      for (const { ref } of mount.ports.values()) if (matches(ref, filter)) found.push(ref);
    }
    return found;
  }

  #attach(watcher, port) {
    if (!matches(port.ref, watcher.filter)) return;
    const lifetime = new AbortController();
    try {
      const release = watcher.add(port.ref, port.value, lifetime.signal);
      if (typeof release !== 'function') throw Error('A port consumer must return a release function');
      watcher.releases.set(port.ref, () => {
        lifetime.abort(Error('Extension port detached: ' + port.ref.mountId + '/' + port.ref.name));
        release();
      });
    } catch (error) {
      lifetime.abort(error);
      throw error;
    }
  }

  // A consumer owns one projection per matching port. Both producer removal and consumer
  // detachment release the projection, including partial attachment during a failed mount.
  watch(filter, { add }) {
    return this.#change(() => {
      if (typeof add !== 'function') throw Error('Expected extension port consumer');
      const watcher = { filter: { ...filter }, add, releases: new Map() };
      try {
        for (const mount of this.#mounts.values()) {
          for (const port of mount.ports.values()) this.#attach(watcher, port);
        }
      } catch (error) {
        cleanup([...watcher.releases.values()]);
        throw error;
      }
      this.#watchers.add(watcher);
      return () => {
        if (!this.#watchers.has(watcher)) return;
        this.#change(() => {
          this.#watchers.delete(watcher);
          const releases = [...watcher.releases.values()];
          watcher.releases.clear();
          cleanup(releases);
        });
      };
    });
  }

  #remove(mount) {
    this.#mounts.delete(mount.id);
    mount.lifetime.abort(Error('Extension mount disposed: ' + mount.id));
    const actions = mount.cleanups.splice(0);
    for (const watcher of this.#watchers) {
      for (const { ref } of mount.ports.values()) {
        const release = watcher.releases.get(ref);
        if (release) { watcher.releases.delete(ref); actions.push(release); }
      }
    }
    cleanup(actions);
  }

  close() {
    if (this.#closed) return;
    this.#change(() => {
      this.#closed = true;
      // Producers must already exist when bound, so reverse activation order releases consumers first.
      try { cleanup([...this.#mounts.values()].map(mount => () => this.#remove(mount))); }
      finally { this.#watchers.clear(); }
    });
  }
}
module.exports = { MountRegistry };
