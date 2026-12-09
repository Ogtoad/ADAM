// Exercise the main checkout's provider adapter with a stable synthetic MCP server.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const tools = Array.from({length: 80}, (_,i) => ({
  name: 'catalogue_lookup_' + i,
  description: 'Read one entry of the synthetic catalogue given its shelf number. '.repeat(8),
  inputSchema: {type:'object',properties:{shelf:{type:'integer'}}},
}));
if (process.argv[2] === 'mcp') {
  require('node:readline').createInterface({input:process.stdin}).on('line', line=>{
    const msg=JSON.parse(line);
    if(msg.id==null)return;
    const result=msg.method==='initialize'?{protocolVersion:msg.params.protocolVersion,serverInfo:{name:'catalogue',version:'1'},capabilities:{tools:{}}}
      :msg.method==='tools/list'?{tools}:msg.method==='tools/call'?{content:[{type:'text',text:'unused'}]}:{};
    console.log(JSON.stringify({jsonrpc:'2.0',id:msg.id,result}));
  });
} else main().catch(e=>{console.error(e.message);process.exitCode=1;});
async function main(){
  const checkout=process.env.ADAM_CHECKOUT || '/home/toad/Documents/Projects/harness-workspace';
  const {createModels}=require(path.join(checkout,'desktop/agents/providers/models.cjs'));
  const {Codex}=require(path.join(checkout,'desktop/agents/voice/codex.cjs'));
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'adam-adapter-'));
  const profile=path.join(tmp,'profile');fs.mkdirSync(profile);fs.symlinkSync(path.join(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'),'auth.json'),path.join(profile,'auth.json'));
  const emit=x=>{console.log(JSON.stringify(x));fs.appendFileSync(path.join(__dirname,'adam.jsonl'),JSON.stringify(x)+'\n');};
  const metrics=[];
  const models=createModels({stateDir:tmp,cacheMetrics:{record:s=>metrics.push(s)},codexClient:()=>{
    const s=new Codex(profile);
    s.on('notice',(method,p)=>{if(method==='thread/tokenUsage/updated')emit({rpc:'usage',id:p.threadId,usage:p.tokenUsage.last});});
    const original=s.request.bind(s);s.request=async(method,params)=>{const r=await original(method,params);
      if(['thread/start','thread/fork','thread/delete'].includes(method))emit({rpc:method,id:r.thread?.id||params.threadId,ephemeral:r.thread?.ephemeral});
      return r;};return s;
  }});
  try {
    const record=['Notebook '+crypto.randomUUID()+'\n'+Array.from({length:650},(_,i)=>'Entry '+i+': shelf '+(i%23)+' was checked and the catalogue entry remains unchanged.').join('\n')];
    for(let i=0;i<3;i++){
      record.push('Latest shared shelf number: '+(391+i));
      for(const mode of (i%2?['fresh','fork']:['fork','fresh'])){
        const before=Date.now();const out=await models.complete({role:'assistant',provider:'codex',model:'gpt-6.2-astra',system:'Answer with the requested shelf number only. No tools are needed.',prompt:'Give the latest shared shelf number.',tools,mcpServer:()=>({command:process.execPath,args:[__filename,'mcp']}),workspace:tmp,warm:true,record:[...record],base:mode==='fork'?'probe':null});
        emit({mode,i,ms:Date.now()-before,answer:out.text,metric:metrics.at(-1)});
      }
    }
  }finally{await models.close();fs.rmSync(tmp,{recursive:true,force:true});}
}
