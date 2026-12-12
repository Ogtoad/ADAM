const { randomUUID, createHash } = require('node:crypto');
const callRoleTexts = require('./call-roles.cjs');

function registerCallAssignments({ add, agents, models, orchestration, coordinate, callContext,
  coordinatorOf, contextLinks, voice, voiceResults, diagnose, send, pageHistory, codexClient, showCommands, getPageView }) {
  const str = { type: 'string' }, int = { type: 'integer' }, bool = { type: 'boolean' };
  let voiceRelay = null;
  // Dispatch from the voice agent: the work runs in the background; the result is read aloud
  // (or noted to the agent) when it lands, so the tool call itself returns at once.
  const dispatches = new Map();
  const dispatchAborts = new Map();
  // Ends whatever this voice session has running (the call ended).
  const cancelVoiceDispatches = () => {
    const running = [...dispatchAborts.values()];
    for (const controller of running) controller.abort();
    return running.length;
  };
  // Subscriptions belong to the role in the active call, across individual model turns.
  const sessionId = { type: 'string', maxLength: 200 };
  const subscriptions = new Map();
  const callRoles = new Map();
  const { sessionEvent } = require('../../sources/session-events.js');
  function helperRole(run) {
    if (!run || !voiceRelay?.callId) return null;
    const context = callContext.get(run.origin);
    if (context?.base === voiceRelay.callId) return context.coordinator ? 'orchestrator' : voiceRelay.sessionUpdate ? 'mitosis' : 'voice';
    const worker = dispatches.get(run.origin);
    if (worker?.callId === voiceRelay.callId && !worker.managed) return voiceRelay.sessionUpdate ? 'mitosis' : 'voice';
    return callRoles.get(run.runId) ?? null;
  }
  function subscriberRole(principal) {
    return principal?.kind === 'voice' ? 'voice' : helperRole(agents.get(principal?.runId));
  }
  let voiceUpdates = Promise.resolve();
  function sessionChanged(run, envelope) {
    if (!voiceRelay || !envelope) return;
    if (run.route === 'assistant' && !callRoles.has(run.runId)) {
      const role = helperRole(run);
      if (role) callRoles.set(run.runId, role);
    }
    if (!subscriptions.size) return;
    const key = subscriptions.has(run.origin) ? run.origin : run.runId;
    const role = subscriptions.get(key);
    if (!role) return;
    const { action, serverSeq } = envelope;
    const event = sessionEvent(action) ?? (action.type === 'chat/delta' ? { type: 'text', text: action.content }
      : action.type === 'chat/responsePart' && action.part?.content ? { type: 'progress', text: action.part.content } : null);
    if (!event) return;
    const update = { id: key, runId: run.runId, seq: serverSeq, ...event };
    // Voice notes and model turns have input limits. The AHP sequence identifies the original.
    if (role !== 'orchestrator') for (const field of ['text', 'outcome', 'error', 'title']) {
      if (typeof update[field] === 'string' && update[field].length > 1200) update[field] = update[field].slice(0, 1200) + '…';
    }
    const relay = voiceRelay;
    if (role === 'voice') {
      voiceUpdates = voiceUpdates.then(() => voiceRelay === relay && relay.note('Subscribed session activity: ' + JSON.stringify(update))).catch(() => {});
    } else relay.sessionUpdate(update);
    if (['completed', 'failed', 'cancelled'].includes(event.type)) subscriptions.delete(key);
  }
  agents.on('changed', sessionChanged);
  function setSubscription(id, principal, enabled) {
    const relay = voiceRelay;
    const role = subscriberRole(principal);
    if (!relay?.callId || !role || (role !== 'voice' && !relay.sessionUpdate)) throw Error('This role has no subscription queue in this call');
    const entry = dispatches.get(id);
    const turn = !entry && turnsOfCall().find(t => t.id === id || t.runId === id);
    const run = !entry && agents.get(turn?.runId || id);
    const dispatch = entry || (run && dispatches.get(run.origin));
    let owner;
    if (dispatch) owner = dispatch.callId === relay.callId ? dispatch.createdByRole : null;
    else if (run && (turn || run.parentRunId === relay.callId)) owner = 'voice';
    else if (run?.parentRunId) owner = helperRole(agents.get(run.parentRunId));
    if (owner !== role) throw Error('Choose a session created by your role in this call');
    const key = dispatch?.id || run.runId;
    const active = dispatch ? dispatch.state === 'running' : run.state === 'running';
    if (enabled && active) subscriptions.set(key, role);
    else subscriptions.delete(key);
    return { id, subscribed: enabled && active };
  }
  add('sessions.subscribe', { id: sessionId, enabled: bool }, ['id'], ({ id, enabled = true }, principal) => setSubscription(id, principal, enabled),
    'Receive future activity of a session your role created in this call. Use a dispatch ID, turn ID or run ID. Set enabled false to unsubscribe. Progress is informational; pass when no action is needed.');
  const dispatchWork = async ({ instruction, assignment, speakResult, continues, model, effort, taskKey, from, subscribe, scope }, principal) => {
      if (scope !== undefined && !Object.hasOwn(callRoleTexts.SCOPES, scope)) throw Error('Unknown scope ' + scope + '. Scopes: ' + Object.keys(callRoleTexts.SCOPES).join(', ') + '; leave it out for every tool.');
      const text = (instruction ?? assignment ?? '').trim();
      if (!text) throw Error('Assignment is empty');
      // A follow-up continues the latest run of the task named by the session id.
      let continuesRun = null;
      if (continues !== undefined) {
        if (voiceRelay?.orchestrator && dispatches.get(continues)?.callId !== voiceRelay.callId) throw Error('Choose a worker of this call to continue');
        const turn = TURN.test(continues) ? turnsOfCall().find((one) => one.id === continues) : null;
        if (turn?.state === 'running') throw Error('Session ' + continues + ' is still working; use sessions.steer to update it');
        const run = latestSessionRun(continues, turn);
        if (!run && TURN.test(continues)) throw Error('No helper run for ' + continues + ' to continue. Sessions: ' + knownSessions());
        if (!run) throw Error('No helper run of dispatch ' + continues + ' to continue. Dispatch ids: ' + [...dispatches.keys()].slice(-5).join(', '));
        if (run.state === 'running') throw Error('The helper of that task is still working (run ' + run.runId + '); wait for its result, or cancel it and then dispatch the correction');
        continuesRun = run.runId;
      }
      const relay = voiceRelay;
      const createdByRole = subscriberRole(principal);
      const canSubscribe = relay?.callId && createdByRole && (createdByRole === 'voice' || relay.sessionUpdate);
      if ((relay?.callId || subscribe) && !canSubscribe) throw Error('This role has no subscription queue in this call');
      const managed = relay?.orchestrator === true;
      // A worker's answer is said to the user when it ends, in either loop: the orchestrator reads
      // it too, and does not have to take a turn to pass it on.
      speakResult ??= true;
      const owner = principal?.runId && agents.get(principal.runId);
      const manager = coordinatorOf(owner);
      if (manager && callContext.get(owner.origin).base !== relay?.callId) throw Error('The orchestrated call has ended');
      if (manager && !taskKey?.trim()) taskKey = createHash('sha256').update(JSON.stringify([manager.end, from, continues, text, model, effort])).digest('hex');
      const inbox = managed ? orchestration.open(relay.callId) : null;
      const branchParent = from && dispatches.get(from);
      if (from && (!managed || !branchParent || branchParent.callId !== relay.callId)) throw Error('Choose a worker of this call to fork');
      const previous = continuesRun ? agents.get(continuesRun) : from ? latestSessionRun(from) : null;
      if (from && !previous) throw Error('The parent worker has not started yet');
      // A fork works in its parent's scope (its tools and what it is given) unless it is given another.
      if (from) scope ??= branchParent.scope;
      const selection = model !== undefined || effort !== undefined
        ? await models.selectHelper({ model, effort }, previous?.selection, previous?.route ?? 'worker')
        : previous?.selection ?? (scope ? models.scopeSelection?.(scope) ?? undefined : undefined);
      if (voiceRelay !== relay) throw Error('The voice call changed during model selection');
      const id = 'voice-tool-' + (inbox && taskKey ? createHash('sha256').update(JSON.stringify([relay.callId, taskKey.trim()])).digest('hex') : randomUUID());
      const existing = dispatches.get(id) ?? inbox?.worker(id);
      if (existing) {
        if (existing.createdByRole && existing.createdByRole !== createdByRole) throw Error('This taskKey belongs to another role in this call');
        if (existing.assignment !== text || existing.forkSource !== from || existing.continues !== continues || JSON.stringify(existing.selection) !== JSON.stringify(selection))
          throw Error('This taskKey already identifies a different assignment. Inspect sessions.list.');
        if (existing.state === 'deleted') throw Error('This taskKey belongs to a deleted worker');
        if (subscribe) setSubscription(id, principal, true);
        return { dispatchId: id, state: existing.state };
      }
      const priorBranch = managed && previous ? dispatches.get(previous.origin)?.branch : null;
      let branch = continues ? priorBranch : null;
      if (from) {
        const log = agents.logTail(previous.runId, 'all', 32);
        branch = { from, runId: previous.runId, through: log.at(-1)?.seq ?? 0,
          ancestors: priorBranch ? [...(priorBranch.ancestors ?? []), { from: priorBranch.from, runId: priorBranch.runId, through: priorBranch.through }] : [],
          context: [previous.prompt.slice(0, 2000), ...log.map(line => line.text), previous.output.slice(-2000)].join('\n').slice(-12000) };
      }
      const controller = new AbortController();
      const entry = { id, createdByRole, ...(managed ? { managed: true, requestedBy: principal?.runId ?? null } : {}), ...(from ? { forkSource: from } : {}), ...(taskKey ? { taskKey } : {}), ...(scope ? { scope } : {}), ...(continues ? { continues } : {}), ...(branch ? { branch } : {}), ...(selection ? { selection } : {}), callId: voiceRelay?.callId, assignment: text, state: 'running', startedAt: new Date().toISOString() };
      inbox?.saveWorker(entry);
      dispatches.set(id, entry);
      if (relay?.callId && subscribe !== false) subscriptions.set(id, createdByRole);
      dispatchAborts.set(id, controller);
      send({ type: 'voice.dispatched', subject: { kind: 'dispatch', id }, payload: { assignment: text } });
      // The call is told work was handed over: the user's wait is the worker's to end now.
      try { voiceRelay?.dispatched?.({ dispatchId: id, assignment: text, runId: principal?.runId }); } catch {}
      coordinate(text, id, controller.signal, undefined, continuesRun, undefined, selection, getPageView() ?? undefined)
        .then((result) => {
          entry.state = 'done';
          // A helper that used none of its tools changed nothing, whatever its answer says:
          // the result says so, so the voice does not report work that did not happen.
          entry.toolCalls = (result.tools ?? []).filter((tool) => tool.toolName !== 'workspace.recent').length;
          entry.output = result.output + (managed || entry.toolCalls ? '' : '\n[Adam: the helper called no workspace tools, so it read and changed nothing in the workspace. Treat this as an answer from its own knowledge, not as work done.]');
          inbox?.saveWorker(entry);
          const report = { dispatchId: id, callId: entry.callId, assignment: text, output: entry.output, speak: speakResult };
          // An answer that is spoken to the user by itself leaves the coordinator nothing to say:
          // it reads the end with its next turn (done) and takes none for it.
          inbox?.append(speakResult ? 'done' : 'worker', JSON.stringify({ id, assignment: text, output: entry.output, workspaceToolCalls: entry.toolCalls, ...(speakResult ? { spoken: true } : {}) }), 'result-' + id);
          if (inbox && !speakResult) {
            voice.finished(report);
            return { delivered: true };
          }
          return voiceResults.deliver(report);
        }, (error) => {
          entry.state = controller.signal.aborted ? 'cancelled' : 'failed';
          entry.error = controller.signal.aborted ? 'Cancelled by the user.' : error.message;
          // Steered by being continued (sessions.steer): the task goes on in the dispatch that
          // continues it, and that one reports.
          if (entry.steeredInto) { entry.state = 'continued'; entry.error = 'Goes on as ' + entry.steeredInto + '.'; inbox?.saveWorker(entry); return { delivered: true }; }
          // A failed dispatch says where it stopped and how to look further, not only that it failed.
          if (error.runId && !controller.signal.aborted) {
            entry.runId = error.runId;
            try {
              const found = diagnose(error.runId);
              entry.error += ' It stopped ' + found.stage + '. ' + found.retry + ' Details: agent.diagnose with runId ' + error.runId + '.';
            } catch {}
          }
          inbox?.saveWorker(entry);
          const report = { dispatchId: id, callId: entry.callId, assignment: text, error: entry.error, speak: speakResult };
          if (inbox) {
            inbox.append('worker', id + ' failed: ' + entry.error, 'result-' + id);
            voice.finished(report);
            return { delivered: true };
          }
          return voiceResults.deliver(report);
        })
        .then((report) => { entry.reported = report?.delivered ? 'to the call' : 'kept for the next call'; })
        .catch(() => { entry.reported = 'kept for the next call'; })
        .finally(() => { dispatchAborts.delete(id); subscriptions.delete(id); });
      return { dispatchId: id, state: 'running' };
    };
  const dispatchArgs = { subscribe: { type: 'boolean', description: 'Your role automatically receives live activity. Set false for final-result-only delivery.' }, taskKey: { type: 'string', maxLength: 160 }, model: { type: 'string', maxLength: 200, description: 'Optional. Omit to inherit the parent selection or use the configured worker model.' }, effort: { type: 'string', maxLength: 40 }, assignment: { type: 'string', maxLength: 16000 }, speakResult: { type: 'boolean' }, scope: { type: 'string', enum: Object.keys(callRoleTexts.SCOPES), description: callRoleTexts.SCOPE_NOTE }, continues: { type: 'string', maxLength: 200 } };
  add('voice.dispatch', dispatchArgs, ['assignment'], dispatchWork,
    'Hand an assignment to a dispatched helper. continues: the dispatchId of an earlier assignment this one follows up on the same task (its next step, a correction, a retry after it failed); the helper then continues that conversation. Leave it out for a new or different task, which starts afresh. Returns immediately with a dispatchId; Adam reads the finished result aloud to the user (speakResult true) or sends you a developer note starting with ADAM_RESULT (speakResult false). A failure or cancellation always arrives as an ADAM_RESULT note with an error. A result that finished while no call was active arrives at the start of the next call marked late: tell the user about it then. Use it when the user asks for work to be done, not for questions you can answer yourself.',
  );
  const helperArgs = { ...dispatchArgs, instruction: dispatchArgs.assignment };
  add('sessions.dispatch', { ...helperArgs, tasks: { type: 'array', maxItems: 8, description: 'Several sessions started in this one call: a list of { instruction, scope, model, effort, speakResult, continues }, one per independent task. The answer is then started: one { id, state } or { error } per task, in order.' } }, [], async (args, principal) => {
    if (args.tasks === undefined) { const started = await dispatchWork(args, principal); return { id: started.dispatchId, state: started.state }; }
    if (!Array.isArray(args.tasks) || !args.tasks.length || !args.tasks.every((task) => task && typeof task === 'object' && !Array.isArray(task))) throw Error('tasks is a list of { instruction, scope, ... }');
    const { tasks, ...shared } = args;
    // Each is its own session; one that cannot start does not stop the others.
    const started = [];
    for (const task of tasks) {
      try { const one = await dispatchWork({ ...shared, ...task }, principal); started.push({ id: one.dispatchId, state: one.state }); }
      catch (error) { started.push({ error: error.message }); }
    }
    return { started };
  },
    'Start a session of the call on an assignment, to work beside you. With tasks, start several at once, one per independent task. Model and effort are optional. instruction: what is wanted and where, for a session that has not heard the call. continues: the id of an ended session this follows up on the same task (its next step, a correction, a retry after it failed); the new session then continues that conversation. Leave it out for a new or different task. Returns at once with the session\'s id. Results return to the coordinator by default. In Mitosis mode results are spoken by default. speakResult overrides the mode default. Give each assignment once.');
  const forkArgs = { ...helperArgs };
  delete forkArgs.continues;
  add('sessions.fork', { ...forkArgs, from: str }, ['from'], async (args, principal) => {
    const child = await dispatchWork(args, principal);
    const branch = dispatches.get(child.dispatchId).branch;
    return { id: child.dispatchId, state: child.state, from: branch.from, parentRun: branch.runId, through: branch.through, context: 'bounded Adam run-log snapshot' };
  }, 'Branch a worker in this call using a snapshot of its recorded assignment, output and recent tool log. The parent keeps working. The child has its own tools and run.');
  add('sessions.inbox', { after: int, limit: int }, [], ({ after = 0, limit = 8 }, principal) => {
    if (!voiceRelay?.helperInbox && !voiceRelay?.orchestrator) throw Error('No call helper inbox is active');
    if (!subscriberRole(principal)) throw Error('This helper is outside the active call');
    return orchestration.open(voiceRelay.callId).read(after, Math.max(1, Math.min(20, limit)));
  }, 'Read the ordered call inbox after a sequence number. Continue from the last returned seq.');
  // The voice dispatch a helper run belongs to: its own origin, or that of the run that started it.
  function dispatchOfRun(runId) {
    let run = typeof runId === 'string' ? agents.get(runId) : null;
    for (let depth = 0; run && !run.origin && run.parentRunId && depth < 4; depth++) run = agents.get(run.parentRunId);
    const entry = run?.origin ? dispatches.get(run.origin) : null;
    if (!entry) return null;
    return { dispatchId: entry.id, assignment: entry.assignment, runId, state: dispatchAborts.get(entry.id)?.signal.aborted ? 'cancelled' : entry.state };
  }
  // The sessions of a call, for its sessions to manage (the sessions.* tools). One starts in two
  // ways: a turn of the call (turn-N, started by Adam with what happened on the call) or
  // sessions.dispatch (work a session handed on). Each has one id, and every sessions.* tool takes it.
  const TURN = /^turn-\d+$/;
  const brief = (text, most) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most);
  const turnsOfCall = () => { try { return voiceRelay?.turns?.() ?? []; } catch { return []; } };
  // Follow the same task from either a call turn or a dispatch to its latest run.
  const latestSessionRun = (id, turn = null) => {
    const runs = agents.list();
    let run = TURN.test(id) ? (turn?.runId && agents.get(turn.runId)) : runs.find((r) => r.origin === id && !r.parentRunId);
    for (let next; run && (next = runs.find((r) => r.continues === run.runId));) run = next;
    return run ?? null;
  };
  const knownSessions = () => [...turnsOfCall().map((turn) => turn.id), ...[...dispatches.keys()].slice(-5)].join(', ') || 'none';
  // What a session has done so far, from its run's log: its tool calls, in order.
  const doneBy = (runId, most = 1500) => {
    if (!runId) return '';
    try {
      return agents.logs(runId, { stream: 'events', limit: 400 }).entries.map((entry) => String(entry.text)).filter((text) => text.startsWith('Tool call '))
        .map((text) => '- ' + brief(text.slice(10), 220)).join('\n').slice(-most);
    } catch { return ''; }
  };
  // A session changes what a running session is making without losing what it has. One tool,
  // routed by what the session's provider takes (models.cjs): Codex takes more into the running
  // turn (turn/steer) and Claude Code as a message on its stream, so there it is told at once.
  // Where a provider takes nothing while it works, the session is stopped and started again
  // knowing the change, what it was given and what it had done: for a session a turn started,
  // a new session of the call in its place; for one that was handed work, its conversation
  // continued with the change and its assignment told again.
  add('sessions.steer', { id: sessionId, text: { type: 'string', maxLength: 8000 } }, ['id', 'text'], async ({ id, text }, principal) => {
    const change = String(text).trim();
    if (!change) throw Error('Say what changes.');
    if (TURN.test(id)) {
      const turn = turnsOfCall().find((one) => one.id === id);
      const taken = turn?.state === 'running' ? voiceRelay?.steerTurn?.({ id, text: change, done: doneBy(turn.runId), runId: principal?.runId }) : false;
      if (taken === true) return { steered: true, id, how: 'told while it works; it goes on' };
      if (typeof taken === 'string') return { steered: true, id: taken, replaces: id, how: 'it could not be told while it works: it was stopped, and goes on as this session, which knows the change and what was done before it' };
      throw Error(turn?.runId && turn.runId === principal?.runId ? 'Session ' + id + ' is you: take the change in yourself.' : 'Session ' + id + ' is not at work any more. What it was given is done or ended: act on the change yourself.');
    }
    const entry = dispatches.get(id);
    if (!entry || voiceRelay?.orchestrator && entry.callId !== voiceRelay.callId) throw Error('No session ' + id + '. Sessions: ' + knownSessions());
    if (entry.state !== 'running') throw Error('That session has ended (' + entry.state + '). Start the change as its follow-up: sessions.dispatch with continues ' + id + '.');
    const run = latestSessionRun(id);
    if (run && agents.steer(run.runId, 'From the call, while you work: ' + change)) return { steered: true, id, how: 'told while it works; it goes on' };
    const steeringCall = voiceRelay;
    const keepSubscription = entry.createdByRole === subscriberRole(principal) ? subscriptions.has(id) : undefined;
    // The assignment a run is given has a limit (agents.cjs, with the context links coordinate
    // adds): the change is kept whole where it fits and the assignment told again takes the rest.
    const clip = (value, bytes) => (Buffer.byteLength(value) <= bytes ? value : Buffer.from(value).subarray(0, Math.max(0, bytes)).toString().replace(/\uFFFD+$/, '') + ' […]');
    const room = 11000 - Buffer.byteLength(contextLinks.assignment());
    const told = clip(change, room - 1500);
    const again = (opening) => opening + told + '\nGo on with the assignment with that taken in. What you already put in the workspace is still there: look at it before you redo anything.\n\n'
      // Its provider may not be able to take its conversation up again (Codex could not, for a turn cut off): the assignment is told again.
      + 'The assignment, as it was given to you:\n' + clip(entry.assignment, room - 500 - Buffer.byteLength(told));
    // A managed worker's restart is one task of the call, however often the steer is given again.
    const keyed = (kind) => ({ subscribe: keepSubscription, ...(entry.managed ? { taskKey: kind + '-' + id + '-' + createHash('sha256').update(change).digest('hex') } : {}) });
    entry.steeredInto = 'pending';
    dispatchAborts.get(id)?.abort();
    for (let i = 0; run && i < 60 && agents.get(run.runId)?.state === 'running'; i++) await new Promise((resolve) => setTimeout(resolve, 100));
    // It is stopped now, so it has to go on somewhere: in its own conversation where that can be
    // continued, and otherwise (it had no run yet, or its run has not ended) as a session that
    // starts anew with the change and the assignment. Where neither starts, or the call ended
    // meanwhile, it is a stopped session and the caller is told so; it was shown as going on,
    // with nothing going on.
    let next;
    let anew = false;
    try {
      if (entry.managed && voiceRelay !== steeringCall) throw Error('The call ended while steering the worker');
      try {
        next = await dispatchWork({ assignment: again('You were interrupted in the middle of your assignment to be told this: '), continues: id, ...keyed('steer') }, principal);
      } catch (error) {
        if (voiceRelay !== steeringCall) throw error;
        next = await dispatchWork({ assignment: again('A session before you was stopped in the middle of this assignment to be told this: '), ...keyed('steer-anew') }, principal);
        anew = true;
      }
    } catch (error) {
      entry.steeredInto = undefined;
      if (entry.state !== 'running') { entry.state = 'cancelled'; entry.error = 'Stopped to be told a change, and could not be started again: ' + error.message; }
      if (entry.managed) try { orchestration.open(entry.callId).saveWorker(entry); } catch {}
      throw Error('Session ' + id + ' was stopped to be told the change and could not be started again (' + error.message + '). Start its work again with the change: sessions.dispatch.');
    }
    entry.steeredInto = next.dispatchId;
    if (entry.state === 'continued') entry.error = 'Goes on as ' + next.dispatchId + '.';
    if (entry.managed) orchestration.open(entry.callId).saveWorker(entry);
    return { steered: true, id: next.dispatchId, replaces: id, how: anew
      ? 'it could not be told while it works: it was stopped, and goes on as this session, which starts anew knowing the change and the assignment'
      : 'it could not be told while it works: it was stopped, and goes on in the same conversation as this session, which knows the change' };
  }, 'Tell a running session of the call what changes its work: a correction, a detail, where to put it. id: the session, as sessions.list names it. text: what changes, for a session that has not heard the call. It keeps what it has done and goes on knowing the change. Where it can be told while it works it is; where it cannot, it is stopped and started again knowing the change, and the answer names the id it goes on under (replaces says which it was). For a session that has ended, start a follow-up instead (sessions.dispatch with continues).');
  // Work is taken back when the user takes it back ("never mind"): a session decides that from
  // what was said, with this as its means. voice.cancel is the same for a voice model with tools.
  const stopWork = (id, principal, forVoice = false) => {
    if (typeof id === 'string' && TURN.test(id)) {
      const stopped = voiceRelay?.cancelTurn?.({ id, runId: principal?.runId }) === true;
      return { cancelled: stopped ? [id] : [], ...(stopped ? {} : { note: 'That session was not at work any more, or it is you.' }) };
    }
    if (id !== undefined && !dispatches.has(id)) throw Error(forVoice ? 'No dispatch ' + id + '. Dispatch ids: ' + [...dispatches.keys()].slice(-5).join(', ') : 'No session ' + id + '. Sessions: ' + knownSessions());
    const cancelled = [];
    for (const [one, controller] of dispatchAborts) {
      if (id !== undefined && one !== id) continue;
      if (voiceRelay?.orchestrator && dispatches.get(one)?.callId !== voiceRelay.callId) continue;
      controller.abort();
      cancelled.push(one);
    }
    return { cancelled, ...(cancelled.length ? {} : { note: id !== undefined ? 'That ' + (forVoice ? 'dispatch' : 'session') + ' was not running any more (' + dispatches.get(id).state + ').' : forVoice ? 'Nothing dispatched was running.' : 'Nothing handed on was running.' }) };
  };
  add('voice.cancel', { dispatchId: sessionId }, [], ({ dispatchId }) => stopWork(dispatchId, null, true),
    'Cancel work handed to a dispatched helper that is still running: the one with dispatchId, or all of it when none is given. Its helper stops; what it already changed stays.');
  add('sessions.stop', { id: sessionId }, [], ({ id }, principal) => { const out = stopWork(id, principal); return { stopped: out.cancelled, ...(out.note ? { note: out.note } : {}) }; },
    'Stop a session of the call that is at work: the one with id, or every session that was handed work when none is given. What it already changed stays, and it stays in the list (sessions.list) as stopped. For when the user took the request back.');
  const dispatchList = (principal, all = false) => (voiceRelay?.orchestrator
    ? [...dispatches.values()].filter(e => e.callId === voiceRelay.callId && (all || e.state === 'running'))
    : [...dispatches.values()].slice(-20)).map((entry) => {
    const runs = agents.list().filter((run) => run.origin === entry.id);
    const helpers = [...runs, ...agents.list().filter((run) => runs.some((parent) => parent.runId === run.parentRunId))];
    const sessions = helpers.sort((a, b) => String(a.created).localeCompare(String(b.created))).map((run) => {
      const asked = agents.awaitingApproval(run);
      return { runId: run.runId, role: run.role, state: run.state, activity: agents.activity(run), ...(asked.length ? { awaitingApproval: asked } : {}) };
    });
    const asked = sessions.flatMap((session) => session.awaitingApproval ?? []);
    // What the assistant was shown here it need not be told again in a note.
    if (asked.length) showCommands(asked.map((command) => command.processId), principal);
    const visible = { ...entry };
    if (entry.branch) visible.branch = { from: entry.branch.from, runId: entry.branch.runId, through: entry.branch.through };
    return { ...visible, sessions,
      ...(asked.length && entry.state === 'running' ? { waiting: 'for the user to approve ' + asked.map((command) => 'the command ' + command.command + ' (' + command.processId + ')').join(' and ') + ' in its shell widget; only the user can approve it' } : {}) };
  });
  add('voice.dispatches', {}, [], (_args, principal) => dispatchList(principal),
  'List assignments dispatched from this voice session and their state, with the sessions each created (the helper run) and what each is doing now. A dispatch whose helper waits for the user to approve one of its commands says so (waiting, and awaitingApproval on the session): the user approves or declines it in its shell widget. Follow one with agent.follow.');
  // Every session of the call in one list, however it started.
  add('sessions.list', { includeFinished: bool }, [], ({ includeFinished }, principal) => {
    const started = (voiceRelay?.orchestrator ? [] : turnsOfCall()).map((turn) => {
      const run = turn.runId ? agents.get(turn.runId) : null;
      return { id: turn.id, started: 'by the call', atWork: turn.state === 'running', state: turn.state, ...(turn.runId && turn.runId === principal?.runId ? { you: true } : {}), given: brief(turn.given, 600),
        ...(turn.state === 'running' && run ? { doing: brief(agents.activity(run), 200) } : {}), ...(turn.did ? { did: brief(turn.did, 400) } : {}) };
    });
    const handed = dispatchList(principal, includeFinished).map((entry) => {
      const doing = entry.state === 'running' ? entry.sessions.at(-1)?.activity : '';
      return { id: entry.id, ...(entry.taskKey ? { taskKey: entry.taskKey } : {}), ...(entry.branch ? { from: entry.branch.from, through: entry.branch.through } : {}), ...(entry.selection ? { selection: { model: entry.selection.model, effort: entry.selection.effort } } : {}), started: 'by a session (sessions.dispatch)', atWork: entry.state === 'running', state: entry.state, given: brief(entry.assignment, 600), ...(doing ? { doing: brief(doing, 200) } : {}),
        ...(entry.output ? { result: brief(entry.output, 600) } : {}), ...(entry.error ? { error: brief(entry.error, 300) } : {}), ...(entry.waiting ? { waiting: entry.waiting } : {}) };
    });
    return { sessions: [...started, ...handed] };
  }, 'In Orchestrator mode the active list contains running workers. Set includeFinished true to also see their receipts and results. The sessions this call has now, at work or not, however each started: those a turn of the call started (ids turn-1, turn-2 and so on) and those a session started with sessions.dispatch. atWork says whether one is working at this moment; one that is not has ended and is still there, to be read, followed up or deleted. Each has its id, its state (running, or how it ended), what it was given, what it is doing now while it works, and what it did or its result once it ended. you marks yourself. The id is what sessions.read, sessions.steer, sessions.stop and sessions.delete take. Sessions of earlier calls, ones no longer listed, and what the page said before a change are not here: sessions.history searches those.');
  add('sessions.read', { id: sessionId, limit: int, after: int }, ['id'], ({ id, limit = 40, after }, principal) => {
    const reader = principal?.runId && agents.get(principal.runId);
    const branch = reader && dispatches.get(reader.origin)?.branch;
    if (branch) {
      const point = [branch, ...(branch.ancestors ?? [])].find(p => id === p.from || id === p.runId);
      if (!point) throw Error('Read a parent named in the branch history');
      const entries = agents.logs(point.runId, { after: after ?? 0, limit: Math.max(1, Math.min(40, limit)) }).entries.filter(e => e.seq <= point.through);
      return { id, through: point.through, entries };
    }
    const runId = TURN.test(id) ? turnsOfCall().find((turn) => turn.id === id)?.runId : latestSessionRun(id)?.runId ?? (agents.get(id) ? id : null);
    const run = runId && agents.get(runId);
    if (!run) throw Error('No session ' + id + ' to read. Sessions: ' + knownSessions() + '. An earlier one is found with sessions.history.');
    const count = Math.max(1, Math.min(Number(limit) || 40, 200));
    const entries = after === undefined ? agents.logTail(runId, 'all', count) : agents.logs(runId, { after, limit: count }).entries;
    return { id, state: run.state, ...(callRoles.get(runId) === 'mitosis' && run.state === 'complete' && run.output && after === undefined ? { outcome: run.output } : {}), entries: entries.map((entry) => ({ seq: entry.seq, at: entry.at, text: String(entry.text).slice(0, 800) })),
      ...(entries.length ? {} : { note: 'Nothing is logged for it yet.' }) };
  }, 'Read what a session of the call has done so far, while it works or after it ended: the end of its log, newest last (each tool call and its result, what it wrote, how it ended). id: the session, as sessions.list names it, or an earlier one as sessions.history names it. limit: how many entries, 40 unless given. Reading changes nothing for that session.');
  // What is no longer in front of anyone: sessions of this and earlier calls, by what they were
  // given, wrote and did (the runs and their logs, kept in the book), and what the page said
  // before a change (page-history.cjs). One tool, because the question is one: what was there.
  add('sessions.history', { text: { type: 'string', maxLength: 300 }, of: { type: 'string', enum: ['all', 'changes', 'sessions'] }, id: sessionId, limit: int }, [], ({ text = '', of = 'all', id, limit = 8 }) => {
    if (typeof id === 'string' && id) {
      if (/^change-\d+$/.test(id)) {
        const change = pageHistory.get(id);
        if (!change) throw Error('No change ' + id + '. Search for it: sessions.history with text.');
        return { ...change, note: 'was is what the change took away and became what it put there, as Markdown. To put text back, write it with canvas.write.' };
      }
      throw Error('sessions.history reads a change in full by its id (change-12). A session is read with sessions.read.');
    }
    const most = Math.max(1, Math.min(Number(limit) || 8, 30));
    const need = String(text).toLowerCase().split(/\s+/).filter(Boolean);
    const out = {};
    if (of !== 'sessions') out.changes = pageHistory.search({ text, limit: most });
    if (of !== 'changes') out.sessions = agents.search(need, { limit: most }).map(({ run, lines }) => ({ id: run.runId, at: run.created, state: run.state,
      given: brief(run.prompt, 300), ...(run.output ? { did: brief(run.output, 300) } : {}),
      ...(lines.length ? { found: lines.map((line) => { const flat = String(line.text).replace(/\s+/g, ' '); const at = need.length ? Math.max(0, flat.toLowerCase().indexOf(need[0]) - 80) : 0; return (at ? '…' : '') + flat.slice(at, at + 300); }) } : {}) }));
    if (!out.changes?.length && !out.sessions?.length) out.note = need.length ? 'Nothing has all of those words. Try fewer, or other words the text would have had.' : 'Nothing is kept yet.';
    return out;
  }, 'Search what is no longer in front of you: what the page said before a change, and what sessions of this and earlier calls were given, wrote and did. text: words that must all occur (any case); leave it out for the latest. of: changes, sessions, or all (the default). Changes come newest first with an id (change-12), when, whose change it was, the chapter, what it did (removed 30 blocks), and the start of what it took away (was) and put there (became). id: a change\'s id gives it in full, both texts whole as Markdown, which canvas.write writes back. Sessions come with an id that sessions.read takes, what each was given and did, and the lines of its log that have the words. Look here before you say that something is lost or cannot be recovered, and when the user asks what was there before.');
  // Taken off the call: stopped if it is at work, no longer listed, and what it kept with its
  // provider removed (the conversation of a session that was handed work; a session a turn
  // started is a fork that keeps nothing of its own). Its run stays in the book's activity.
  add('sessions.delete', { id: sessionId }, ['id'], async ({ id }, principal) => {
    if (TURN.test(id)) {
      const out = voiceRelay?.deleteTurn?.({ id, runId: principal?.runId });
      if (!out) throw Error('No session ' + id + ' to delete, or it is you. Sessions: ' + knownSessions());
      return { deleted: id, ...(out.stopped ? { stopped: true } : {}), provider: 'It kept nothing of its own with the provider.' };
    }
    const entry = dispatches.get(id);
    if (!entry || voiceRelay?.orchestrator && entry.callId !== voiceRelay.callId) throw Error('No session ' + id + '. Sessions: ' + knownSessions());
    if (entry.state === 'continued' && dispatches.has(entry.steeredInto)) throw Error('That session goes on as ' + entry.steeredInto + ': delete that one.');
    const own = () => agents.list().filter((run) => run.origin === id);
    const going = agents.list().find((run) => run.state === 'running' && run.origin !== id && own().some((mine) => mine.runId === run.continues));
    if (going) throw Error('Session ' + going.origin + ' continues its conversation and is at work: stop or delete that one first.');
    const controller = dispatchAborts.get(id);
    if (controller) {
      controller.abort();
      for (let i = 0; i < 60 && own().some((run) => run.state === 'running'); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const kept = new Map();
    for (const run of own()) if (run.providerSession?.id) kept.set(run.providerSession.provider + ' ' + run.providerSession.id, { provider: run.providerSession.provider, id: run.providerSession.id, owner: 'a session of a call' });
    let report = { removed: [], gone: [], failed: [] };
    if (kept.size) {
      try { report = await require('../providers/provider-sessions.cjs').createSessionPurge({ codexClient }).purge([...kept.values()]); }
      catch (error) { report.failed = [...kept.values()].map((one) => ({ ...one, error: error.message })); }
    }
    // Nothing may try to continue a conversation that is gone.
    const gone = new Set([...report.removed, ...report.gone].map((one) => one.id));
    for (const run of agents.list()) if (gone.has(run.providerSession?.id)) agents.forgetSession(run.runId);
    if (entry.managed) orchestration.open(entry.callId).saveWorker({ ...entry, state: 'deleted' });
    dispatches.delete(id);
    return { deleted: id, ...(controller ? { stopped: true } : {}),
      provider: kept.size ? { removed: report.removed.length + report.gone.length, ...(report.failed.length ? { failed: report.failed.map((one) => brief(one.error, 200)) } : {}) } : 'It kept nothing with the provider.' };
  }, 'Take a session off the call: one that is stale, wrong, or no longer wanted. It is stopped if it is at work, it is no longer listed (sessions.list), and the conversation it kept with its provider is removed, so nothing can continue it. What it changed in the workspace stays. id: the session, as sessions.list names it. To only stop one, use sessions.stop.');
  return {
    dispatch: id => dispatches.get(id),
    dispatchOfRun,
    cancelVoiceDispatches,
    attach(relay) {
      if (voiceRelay !== relay) { subscriptions.clear(); callRoles.clear(); voiceUpdates = Promise.resolve(); }
      voiceRelay = relay;
      if (relay?.orchestrator) {
        const inbox = orchestration.open(relay.callId);
        for (const entry of inbox.workers()) {
          if (dispatches.has(entry.id)) continue;
          if (entry.state === 'running') {
            const run = latestSessionRun(entry.id);
            entry.state = run?.state === 'complete' ? 'done' : 'interrupted';
            entry.output = run?.output || '';
            inbox.saveWorker(entry);
          }
          if (entry.state !== 'deleted') dispatches.set(entry.id, entry);
          if (entry.state !== 'deleted') inbox.append('worker', entry.id + ' ' + entry.state + ' ' + (entry.error || entry.output || ''), 'result-' + entry.id);
        }
      }
    },
    close() {
      cancelVoiceDispatches();
      subscriptions.clear();
      agents.off('changed', sessionChanged);
      voiceRelay = null;
    },
  };
}

module.exports = { registerCallAssignments };
