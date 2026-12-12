const commandPort = Object.freeze({ kind: 'request', type: 'adam.command/v1' });
const commandSegment = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

// Keep mounted tools in the existing command catalog, where discovery and calls use
// the same descriptors, principal grants and argument validation as built-in tools.
function registerMountedTools({ registry, cmds }) {
  return registry.watch(commandPort, {
    add(ref, tool, lifetimeSignal) {
      const { mountId, name: localName } = ref;
      const name = mountId + '.' + localName;
      const { fields, required, description, run } = tool ?? {};
      if (!mountId.split('.').every(segment => commandSegment.test(segment)) ||
          !commandSegment.test(localName) || typeof run !== 'function' ||
          !fields || typeof fields !== 'object' || Array.isArray(fields) ||
          !Array.isArray(required) || typeof description !== 'string') {
        throw Error('Invalid command tool from ' + ref.mountId + '/' + ref.name);
      }
      if (cmds.handlers.has(name)) throw Error('Command already registered: ' + name);
      cmds.add(name, fields, required, (...args) => {
        const active = registry.resolve(ref, commandPort);
        if (active !== tool) throw Error('Command mount changed: ' + name);
        return run(...args);
      }, description, { lifetimeSignal });
      const handler = cmds.handlers.get(name);
      return () => {
        if (cmds.handlers.get(name) === handler) cmds.remove(name);
      };
    },
  });
}

module.exports = { registerMountedTools };
