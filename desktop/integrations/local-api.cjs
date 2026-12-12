const net = require('node:net')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const {randomBytes, randomUUID, timingSafeEqual, createHash, createHmac} = require('node:crypto')
const {current: defaultPlatform} = require('../runtime/platform.cjs')
const {ROOT} = require('../agents/helpers/agents.cjs')

// Adam's own server, for the owner's clients, a worker's model provider and outside clients
// the user shares with (sharing.cjs). Two transports carry the same sessions:
//
//   a private local endpoint (platform.cjs ipcEndpoint): a unix socket (0600) in the book's
//   runtime folder on Linux, a named pipe on Windows; reached directly or through the stdio
//   bridge mcp-client.cjs (ahp-client.cjs for AHP), opened with adam/attach and a token;
//   a loopback streamable-HTTP endpoint on 127.0.0.1, off unless the user turns it on, where
//   the token is a bearer token and only MCP is spoken.
//
// Three kinds of attachment: the owner's (client.json: the public tools and every connected
// external MCP tool, all sessions, control), a worker run's (grantRun: exactly that run's
// tools, through its broker) and an outside client's (its sharing scope, checked on every call).

// A provider's own agent runtime bounds what its model reads of a tool result (Codex cuts the middle,
// Claude keeps an oversize result in a file), so the only limit here is one frame of the socket.
const MAX_RESULT=400000
const MCP_VERSIONS=['2025-06-18','2025-03-26','2024-11-05']
const named=(message,code)=>Object.assign(Error(message),{rpcCode:code})
const constantEqual=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
// The attachment handshake proves a token without sending it, so an endpoint someone else holds
// (a named pipe another local user created under the expected name, which Windows allows; see
// PLATFORMS.md) learns nothing it could use, and the client learns the server knows the token too:
//   adam/hello {nonce: c}                                   -> {nonce: s}
//   adam/attach {protocol, proof: P(token, 'client', s, c)} -> {proof: P(token, 'server', c, s)}
// and the client checks the server's proof before it passes anything through. A stand-in learns
// only a proof bound to its own nonce, which the real server (choosing its own) never accepts.
// P is HMAC-SHA256 keyed by SHA-256(token) (the hash is what Adam stores of an outside
// client's token). A plain {protocol, token} attach is still accepted (tests, older bridges).
const tokenKey=token=>createHash('sha256').update(String(token)).digest()
const proofOf=(key,side,a,b)=>createHmac('sha256',key).update(side+'\n'+a+'\n'+b).digest('base64url')
const NONCE=/^[A-Za-z0-9_-]{16,128}$/

