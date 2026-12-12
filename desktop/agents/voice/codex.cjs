// The app-server is a process tree under the process law (runtime/processes.cjs): close() ends it with
// everything it started (the commands of its threads), and the kernel ends it if Adam dies.
const processes = require('../../runtime/processes.cjs')
const { createInterface } = require('node:readline')
const { EventEmitter } = require('node:events')
const { mkdirSync } = require('node:fs')
const path = require('node:path')

class Codex extends EventEmitter {
  constructor(profile) {
    super()
    const cwd = path.join(profile, 'empty-workspace')
    mkdirSync(cwd, { recursive: true, mode: 0o700 })
    // Limit inherited configuration and credentials to this application's managed login.
    // What a program needs to start on this platform (platform.cjs baseEnv) and nothing else of the user's.
    const env = { ...require('../../runtime/platform.cjs').current.baseEnv(process.env), CODEX_HOME: profile }
    // For looking at what Codex sends and receives on a call (ADAM_CODEX_TRACE=<file>, by hand
    // only): Codex's own wire trace of the realtime call, written to that file. It holds what
    // was said on the call, so it is never on by default.
    const trace = process.env.ADAM_CODEX_TRACE
    if (trace) env.RUST_LOG = process.env.ADAM_CODEX_TRACE_LEVEL || 'codex_api::realtime_websocket::wire=trace,codex_api::endpoint::realtime_call=trace'
    this.child = processes.launch('codex', ['app-server', '--listen', 'stdio://', '-c',
      'cli_auth_credentials_store="file"', '-c', 'features.shell_tool=false'], {
      cwd, env, stdio: ['pipe', 'pipe', trace ? require('node:fs').openSync(trace, 'a', 0o600) : 'ignore'], scope: true
    })
    this.pending = new Map()
    this.sequence = 0
    const closed = () => {
      if (this.closed) return
      this.closed = true
      for (const pending of this.pending.values()) pending.reject(new Error('Codex app-server disconnected. Check the Codex installation.'))
      this.pending.clear()
      this.emit('disconnect')
    }
    this.child.on('error', closed)
    this.child.on('exit', closed)
    this.child.stdin.on('error', closed)
    createInterface({ input: this.child.stdout }).on('line', line => {
      let message
      try { message = JSON.parse(line) } catch { return }
      if (message.method && message.id != null) {
        if (message.method === 'item/tool/call' && this.onToolCall) {
          Promise.resolve().then(() => this.onToolCall(message.params ?? {})).then(
            result => this.send({ id: message.id, result }),
            // The reason goes back with the failure, so the helper can say what went wrong.
            error => this.send({ id: message.id, error: { code: -32603, message: 'Adam tool failed: ' + String(error?.message ?? error).slice(0, 500) } })
          )
        } else this.send({ id: message.id, error: { code: -32601, message: 'Unsupported client request' } })
      } else if (message.method) {
        this.emit('notice', message.method, message.params ?? {})
      } else {
        const pending = this.pending.get(message.id)
        if (!pending) return
        this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(pending.method+' ('+message.error.code+'): '+safeFailure(message.error.message)))
        else pending.resolve(message.result)
      }
    })
  }
  send(message) {
    if (!this.closed) this.child.stdin.write(JSON.stringify(message) + '\n')
  }
  request(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('Codex app-server disconnected.'))
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(method + ' timed out.'))
      }, 30000)
      this.pending.set(id, {
        method,
        resolve(value) { clearTimeout(timer); resolve(value) },
        reject(error) { clearTimeout(timer); reject(error) }
      })
      this.send({ id, method, params })
    })
  }
  async initialize() {
    await this.request('initialize', { clientInfo: { name: 'adam_voice', title: 'Adam Voice', version: require('../../package.json').version },
      capabilities: { experimentalApi: true } })
    this.send({ method: 'initialized' })
  }
  close() { return processes.killTree(this.child) }
}

function safeFailure(message = '') {
  // thread/delete or thread/resume of a thread the profile does not hold (provider-sessions.cjs).
  if (/no rollout found/i.test(message)) return 'No rollout found: Codex keeps no thread by that id.'
  if (/missing field|unknown field|invalid type|invalid params/i.test(message)) {
    const field = message.match(/(?:missing|unknown) field [`'"]([A-Za-z0-9_.-]+)[`'"]/i)
    return field ? 'Invalid request field: '+field[1] : 'Invalid request parameters.'
  }
  if (/401|unauthorized|authentication/i.test(message)) return 'Codex authentication failed. Sign in again.'
  if (/403|forbidden|entitl/i.test(message)) return 'Realtime access was denied for this account.'
  if (/429|quota|limit reached/i.test(message)) return 'Codex reported a usage limit.'
  if (/unknown method|method not found|unsupported|experimental|disabled/i.test(message)) return 'The installed Codex or configured backend does not support this request.'
  // The service answering that what was asked for is not there (seen 2026-12-11 on the ChatGPT sign-in call).
  if (/\b404\b/.test(message)) return 'The service has no realtime voice call for this sign-in (404 Not Found): it may have been withdrawn or moved.'
  if (/network|connect|timeout/i.test(message)) return 'Codex could not reach the service.'
  return 'Codex could not complete the request.'
}

function loginURL(result) {
  const url = new URL(result.authUrl)
  if (result.type !== 'chatgpt' || !['https://auth.openai.com', 'https://chatgpt.com'].includes(url.origin) || url.username || url.password)
    throw new Error('Unexpected OAuth destination.')
  return url.href
}

module.exports = { Codex, safeFailure, loginURL }
