const { createHash } = require('node:crypto');
const { classify } = require('./intent.cjs');

// Only finalized human turns on the ordered RTC channel authorize a request. Raw
// provider handoffs and app-server transcript notifications are observations.
class VoiceRouting {
  // routes: the intents this router launches itself. With a helper model that decides what to
  // dispatch, pass none; a spoken cancellation or replacement then reaches onCancel.
  constructor({ callKey, dispatch, speak, notify, settleMs = 900, routes = ['work', 'replace', 'presentation'], onCancel }) {
    Object.assign(this, { callKey, dispatch, speak, notify, settleMs, routes, onCancel });
    this.latestStart = -1;
    this.pending = [];
    this.replies = [];
    this.closed = false;
  }

  observe(event) {
    if (this.closed || !['user-start', 'user-final'].includes(event?.kind)) return;
    const { turnId, startMs } = event;
    if (
      typeof turnId !== 'string' ||
      !turnId ||
      turnId.length > 256 ||
      !Number.isFinite(startMs) ||
      startMs < 0 ||
      startMs < this.latestStart
    )
      return;
    if (startMs > this.latestStart) {
      clearTimeout(this.timer);
      this.unsettled ??= Promise.withResolvers();
      this.latestStart = startMs;
      this.turn = { id: turnId, final: false };
    }
    if (this.turn?.id !== turnId || this.turn.final || event.kind !== 'user-final') return;
    this.turn.final = true;
    this.lastFinal = turnId;
    const intent =
      typeof event.text === 'string' && event.text.length <= 16000
        ? classify(event.text)
        : { kind: 'hold', text: '' };
    this.notify({
      kind: 'routing',
      decision: intent.kind,
      origin: 'webrtc.turn.done',
      callKey: this.callKey,
      turnId,
    });
    let predecessor;
    if (['hold', 'replace', 'cancel'].includes(intent.kind) && this.latestAssignment) {
      predecessor = this.latestAssignment.done;
      this.latestAssignment.controller.abort();
    }
    if (['replace', 'cancel'].includes(intent.kind)) {
      try { this.onCancel?.(intent.kind); } catch {}
    }
    if (this.routes.includes(intent.kind)) {
      const id =
        'voice-' +
        createHash('sha256')
          .update(JSON.stringify([this.callKey, turnId]))
          .digest('hex');
      const item = {
        id,
        turnId,
        text: intent.text,
        kind: intent.kind,
        predecessor,
        controller: new AbortController(),
      };
      if (intent.kind !== 'presentation') this.latestAssignment = item;
      this.pending.push(item);
    }
    // Give a following correction a chance to open its turn. Opening any new
    // human turn pauses admission and queued speech until that turn is final.
    this.timer = setTimeout(() => this.flush(), this.settleMs);
  }

  flush() {
    this.timer = null;
    if (this.closed || !this.turn?.final) return;
    this.unsettled?.resolve();
    this.unsettled = undefined;
    for (const item of this.pending.splice(0)) {
      if (!item.controller.signal.aborted) item.done = this.execute(item);
    }
    this.flushReplies();
  }

  async execute(item) {
    const { signal } = item.controller;
    try {
      if (item.predecessor) await item.predecessor;
      if (this.closed || signal.aborted) return;
      if (!this.turn.final || this.timer) {
        this.pending.push(item);
        return;
      }
      if (item.kind !== 'presentation') {
        if (this.claimed === item.turnId) return;
        this.routed = { turnId: item.turnId, id: item.id };
      }
      this.notify({
        kind: 'mark',
        label:
          item.kind === 'presentation'
            ? 'Workspace presentation requested'
            : 'Orchestrator received the assignment',
      });
      const beforeAdmission = async () => {
        while (this.unsettled && !this.closed && !signal.aborted) await this.unsettled.promise;
        signal.throwIfAborted();
      };
      const result = await this.dispatch(item.text, item.id, signal, item.kind, beforeAdmission);
      if (this.closed || signal.aborted) return;
      this.replies.push({ item, result });
      this.flushReplies();
    } catch (error) {
      if (!signal.aborted && !this.closed) {
        this.notify({ kind: 'mark', label: 'Dispatch: ' + error.message });
        // The user asked for something aloud; a failure is answered aloud too.
        this.replies.push({ item, result: 'I could not do that. ' + String(error.message).slice(0, 300) });
        this.flushReplies();
      }
    }
  }

  // The voice agent's dispatch tool and this router can both act on one spoken request.
  // Whichever acts first owns the turn: this returns the id already routed for the latest
  // finalized turn, or claims that turn so nothing still queued for it runs.
  claimTurn() {
    if (this.closed || !this.lastFinal) return null;
    if (this.routed?.turnId === this.lastFinal) return this.routed.id;
    this.claimed = this.lastFinal;
    this.pending = this.pending.filter(
      (item) => item.turnId !== this.lastFinal || item.kind === 'presentation',
    );
    return null;
  }

  async flushReplies() {
    if (this.speaking || this.closed || !this.turn?.final || this.timer) return;
    this.speaking = true;
    try {
      while (!this.closed && this.turn.final && !this.timer && this.replies.length) {
        const { item, result } = this.replies.shift();
        if (item.controller.signal.aborted) continue;
        this.notify({ kind: 'speechRequest', turnId: item.turnId, callKey: this.callKey });
        await this.speak(result.slice(0, 8192));
        if (!this.closed && !item.controller.signal.aborted)
          this.notify({
            kind: 'adamMark',
            label: 'Adam reply submitted for speech',
            turnId: item.turnId,
            callKey: this.callKey,
          });
      }
    } catch (error) {
      if (!this.closed) this.notify({ kind: 'mark', label: 'Result speech: ' + error.message });
    } finally {
      this.speaking = false;
    }
  }

  close() {
    this.closed = true;
    this.unsettled?.resolve();
    this.unsettled = undefined;
    clearTimeout(this.timer);
    this.pending.length = 0;
    this.replies.length = 0;
  }
}
module.exports = { VoiceRouting };
