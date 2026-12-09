// All local measurements share the renderer's monotonic clock. Wire timestamps
// only order user turns; they are never subtracted from a local measurement.
class TurnHistory {
  turns = new Map()
  delegations = new Map()
  burst = null
  waiters = new Set()

  observe(event) {
    if (!event) return
    const { kind, at, turnId, requestId, startMs } = event
    if (!Number.isFinite(at)) return
    if (kind === 'active') this.burst = { active: at }
    if (kind === 'quiet' && this.burst && at >= this.burst.active) this.burst.quiet = at
    if (kind === 'audio' && this.burst) this.burst.audio ??= at
    if (typeof turnId !== 'string' || !turnId) return
    if (kind === 'user' && Number.isFinite(startMs) && !this.turns.has(turnId)) {
      const burst = this.burst
      // A physical speech interval can support at most one server turn.
      if (burst?.owner) burst.ambiguous = true
      if (burst) burst.owner = turnId
      this.turns.set(turnId, { id: turnId, startMs, burst })
    }
    if (kind === 'delegated' && typeof requestId === 'string' && requestId)
      this.delegations.set(requestId, turnId)
    for (const entries of [this.turns, this.delegations]) {
      if (entries.size > 256) entries.delete(entries.keys().next().value)
    }
    for (const check of this.waiters) check()
  }

  lookup(id, tool) {
    const current = this.turns.get(this.delegations.get(id))
    if (!current) return null
    const ordered = [...this.turns.values()].sort((a, b) => a.startMs - b.startMs)
    const previous = ordered[ordered.indexOf(current) - 1]
    if (ordered.some(t => t !== current && t.startMs === current.startMs || previous && t !== previous && t.startMs === previous.startMs))
      return 'The turn order is ambiguous.'
    if (!previous) return 'There is no earlier observed user turn in this call.'
    if (tool === 'get_turn_trace') {
      const delegated = [...this.delegations.values()].includes(previous.id)
      return delegated ? 'Adam observed a delegation for the previous user turn.' : 'Adam observed the previous user turn without a recorded delegation.'
    }
    const b = previous.burst
    if (!b || b.ambiguous || b.quiet == null || b.audio == null || b.audio < b.quiet ||
        !current.burst || b.audio >= current.burst.active)
      return 'I could not pair microphone quiet and incoming reply audio for the previous user turn.'
    return 'For the previous user turn, first incoming audio was observed about ' + Math.round(b.audio - b.quiet) + ' milliseconds after the microphone went quiet.'
  }

  async inspect(id, tool) {
    const answer = this.lookup(id, tool)
    if (answer !== null) return answer
    // The app-server notification and RTC data channel can arrive in either order.
    return new Promise(resolve => {
      const finish = result => { clearTimeout(timer); this.waiters.delete(check); resolve(result) }
      const check = () => {
        const result = this.lookup(id, tool)
        if (result !== null) finish(result)
      }
      const timer = setTimeout(() => finish('I could not match this handoff to a user turn in the call trace.'), 1200)
      this.waiters.add(check)
    })
  }
}

const definitions = [
  ['get_voice_session_config', 'Read the current Adam voice prompt mode, startup context setting and initial message count.'],
  ['get_turn_trace', 'Check whether Adam observed delegation for the user turn before the latest voice handoff observed at invocation.'],
  ['get_turn_timing', 'Read the measured delay between microphone quiet and incoming audio for the user turn before the latest observed voice handoff.']
]
const dynamicTools = definitions.map(([name, description]) => ({
  type: 'function', name, description, deferLoading: false,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false }
}))

module.exports = { TurnHistory, dynamicTools }
