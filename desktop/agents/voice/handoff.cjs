const { TurnHistory, dynamicTools } = require('./turn-tools.cjs')
// Provider handoffs remain visible for turn diagnostics.
class HandoffDesk {
  constructor(notify, sessionOptions) {
    this.sessionOptions = sessionOptions
    this.notify = notify
    this.history = new TurnHistory()
    this.closed = false
  }
  observeHandoff(id) {
    if (!this.closed && typeof id === 'string' && id) this.latestHandoff = id
  }
  async toolCall(params) {
    const output = (success, text) => ({ success, contentItems: [{ type: 'inputText', text }] })
    if (this.closed || params.namespace != null || !dynamicTools.some(def => def.name === params.tool))
      return output(false, 'Unknown or unavailable Adam tool.')
    const args = params.arguments
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length)
      return output(false, 'Expected an empty argument object.')
    const tool = params.tool
    let result
    if (tool === 'get_voice_session_config') {
      const { prompt, includeStartupContext, initialItems } = this.sessionOptions
      const setting = prompt === undefined ? 'Adam requested the configured Codex voice prompt.'
        : prompt === '' ? 'Adam sent an empty voice prompt.'
        : 'Adam supplied a custom voice prompt of ' + Array.from(prompt).length + ' characters.'
      const context = includeStartupContext ? ' Startup context was enabled.' : ' Startup context was disabled.'
      const history = initialItems?.length ? ' Adam also supplied ' + initialItems.length + ' initial messages.' : ''
      result = setting + context + history
    } else if (!this.latestHandoff) result = 'Adam has not observed a voice handoff in this call.'
    else result = await this.history.inspect(this.latestHandoff, tool)
    if (this.closed) return output(false, 'The call has ended.')
    this.notify({ kind: 'adamMark', label: tool + ' · ' + result })
    return output(true, result)
  }
  close() { this.closed = true }
}
module.exports = { HandoffDesk }
