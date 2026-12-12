// What each kind of agent can do in Adam, in one report: its tools (available and permitted),
// the canvas, files, local commands, and every registered source with its state. Agents call it
// to find out before they try; Settings shows the same report to the user.
const { KINDS: CONNECTION_KINDS } = require('../sources/connectors/connections.cjs');

const AGENTS = ['voice', 'worker', 'client'];

// externalTools(): the tools of the connected MCP servers, [{ operation, server }]; each is
// listed with whether this kind of agent may use it (its server's switch in Settings, Extensions).
// book(): what the open book holds and what of it is sealed (books-host.cjs, scope()).
function createAccess({ commands, listSources, sourceWarnings = () => ({}), profiles, externalTools = () => [], book = () => null }) {
  function report(who) {
    if (!AGENTS.includes(who)) throw Error('Unknown agent kind ' + who + '. Use one of: ' + AGENTS.join(', '));
    const profile = profiles[who]();
    // name the agent calls -> registered operation
    const granted = Object.entries(profile.tools);
    const operations = new Set(granted.map(([, operation]) => operation));
    const can = (operation) => operations.has(operation) && commands.handlers.has(operation);
    const tools = granted.map(([tool, operation]) => ({
      tool, ...(tool === operation ? {} : { operation }), available: commands.handlers.has(operation), permitted: true,
    }));
    const notPermitted = [...commands.handlers.keys()].filter((operation) => !operations.has(operation)).sort();
    const warnings = sourceWarnings();
    const sources = listSources().map((source) => ({
      sourceId: source.id,
      // A source that has never answered is unavailable; one that answered before is stale.
      status: source.status ?? 'starting',
      available: source.status !== 'unavailable',
      ...(source.error ? { error: source.error, errorAt: source.errorAt } : {}),
      ...(warnings[source.id] ? { warning: warnings[source.id] } : {}),
      read: can('sources.snapshot'),
      subscribe: can('sources.watch'),
    }));
    return {
      agent: who,
      description: profile.description,
      // Each book is a whole workspace: whatever an agent reads or changes here is this book's.
      ...(book() ? { book: book() } : {}),
      canvas: {
        read: can('canvas.overview') || can('canvas.read'),
        write: can('canvas.write') || can('canvas.revise') || can('canvas.edit'),
        widgets: can('widget.create'),
        panels: can('panel.open') || can('canvas.placePanel'),
        appearance: can('workspace.configure'),
      },
      files: profile.files,
      commands: profile.commands,
      // Commands run through Adam: on the host, in a shell widget the user can follow and stop.
      shell: profile.shell ? profile.shell(can('shell.run')) : { permitted: false, why: 'No shell tool.' },
      network: profile.network,
      sources,
      connections: { manage: can('connections.connect'), kinds: CONNECTION_KINDS },
      // The book an agent works in is the one that is open; which book that is, is the user's.
      books: { list: can('book.list'), renameThisBook: can('book.rename'), switch: { permitted: false,
        why: 'Only the user opens, creates, locks, unlocks, protects, copies or imports books, from the book menu in the footer. Changing the open book closes this one, with its voice call, helper runs and processes.' } },
      dispatch: can('voice.dispatch') || can('sessions.dispatch') || can('agent.dispatch'),
      mcpTools: externalTools().map(({ operation, server }) => ({ tool: operation, server, permitted: operations.has(operation),
        ...(operations.has(operation) ? { via: who === 'voice' ? 'mcp.call' : operation } : {}) })),
      tools,
      notPermitted,
    };
  }
  return { report };
}

function registerAccess({ add, access }) {
  add(
    'access.report',
    { agent: { type: 'string', enum: AGENTS } },
    [],
    // A worker always gets its own report; everyone else may ask about any kind of agent.
    (args, principal) => access.report(principal?.kind === 'worker' ? 'worker' : args.agent ?? (principal?.kind === 'voice' ? 'voice' : 'client')),
    'What you can do here, before you try: every tool with whether it is available and permitted; whether you may read, create and edit files and run local commands, and where; whether you can read and subscribe to each registered source, with its status and the reason when it is stale or unavailable; and the operations you are not permitted to use.',
  );
}

function registerPermissionSettings({ add, permissions }) {
  const obj = { type: 'object' };
  add('permissions.read', {}, [], () => permissions.read(), 'Read the workspace permissions. For the user only.');
  add('permissions.set', { commands: obj }, ['commands'], (a) => permissions.set(a.commands), 'Change the workspace permissions. For the user only.');
}

module.exports = { registerPermissionSettings, createAccess, registerAccess };