// Operations that change nothing, by name: what a model may ask for side by side in one step.
const READS=/^(canvas\.(overview|selection|search|read)|page\.(read|list|context)|read\.(page|block)|book\.(search|readHit|list)|chapter\.list|widget\.(read|list)|sources\.(list|snapshot)|source\.info|shell\.(read|list)|result\.(read|search)|guide\.(list|read)|helper\.(sessions|read|history|inbox)|context\.list|library\.list|workspace\.config|access\.report|operation\.status|mcp\.tools)$/
class LocalAPI {
  // describe(name): the descriptor of any host command, for attachments bound to a worker run,
  // whose tools are the run's own grants and not the public list.
  // share: { sharing, exposure, ownerTools() } for outside clients and the owner's live tool list.
  constructor({dir,agents,tools,invoke,describe,share,platform=defaultPlatform}) {
    this.platform=platform
    this.dir=dir; this.agents=agents; this.tools=tools; this.invoke=invoke
    this.describe=describe||(name=>tools[name])
    this.share=share
    this.grants=new Map(); this.connections=new Set(); this.attached=new Map(); this.sessions=new Set()
    this.ownerTools=()=>share?.ownerTools?.()??Object.keys(this.tools)
    if(share?.sharing){
      share.sharing.events.on('revoked',id=>this.dropClient(id))
      share.sharing.events.on('scope',id=>this.broadcast(s=>s.clientId===id,['notifications/tools/list_changed','notifications/resources/list_changed']))
    }
    if(share?.exposure)share.exposure.events.on('updated',uri=>{for(const s of this.sessions)s.updated(uri)})
  }
  grant({id=randomUUID(),tools=[],sessions=[],control=false,allSessions=false,workspaceAccess=false,runId,maxCalls=Infinity}={}) {
    const secret=randomBytes(32).toString('base64url')
    this.grants.set(secret,{id,tools:new Set(tools),sessions:new Set(sessions),control,allSessions,workspaceAccess,runId,maxCalls,calls:0})
    return secret
  }
  // A token's grant: one minted here, compared in constant time, or an outside client's.
  lookup(token){
    if(typeof token!=='string'||!token)return undefined
    for(const [secret,grant] of this.grants)if(constantEqual(secret,token))return grant
    return this.clientGrant(this.share?.sharing?.authenticate(token))
  }
  // The grant whose token made proof for these nonces, or undefined: every grant is tried.
  lookupProof(proof,side,a,b){
    if(typeof proof!=='string'||!proof)return undefined
    const matches=key=>constantEqual(proofOf(key,side,a,b),proof)
    let found
    for(const [secret,grant] of this.grants)if(matches(tokenKey(secret)))found=grant
    if(found)return found
    return this.clientGrant(this.share?.sharing?.authenticateBy?.(matches))
  }
  // An outside client's grant, from what sharing.cjs authenticated.
  clientGrant(client){
    return client&&{id:'client:'+client.id,clientId:client.id,client:true,tools:new Set(),sessions:new Set(),control:false,allSessions:false,workspaceAccess:false,maxCalls:Infinity,calls:0}
  }
  // A worker run's own MCP attachment: the model provider working for that run connects with it
  // and gets exactly the run's tools. Each call is invoked with the grant, so the host routes it
  // through the run's broker. Lives in a private file for as long as the completion does.
  grantRun({runId,tools,descriptors=[],maxCalls=40}) {
    const token=this.grant({id:runId,tools,runId,maxCalls})
    const descriptor=path.join(this.dir,'run-'+randomUUID()+'.json')
    fs.writeFileSync(descriptor,JSON.stringify({socket:this.socket,token}),{mode:0o600})   // private by the profile's ACL on Windows
    const grant=this.grants.get(token)
    grant.descriptors=new Map(descriptors.map(tool=>[tool.name,tool]))
    return {descriptor,token,calls:()=>grant.calls,
      // The attachment of a session that goes on over several runs (a provider process kept open
      // between its turns holds it): it is the run's whose turn it is (bind), and nobody's
      // between turns (rest: no tool, so nothing runs). The tools a process was started with
      // are the ones it knows, so a bind is for the same tools.
      bind:({runId,tools,descriptors=[]})=>{grant.id=runId;grant.runId=runId;grant.tools=new Set(tools);grant.descriptors=new Map(descriptors.map(tool=>[tool.name,tool]));grant.calls=0},
      rest:()=>{grant.runId='ended';grant.tools=new Set()},
      revoke:()=>{
      this.grants.delete(token);fs.rmSync(descriptor,{force:true})
      for(const [socket,held] of this.attached)if(held===grant)socket.destroy()
    }}
  }
  // An attachment for a command Adam started (shell.cjs): a script reaches exactly these tools
  // with it, for as long as its process lives. Calls run as the owner's, as the command itself does.
  grantTools({id,tools}) {
    // workspaceAccess: these are tools on the workspace; the grant still names exactly which.
    const token=this.grant({id,tools,workspaceAccess:true})
    const descriptor=path.join(this.dir,'tools-'+randomUUID()+'.json')
    fs.writeFileSync(descriptor,JSON.stringify({socket:this.socket,token}),{mode:0o600})
    const grant=this.grants.get(token)
    return {descriptor,revoke:()=>{
      this.grants.delete(token);fs.rmSync(descriptor,{force:true})
      for(const [socket,held] of this.attached)if(held===grant)socket.destroy()
    }}
  }
  async start() {
    fs.mkdirSync(this.dir,{recursive:true,mode:0o700})
    this.socket=this.platform.ipcEndpoint(this.dir)
    this.platform.ipcPrepare(this.socket)
    this.server=net.createServer(socket=>this.connection(socket))
    await new Promise((resolve,reject)=>{ this.server.once('error',error=>reject(error.code==='EADDRINUSE'&&this.platform.windows
      ? Object.assign(Error('The local API pipe '+this.socket+' is already in use: another Adam has this book open, or another program took its name'),{code:'EADDRINUSE'})
      : error));this.server.listen(this.socket,resolve) })
    this.platform.ipcProtect(this.socket)
    const token=this.grant({id:'local-owner',tools:Object.keys(this.tools),allSessions:true,workspaceAccess:true,control:true})
    this.grants.get(token).owner=true
    this.descriptor=path.join(this.dir,'client.json')
    fs.writeFileSync(this.descriptor,JSON.stringify({socket:this.socket,token}),{mode:0o600})
  }
  // The owner's tool list changed (an external MCP server connected or went away).
  toolsChanged(){this.broadcast(s=>s.owner||s.clientId,['notifications/tools/list_changed'])}
  broadcast(match,methods){for(const s of this.sessions)if(s.protocol==='mcp'&&match(s))for(const method of methods)s.send({jsonrpc:'2.0',method})}
  dropClient(id){
    for(const s of [...this.sessions])if(s.clientId===id)s.close()
  }
  connection(socket) {
    this.connections.add(socket)
    let buffer='',queued=0,chain=Promise.resolve()
    const session=this.session({
      send:message=>{
        if(socket.destroyed) return
        if(socket.writableLength>1048576) { socket.destroy(); return }
        socket.write(JSON.stringify(message)+'\n')
      },
      close:()=>socket.destroy(),
      attached:grant=>this.attached.set(socket,grant),
    })
    socket.on('close',()=>{this.connections.delete(socket);this.attached.delete(socket);session.closed()})
    socket.on('error',()=>{})
    socket.setEncoding('utf8')
    socket.on('data',chunk=>{
      buffer+=chunk
      let i
      while((i=buffer.indexOf('\n'))>=0) {
        if(i>1048576 || ++queued>128){socket.destroy();return}
        const line=buffer.slice(0,i);buffer=buffer.slice(i+1)
        chain=chain.then(async()=>{
          let m
          try{
            m=JSON.parse(line)
            if(m.jsonrpc!=='2.0'||typeof m.method!=='string')throw Error('Invalid RPC')
          }catch(e){session.send({jsonrpc:'2.0',id:null,error:{code:-32700,message:e.message}});queued--;return}
          await session.receive(m)
          queued--
        })
      }
      if(buffer.length>1048576)socket.destroy()
    })
  }
  // One protocol session over any transport. grant/protocol may be given up front (HTTP, where
  // the bearer token is the attachment); otherwise the first message must be adam/attach.
  session({send,close,attached=()=>{},grant:given,protocol:givenProtocol}) {
    let grant=given, protocol=givenProtocol, initialized=false, clientId, hello=null
    const clientActions=new Map()
    const watched=new Set()
    const subscriptions=new Set()
    const lastSummary=new Map()
    const pendingUpdates=new Map()
    const session={send,protocol,owner:false,clientId:undefined}
    const share=this.share
    const isClient=()=>Boolean(grant?.client)
    // An outside client sees sessions only while its scope says so, and never controls them.
    const sees=()=>!isClient()||share.exposure.sessionsAllowed(grant.clientId)
    const allowed=uri=>{
      if (!grant || typeof uri!=='string') return false
      if (isClient()&&!sees()) return false
      if (uri===ROOT) return true
      const run=this.agents.addressedRun(uri)
      return Boolean(run && (grant.allSessions || isClient() || grant.sessions.has(uri) || grant.sessions.has(run.sessionUri)))
    }
    const channelList=uris=>{
      if(!Array.isArray(uris)||uris.length>128||uris.some(uri=>typeof uri!=='string'))throw Error('Invalid channel list')
      return [...new Set(uris)]
    }
    const unsupportedVersions=()=>{
      const error=Error('Supported AHP version: 1.0.0')
      error.rpcCode=-32005
      error.rpcData={supportedVersions:['1.0.0']}
      throw error
    }
    const sessionTools = new Set(['agent.status','agent.dispatch','content.read','browser.list','browser.inspect','browser.inspectElement','browser.navigate'])
    const ownerTools=()=>new Set(grant.owner?this.ownerTools():grant.tools)
    const toolAllowed=name=>ownerTools().has(name) && (grant.workspaceAccess || sessionTools.has(name))
    const action=envelope=>{
      if(protocol!=='ahp'||!allowed(envelope.channel))return
      if(watched.has(envelope.channel)||envelope.origin?.clientId===clientId)
        send({jsonrpc:'2.0',method:'action',params:envelope})
    }
    // Followers of the root learn of every change in what a session is doing: its status, its
    // state and its current activity, not only the ends of its turns.
    const changed=run=>{
      if(protocol!=='ahp'||!watched.has(ROOT)||!run?.sessionUri||!allowed(run.sessionUri))return
      const summary=this.agents.summary(run)
      const key=JSON.stringify([summary.status,summary.title,summary._meta?.['adam.state'],summary._meta?.['adam.activity']])
      if(!lastSummary.has(run.sessionUri)){lastSummary.set(run.sessionUri,key);return}
      if(lastSummary.get(run.sessionUri)===key)return
      lastSummary.set(run.sessionUri,key)
      send({jsonrpc:'2.0',method:'root/sessionSummaryChanged',params:{channel:ROOT,summary}})
    }
    const added=run=>{
      if(protocol!=='ahp'||!watched.has(ROOT)||!allowed(run.sessionUri))return
      const summary=this.agents.summary(run)
      lastSummary.set(run.sessionUri,JSON.stringify([summary.status,summary.title,summary._meta?.['adam.state'],summary._meta?.['adam.activity']]))
      send({jsonrpc:'2.0',method:'root/sessionAdded',params:{channel:ROOT,summary}})
    }
    // MCP resource updates, at most two a second per resource.
    session.updated=uri=>{
      if(protocol!=='mcp')return
      for(const subscribed of subscriptions){
        if(!(subscribed===uri||(uri.endsWith('/')&&subscribed.startsWith(uri))))continue
        if(pendingUpdates.has(subscribed))continue
        pendingUpdates.set(subscribed,setTimeout(()=>{
          pendingUpdates.delete(subscribed)
          if(subscriptions.has(subscribed))send({jsonrpc:'2.0',method:'notifications/resources/updated',params:{uri:subscribed}})
        },500))
      }
    }
    this.agents.on('action',action)
    this.agents.on('added',added)
    this.agents.on('changed',changed)
    session.closed=()=>{
      this.agents.off('action',action);this.agents.off('added',added);this.agents.off('changed',changed)
      for(const timer of pendingUpdates.values())clearTimeout(timer)
      this.sessions.delete(session)
    }
    session.close=()=>{close();session.closed()}
    this.sessions.add(session)
    const bind=(g,p)=>{
      grant=g;protocol=p;session.protocol=p;session.owner=Boolean(g.owner);session.clientId=g.clientId
    }
    if(grant)bind(grant,protocol)
    const fail=text=>({isError:true,content:[{type:'text',text}]})
    const text=value=>{const t=JSON.stringify(value??null);return t.length>MAX_RESULT?t.slice(0,MAX_RESULT)+'\n[cut: the result is '+t.length+' characters; ask for less at a time]':t}
    const handle=async m=>{
      const p=m.params||{}
      if(!grant) {
        if(m.method==='adam/hello'&&!hello){
          if(typeof p.nonce!=='string'||!NONCE.test(p.nonce))throw Error('Invalid attachment')
          hello={client:p.nonce,server:randomBytes(24).toString('base64url')}
          return {nonce:hello.server}
        }
        if(m.method!=='adam/attach'||!['mcp','ahp'].includes(p.protocol))throw Error('Invalid attachment')
        const proved=p.proof!==undefined
        if(proved&&!hello)throw Error('Invalid attachment')
        const found=proved?this.lookupProof(p.proof,'client',hello.server,hello.client):this.lookup(p.token)
        if(!found||(found.runId&&p.protocol!=='mcp'))throw Error('Invalid attachment')
        if(found.client&&p.protocol==='ahp'&&!share.exposure.sessionsAllowed(found.clientId))
          throw named('Scope denied: client '+(share.sharing.name(found.clientId)??found.clientId)+' may not see agent sessions. The owner can allow it in Settings, Sharing.',-32003)
        bind(found,p.protocol);attached(found)
        if(!proved)return {}
        const key=found.client?share.sharing.tokenHashOf?.(found.clientId):tokenKey([...this.grants].find(([,g])=>g===found)[0])
        return {proof:proofOf(key,'server',hello.client,hello.server)}
      }
      if(m.method==='initialize') {
        if(protocol==='mcp'){
          initialized=true
          const version=MCP_VERSIONS.includes(p.protocolVersion)?p.protocolVersion:MCP_VERSIONS[0]
          return {protocolVersion:version,serverInfo:{name:'Adam',version:require('../package.json').version},
            capabilities:{tools:{listChanged:true},...(isClient()?{resources:{subscribe:true,listChanged:true}}:{})},
            ...(isClient()?{instructions:'Adam workspace shared by its owner. What you can read and do is limited to the scope the owner gave this client; anything outside it answers "Scope denied".'}:{})}
        }
        if(initialized||p.channel!==ROOT||typeof p.clientId!=='string'||!p.clientId||p.clientId.length>128)
          throw Error('Invalid AHP initialization')
        if(!Array.isArray(p.protocolVersions)||!p.protocolVersions.includes('1.0.0'))unsupportedVersions()
        const uris=channelList(p.initialSubscriptions??[])
        if(!uris.every(allowed))throw Error('Scope denied')
        const snapshots=uris.map(uri=>this.agents.snapshot(uri))
        clientId=p.clientId;initialized=true
        for(const uri of uris)watched.add(uri)
        return {protocolVersion:'1.0.0',serverSeq:this.agents.seq(),snapshots}
      }
      if(!initialized && !(protocol==='ahp'&&m.method==='reconnect'))throw Error('Initialize the connection first')
      if(m.method==='ping'||m.method==='notifications/initialized'||m.method==='notifications/cancelled')return {}
      if(protocol==='mcp'&&grant.runId) {
        // Providers accept tool names of letters, digits, _ and - only; operations have dots.
        const alias=name=>name.replace(/[^A-Za-z0-9_-]/g,'_')
        if(m.method==='tools/list')return {tools:[...grant.tools].map(name=>{
          const d=grant.descriptors?.get(name)??this.describe(name)
          // One that only reads says so, so a client that runs such calls of one step side by side can.
          return d&&{name:alias(name),description:d.description,inputSchema:d.inputSchema,...(READS.test(name)?{annotations:{readOnlyHint:true}}:{})}
        }).filter(Boolean)}
        if(m.method==='tools/call') {
          const name=[...grant.tools].find(tool=>tool===p.name||alias(tool)===p.name)
          if(!name){try{this.agents?.log?.(grant.id,'event','Tool call refused '+String(p.name).slice(0,200)+': the run has no tool of that name')}catch{};return fail('Unknown tool '+p.name+'. Tools: '+[...grant.tools].map(alias).join(', '))}
          if(++grant.calls>grant.maxCalls)return fail('Too many tool calls in one turn; finish with what you have.')
          try {
            return {content:[{type:'text',text:text(await this.invoke(grant.id,name,p.arguments||{},grant))}]}
          } catch(e) {return fail(require('../agents/helpers/tool-feedback.cjs').failed(name,e))}
        }
        throw named('Method not found: '+m.method,-32601)
      }
      if(protocol==='mcp'&&isClient()) {
        const id=grant.clientId, exposure=share.exposure
        const args=p.arguments&&typeof p.arguments==='object'&&!Array.isArray(p.arguments)?p.arguments:{}
        if(m.method==='tools/list')return {tools:exposure.tools(id)}
        if(m.method==='tools/call'){
          if(typeof p.name!=='string')throw Error('Invalid tool name')
          try{return {content:[{type:'text',text:text(await exposure.callTool(id,p.name,args,(name,a,principal)=>this.invoke(principal.id,name,a,principal)))}]}}
          catch(e){if(e.rpcCode===-32001)throw e;return fail(e.message)}
        }
        if(m.method==='resources/list')return {resources:await exposure.resources(id)}
        if(m.method==='resources/templates/list')return {resourceTemplates:[]}
        if(m.method==='resources/read'){
          if(typeof p.uri!=='string')throw Error('Invalid resource')
          return exposure.read(id,p.uri,(name,a,principal)=>this.invoke(principal.id,name,a,principal))
        }
        if(m.method==='resources/subscribe'){
          if(typeof p.uri!=='string'||!exposure.canSubscribe(id,p.uri))
            throw named('Scope denied: client '+(share.sharing.name(id)??id)+' may not follow '+p.uri+'. The owner can change its scope in Settings, Sharing.',-32003)
          if(subscriptions.size>=128)throw Error('Too many subscriptions')
          subscriptions.add(p.uri);return {}
        }
        if(m.method==='resources/unsubscribe'){subscriptions.delete(p.uri);return {}}
        throw named('Method not found: '+m.method,-32601)
      }
      if(protocol==='mcp') {
        if(m.method==='tools/list')return {tools:[...ownerTools()].filter(toolAllowed).map(k=>this.tools[k]??this.describe(k)).filter(Boolean)}
        if(m.method==='tools/call' && toolAllowed(p.name)) {
          try {
            const args=p.arguments||{}
            const canReadRun=id=>{
              const run=this.agents.get(id)
              return run && (allowed(run.sessionUri)||allowed(run.chatUri))
            }
            if(p.name==='agent.status' && args.runId && !canReadRun(args.runId))throw Error('Scope denied')
            if(p.name==='agent.dispatch' && args.parentRunId && !canReadRun(args.parentRunId))throw Error('Scope denied')
            if(p.name==='content.read' && !grant.workspaceAccess && args.ref?.kind!=='worker.result')throw Error('Scope denied')
            if(p.name==='content.read' && args.ref?.kind==='worker.result' && !canReadRun(args.ref.id))throw Error('Scope denied')
            let result=await this.invoke(grant.id,p.name,args)
            if(p.name==='agent.status'&&!args.runId)result={runs:result.runs.filter(r=>canReadRun(r.runId))}
            if(p.name==='agent.dispatch'){
              grant.sessions.add(result.sessionUri);grant.sessions.add(result.chatUri)
            }
            return {content:[{type:'text',text:JSON.stringify(result??null)}]}
          }
          catch(e) {return fail(e.message)}
        }
        if(m.method==='tools/call')throw Error('Unavailable MCP tool '+p.name)
        throw named('Method not found: '+m.method,-32601)
      }
      if(m.method==='listSessions'&&p.channel===ROOT){
        if(!sees())throw named('Scope denied',-32003)
        const limit=p.limit??50
        if(!Number.isSafeInteger(limit)||limit<1||limit>200)throw Error('Invalid session limit')
        const parent=p._meta?.['adam.parentSession']
        const origin=p._meta?.['adam.origin']
        if(parent!==undefined&&(parent===ROOT||!allowed(parent)))throw Error('Scope denied')
        const parentRun=parent===undefined?undefined:this.agents.addressedRun(parent)
        const items=this.agents.summaries().filter(summary=>allowed(summary.resource)&&
          (!parentRun||this.agents.addressedRun(summary.resource).parentRunId===parentRun.runId)&&
          (origin===undefined||summary._meta?.['adam.origin']===origin))
        let offset=0
        if(p.cursor!==undefined){
          const current=items.findIndex(summary=>summary.resource===p.cursor)
          if(current<0)throw Error('Unknown session cursor')
          offset=current+1
        }
        const page=items.slice(offset,offset+limit)
        return {items:page,...(offset+limit<items.length?{nextCursor:page.at(-1).resource}:{})}
      }
      if(m.method==='reconnect'){
        if(p.channel!==ROOT||typeof p.clientId!=='string'||!p.clientId||p.clientId.length>128||
          (clientId&&clientId!==p.clientId))throw Error('Invalid AHP reconnect')
        const uris=channelList(p.subscriptions)
        const visible=uris.filter(allowed)
        const result=this.agents.replay(p.lastSeenServerSeq,visible)
        watched.clear();for(const uri of visible)watched.add(uri)
        clientId=p.clientId;initialized=true
        if(result.type==='replay')result.missing=uris.filter(uri=>!allowed(uri))
        return result
      }
      if(m.method==='dispatchAction'){
        if(!allowed(p.channel))return {}
        const run=this.agents.addressedRun(p.channel)
        if(!run||run.chatUri!==p.channel)return {}
        if(!Number.isSafeInteger(p.clientSeq)||p.clientSeq<0||!p.action||typeof p.action.type!=='string')
          throw Error('Invalid action')
        const origin={clientId,clientSeq:p.clientSeq}
        const key=String(p.clientSeq)
        const actionKey=JSON.stringify([p.channel,p.action])
        if(clientActions.get(key)===actionKey)return {}
        if(clientActions.size>=512)clientActions.delete(clientActions.keys().next().value)
        const received=p.action
        let rejection
        try{
          if(clientActions.has(key))throw Error('Client sequence was already used')
          if(!grant.control)throw Error('This attachment cannot control the session')
          const prior=this.agents.acceptedOrigin(origin)
          if(prior){
            const accepted=prior.action
            if(prior.channel!==p.channel||accepted.type!==received.type||accepted.turnId!==received.turnId||
              accepted.toolCallId!==received.toolCallId||accepted.approved!==received.approved)
              throw Error('Client sequence was already used')
            send({jsonrpc:'2.0',method:'action',params:prior})
            return {}
          }
          if(run.turnCancelOrigin?.clientId===clientId&&run.turnCancelOrigin?.clientSeq===p.clientSeq&&
            received.type==='chat/turnCancelled'&&received.turnId===run.turnId)return {}
          if(received.type==='chat/toolCallConfirmed')this.agents.confirmTool(run,received,origin)
          else if(received.type==='chat/turnCancelled')await this.agents.cancel({runId:run.runId,turnId:received.turnId},false,origin)
          else throw Error('This one-shot provider does not support the requested chat action')
        }catch(error){rejection=error.message}
        if(!clientActions.has(key))clientActions.set(key,actionKey)
        if(rejection)send({jsonrpc:'2.0',method:'action',params:{channel:p.channel,action:received,
          serverSeq:this.agents.seq(),origin,rejectionReason:rejection}})
        return {}
      }
      if(!allowed(p.channel))throw Error('Scope denied')
      if(m.method==='subscribe'){const snapshot=this.agents.snapshot(p.channel);watched.add(p.channel);return {snapshot}}
      if(m.method==='unsubscribe'){watched.delete(p.channel);return {}}
      if(m.method==='adam/cancelHandoff'&&grant.control){
        const run=this.agents.addressedRun(p.channel)
        if(!run||run.chatUri!==p.channel)throw Error('Invalid chat target')
        return this.agents.cancel({runId:run.runId,turnId:p.turnId},true)
      }
      throw Error('Unsupported session operation')
    }
    // Answers a request (or does nothing for a notification); never throws.
    session.receive=async m=>{
      try{
        const result=await handle(m)
        if(m.id!==undefined)send({jsonrpc:'2.0',id:m.id,result})
        return {result}
      }catch(e){
        const error={code:e.rpcCode??-32602,message:e.message,...(e.rpcData?{data:e.rpcData}:{})}
        if(m.id!==undefined)send({jsonrpc:'2.0',id:m.id,error})
        if(e.rpcCode===-32001)setImmediate(()=>session.close())
        return {error}
      }
    }
    return session
  }

