// The OpenAI realtime protocol, and the services that speak it with small differences (xAI): what
// Adam's port asks for (connection.cjs) written as the protocol's events, and the protocol's
// events read as the port's. The differences between services are values of their description
// (providers.cjs: layout, audio, note, can), not branches on who they are.
const turnDetection = (mode, provider) => mode === 'none' ? null
  : mode === 'semantic' && provider.can.semanticTurns ? { type: 'semantic_vad', create_response: true, interrupt_response: true }
  : provider.layout === 'nested' ? { type: 'server_vad', create_response: true, interrupt_response: true } : { type: 'server_vad' }

// The session as the service takes it. nested: one object, posted with the offer. flat: the
// audio and the turns first, then what the model is told and may do, so that a refusal of the
// second leaves the first standing.
function sessionConfig(provider, session) {
  if (provider.layout === 'nested') return [{
    type: 'realtime', ...(session.model ? { model: session.model } : {}), instructions: session.instructions,
    audio: { input: { ...(provider.can.transcriptionModel && session.transcriptionModel ? { transcription: { model: session.transcriptionModel } } : {}), turn_detection: turnDetection(session.turnDetection, provider) },
      output: { ...(session.voice ? { voice: session.voice } : {}) } },
    tools: session.tools, tool_choice: 'auto',
  }]
  const format = { type: provider.audio.type, rate: provider.audio.rate }
  return [
    { ...(session.voice ? { voice: session.voice } : {}), turn_detection: turnDetection(session.turnDetection, provider), audio: { input: { format }, output: { format } } },
    { instructions: session.instructions, tools: session.tools },
  ]
}

const message = (role, text) => ({ type: 'conversation.item.create', item: { type: 'message', role, content: [{ type: 'input_text', text }] } })
// What the port asks for, as events to send.
const encode = provider => ({
  configure: session => sessionConfig(provider, session).map(part => ({ type: 'session.update', session: part })),
  audio: buffer => [{ type: 'input_audio_buffer.append', audio: buffer.toString('base64') }],
  // Said by the model in its own words, now.
  say: text => [{ type: 'response.create', response: { instructions: 'Tell the user this now, briefly and in your own words, adding nothing that is not in it: ' + String(text).slice(0, 8192) } }],
  greet: () => [{ type: 'response.create', response: { instructions: 'Greet the user briefly.' } }],
  // Known and not said: no answer is asked for.
  context: text => [message(provider.note.role, provider.note.prefix + String(text).slice(0, 12000))],
  // Typed instead of spoken: a turn of the user's, answered like one.
  userText: text => [message('user', String(text).slice(0, 12000)), { type: 'response.create' }],
  toolResult: (id, output) => [{ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: id, output: String(output).slice(0, 12000) } }],
  respond: () => [{ type: 'response.create' }],
  // The talk key: opening the microphone cuts the answer off and starts the turn afresh, closing it hands the turn over.
  turn: phase => phase === 'open' ? [{ type: 'response.cancel' }, { type: 'input_audio_buffer.clear' }] : [{ type: 'input_audio_buffer.commit' }, { type: 'response.create' }],
  raw: type => [{ type }],
})
// Events the page may ask to have sent as they are (the talk key, with turn detection off).
const PAGE_EVENTS = new Set(['response.cancel', 'input_audio_buffer.clear', 'input_audio_buffer.commit', 'response.create'])
const NOISE = /no active response|buffer (is )?(too small|empty)|cancellation failed/i

// Reads the service's events as the port's. Keeps what a response has said so far, so a response
// that is cut off still ends with its words.
function decoder(provider) {
  let speech = '', heard = ''
  return function decode(event) {
    const type = event?.type
    if (typeof type !== 'string') return []
    const out = []
    if (type === 'session.created' || type === 'conversation.created') out.push({ type: 'open' })
    if (type === 'session.updated') out.push({ type: 'configured' })
    if (type === 'input_audio_buffer.speech_started') out.push({ type: 'user-speech', phase: 'started' })
    if (type === 'input_audio_buffer.speech_stopped') out.push({ type: 'user-speech', phase: 'stopped' })
    if (type === 'conversation.item.input_audio_transcription.delta' && typeof event.delta === 'string') { heard = (heard + event.delta).slice(0, 8000); out.push({ type: 'text', role: 'user', final: false, delta: event.delta, text: heard, itemId: event.item_id }) }
    // The whole of what was heard so far, corrections included.
    if (type === 'conversation.item.input_audio_transcription.updated' && typeof (event.transcript ?? event.text) === 'string') { heard = String(event.transcript ?? event.text).slice(0, 8000); out.push({ type: 'text', role: 'user', final: false, text: heard, itemId: event.item_id }) }
    if (type === 'conversation.item.input_audio_transcription.completed') { heard = ''; out.push({ type: 'text', role: 'user', final: true, text: String(event.transcript ?? event.text ?? ''), itemId: event.item_id }) }
    if (type === 'response.created') speech = ''
    if (type === 'response.output_audio.delta' && typeof event.delta === 'string') out.push({ type: 'audio', audio: event.delta, rate: provider.audio?.rate ?? 24000 })
    if ((type === 'response.output_audio_transcript.delta' || type === 'response.output_text.delta' || type === 'response.text.delta') && typeof event.delta === 'string') {
      speech = (speech + event.delta).slice(0, 8000)
      out.push({ type: 'text', role: 'assistant', final: false, delta: event.delta, text: speech, itemId: event.item_id })
    }
    if (type === 'response.output_audio_transcript.done' || type === 'response.output_text.done') { out.push({ type: 'text', role: 'assistant', final: true, text: String(event.transcript ?? event.text ?? speech), itemId: event.item_id }); speech = '' }
    const calls = type === 'response.function_call_arguments.done' ? [event]
      : type === 'response.done' ? (event.response?.output ?? []).filter(item => item?.type === 'function_call') : []
    for (const made of calls)
      if (typeof made.call_id === 'string' && typeof made.name === 'string') out.push({ type: 'tool-call', id: made.call_id, name: made.name, arguments: typeof made.arguments === 'string' ? made.arguments.slice(0, 200000) : '' })
    if (type === 'response.done') {
      if (speech) { out.push({ type: 'text', role: 'assistant', final: true, text: speech, cut: true }); speech = '' }
      if (event.response?.usage) out.push({ type: 'usage', usage: event.response.usage })
    }
    if (type === 'error') {
      const text = String(event.error?.message ?? event.message ?? event.error?.code ?? '').slice(0, 300)
      if (!NOISE.test(text)) out.push({ type: 'error', message: text })
    }
    return out
  }
}

module.exports = { sessionConfig, turnDetection, encode, decoder, PAGE_EVENTS, NOISE }
