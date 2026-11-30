const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');

async function wait(description, read, timeout = 75000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await sleep(100);
  }
  throw Error('Timed out waiting for ' + description);
}

async function verifyCorrection({ window, workspace }) {
  assert(process.env.ADAM_STATE_DIR, 'Set a disposable ADAM_STATE_DIR');
  const js = (source) => window.webContents.executeJavaScript(source, true);
  const prior = new Set(workspace.agents.list().map(({ runId }) => runId));
  const newRuns = () => workspace.agents.list().filter(({ runId }) => !prior.has(runId));
  const signedIn = await js(`(async () => {
    const card = document.querySelector('.voice-control');
    const proof = globalThis.adamCorrection = {routes: [], requested: [], submitted: [], playback: [], providerHandoffs: 0};
    new MutationObserver(() => {
      const playing = card.dataset.input === 'playback';
      if (playing && !proof.playing) proof.playback.push(Date.now());
      proof.playing = playing;
    }).observe(card, {attributes: true, attributeFilter: ['data-input']});
    window.voice.onEvent(event => {
      const {kind, decision, origin, callKey, turnId, label, type} = event;
      if (kind === 'routing') proof.routes.push({decision, origin, callKey, turnId, at: Date.now()});
      if (kind === 'answer') proof.connected = true;
      if (kind === 'ended') proof.ended = label;
      if (kind === 'wire' && type === 'handoff_request') proof.providerHandoffs++;
      if (kind === 'speechRequest') proof.requested.push({callKey,turnId,at: Date.now()});
      if (label === 'Adam reply submitted for speech') proof.submitted.push({callKey,turnId,at: Date.now()});
    });
    if (!await window.voice.account()) return false;
    // The card has no buttons; its actions are in its context menu.
    card.querySelector('.voice-scope').dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: 8, clientY: 8}));
    [...document.querySelectorAll('#context button')].find((item) => item.textContent === 'Start voice').click();
    return true;
  })()`);
  assert(signedIn, 'ChatGPT sign-in required');

  async function observations() {
    const state = await js('adamCorrection');
    if (state.ended) throw Error(state.ended);
    return state;
  }
  async function settled() {
    const runs = newRuns();
    const worker = runs.find((run) => /neptune/i.test(run.prompt) && run.role === 'worker');
    if (worker?.state === 'error') throw Error(worker.error || 'Replacement worker failed');
    if (worker?.state === 'complete' && runs.every((run) => run.state !== 'running'))
      return { runs, worker };
  }

  try {
    const original = await wait('initial work decision', async () => {
      const state = await observations();
      return state.connected && state.routes.find((entry) => entry.decision === 'work');
    });
    const correction = await wait('replacement decision', async () => {
      const state = await observations();
      return state.routes.find((entry) => entry.decision === 'replace');
    });
    assert.equal(
      correction.callKey,
      original.callKey,
      'Correction should arrive in the same signed-in call',
    );
    assert.notEqual(
      correction.turnId,
      original.turnId,
      'Correction needs a distinct finalized user turn',
    );
    assert.equal(original.origin, 'webrtc.turn.done');
    assert.equal(correction.origin, 'webrtc.turn.done');

    const { runs, worker } = await wait(
      'replacement result with every run ended',
      settled,
      120000,
    );
    const replacement = runs.filter(
      (run) => /neptune/i.test(run.prompt) && !/saturn/i.test(run.prompt),
    );
    const originalRuns = runs.filter((run) => /saturn/i.test(run.prompt));
    assert.equal(replacement.length, 1, 'One worker should own the replacement');
    assert.equal(
      replacement.length + originalRuns.length,
      runs.length,
      'Unexpected work ran during the correction',
    );
    assert(replacement.every((run) => run.state === 'complete'));
    assert(
      originalRuns.every((run) => run.state === 'cancelled'),
      'Stale original worker produced a result',
    );
    assert(
      originalRuns.every((run) => Date.parse(run.created) <= correction.at),
      'Stale work was admitted after the correction',
    );
    assert(
      runs.every((run) => ['complete', 'cancelled'].includes(run.state)),
      'Every admitted run either answered or was cancelled',
    );
    assert.match(worker.output, /neptune/i);
    const chat = workspace.agents.snapshot(worker.chatUri);
    const turn = chat.state.turns.find((entry) => entry.id === worker.turnId);
    assert(
      turn?.responseParts.some(
        (part) => part.kind === 'markdown' && part.content === worker.output,
      ),
    );
    assert(turn?.responseParts.some((part) => part.kind === 'toolCall' && part.toolCall.success));

    await wait('WebRTC playback after submitting the replacement', async () => {
      const state = await observations();
      const reply = state.submitted.find((item) => item.turnId === correction.turnId);
      return reply && state.playback.some((time) => time >= reply.at);
    });
    await sleep(2000);
    const state = await observations();
    const replacementReply = [{ callKey: correction.callKey, turnId: correction.turnId }];
    assert.deepEqual(
      state.requested.map(({ callKey, turnId }) => ({ callKey, turnId })),
      replacementReply,
      'Only the replacement may request provider speech',
    );
    assert.deepEqual(
      state.submitted.map(({ callKey, turnId }) => ({ callKey, turnId })),
      replacementReply,
      'Only the replacement may be submitted for speech',
    );
    assert.equal(newRuns().length, runs.length, 'A delayed duplicate dispatched another run');
    console.log('PASS authenticated same-call correction produced only the replacement reply');
    console.log(
      'Correction runs',
      JSON.stringify(
        runs.map((run) => ({
          role: run.role,
          runId: run.runId,
          chatUri: run.chatUri,
          state: run.state,
          original: originalRuns.includes(run),
          ...(run.errorType ? { errorType: run.errorType } : {}),
        })),
      ),
    );
    console.log('Replacement answer', worker.output.trim());
  } finally {
    console.log('Correction observations', await js('JSON.stringify(adamCorrection)'));
    await js('window.voice.stop()');
  }
}

module.exports = { verifyCorrection };