  // ----- the loopback streamable-HTTP endpoint
  async startHttp({port=0}={}) {
    await this.stopHttp()
    const sessions=new Map()   // Mcp-Session-Id -> { session, token, stream }
    this.httpSessions=sessions
    const server=http.createServer((req,res)=>this.serveHttp(req,res,sessions).catch(()=>{if(!res.headersSent){res.writeHead(500);res.end()}}))
    server.headersTimeout=15000;server.requestTimeout=0
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve)})
    this.http=server
    return this.httpAddress()
  }
  httpAddress(){
    const address=this.http?.address()
    return address?{url:'http://127.0.0.1:'+address.port+'/mcp',port:address.port}:null
  }
  async stopHttp(){
    if(!this.http)return
    for(const entry of this.httpSessions.values()){entry.stream?.end();entry.session.closed()}
    this.httpSessions.clear()
    const server=this.http;this.http=null
    server.closeAllConnections?.()
    await new Promise(resolve=>server.close(resolve))
  }
  async serveHttp(req,res,sessions){
    const port=this.http.address().port
    const reply=(status,body,headers={})=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',...headers});res.end(body===undefined?'':JSON.stringify(body))}
    const rpcError=(status,message,code=-32600)=>reply(status,{jsonrpc:'2.0',id:null,error:{code,message}})
    // Only this computer, and never a web page: a browser sends an Origin, a rebinding attack a
    // foreign Host.
    const host=String(req.headers.host??'')
    if(![`127.0.0.1:${port}`,`localhost:${port}`].includes(host))return rpcError(403,'Forbidden host')
    if(req.headers.origin!==undefined&&!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin))return rpcError(403,'Forbidden origin')
    if(new URL(req.url,'http://x').pathname!=='/mcp')return rpcError(404,'Not found; the endpoint is /mcp')
    const auth=/^Bearer (\S+)$/.exec(String(req.headers.authorization??''))
    const grant=auth&&this.lookup(auth[1])
    if(!grant||grant.runId)return rpcError(401,'Unauthorized: send the client\'s token as Authorization: Bearer <token>',-32001)
    const sid=req.headers['mcp-session-id']
    const entry=sid&&sessions.get(String(sid))
    if(entry&&!constantEqual(entry.identity,grant.id))return rpcError(404,'Unknown session')
    if(req.method==='DELETE'){if(entry){entry.stream?.end();entry.session.closed();sessions.delete(String(sid))}return reply(204)}
    if(req.method==='GET'){
      if(!entry)return rpcError(sid?404:400,sid?'Unknown session':'Missing Mcp-Session-Id')
      entry.stream?.end()
      res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store',connection:'keep-alive'})
      res.write(': adam\n\n')
      entry.stream=res
      const keep=setInterval(()=>res.write(': keep-alive\n\n'),25000)
      req.on('close',()=>{clearInterval(keep);if(entry.stream===res)entry.stream=null})
      return
    }
    if(req.method!=='POST')return rpcError(405,'Method not allowed',-32600)
    let body=''
    for await(const chunk of req){body+=chunk;if(body.length>1048576)return rpcError(413,'Message too large')}
    let message
    try{message=JSON.parse(body)}catch{return rpcError(400,'Parse error',-32700)}
    if(!message||message.jsonrpc!=='2.0'||typeof message.method!=='string'&&message.result===undefined&&message.error===undefined)return rpcError(400,'Invalid request')
    let target=entry
    if(!target){
      if(sid)return rpcError(404,'Unknown session')
      if(message.method!=='initialize')return rpcError(400,'Missing Mcp-Session-Id; start with initialize')
      // A client that reconnects without ending its sessions does not lock itself out: when the
      // table is full, the session idle longest with no open stream makes room.
      if(sessions.size>=64){
        const idle=[...sessions.values()].filter(s=>!s.stream).sort((a,b)=>a.usedAt-b.usedAt)[0]
        if(!idle)return rpcError(503,'Too many sessions')
        idle.session.closed();sessions.delete(idle.id)
      }
      const id=randomUUID()
      target={id,identity:grant.id,stream:null,usedAt:Date.now()}
      target.session=this.session({grant,protocol:'mcp',
        send:m=>{if(m.id===undefined&&target.stream)target.stream.write('event: message\ndata: '+JSON.stringify(m)+'\n\n')},
        close:()=>{target.stream?.end();sessions.delete(id)}})
      sessions.set(id,target)
    }
    target.usedAt=Date.now()
    if(message.method===undefined||message.id===undefined){if(message.method)await target.session.receive(message);return reply(202)}
    const answer=await target.session.receive(message)
    reply(200,{jsonrpc:'2.0',id:message.id,...answer},message.method==='initialize'?{'mcp-session-id':target.id}:{})
  }
  close(){
    for(const s of this.connections)s.destroy()
    this.server?.close()
    this.stopHttp().catch(()=>{})
    if(this.descriptor)fs.rmSync(this.descriptor,{force:true})
  }
}
module.exports={LocalAPI}
