// The orchestrator's own listener: sessions it did not start and nobody else answers for (those
// of a followed host flagged to wake, a rehearsal). A session waiting on the user, and its end.
const sessionListener = {
  id: 'sessions', name: 'Sessions that need attention', types: ['session.tool', 'session.ended'],
  // A call in progress is told of these as ADAM_SESSION notes (session-notes.cjs).
  inCall: false,
  accepts: (event) => event.type === 'session.ended' || event.payload.event === 'waiting',
  from: (event) => (event.payload.host ? 'host ' + event.payload.host : 'sessions'),
  instruction(events) {
    const last = events.at(-1);
    const where = last.payload.host ? 'on the agent host ' + last.payload.host + ', which this book follows' : 'in this book';
    if (last.type === 'session.ended')
      return 'A session ' + where + ' ended (' + (last.payload.outcome ?? 'ended') + '). You cannot read its result from here. Leave the user one short note on the page saying which session ended and how, ' +
        'unless a note about it is already there. Do nothing else on its account.';
    return 'A session ' + where + ' is waiting for the user to approve a tool call. Only the user can decide it, there. Leave the user one short note on the page saying what waits and where, ' +
      'unless a note about it is already there. Do not try to approve it or to do its work yourself.';
  },
};

const { wakeEvents } = require('../../agents/triggers/wake-listener.cjs');

const extension = {
  id: 'session-attention',
  activate(ctx, { from }) {
    const listen = ctx.bind(from, wakeEvents);
    ctx.onDispose(listen(sessionListener));
  },
};

module.exports = { extension };
