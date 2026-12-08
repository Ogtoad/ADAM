"""Append the same growing call log under different session policies."""
import os,pathlib,subprocess,tempfile,time,uuid,json
from probe import Server,record,emit
from concurrent.futures import ThreadPoolExecutor

def run_codex(tmp):
    profile=tmp/'profile';profile.mkdir(mode=0o700)
    (profile/'auth.json').symlink_to(pathlib.Path(os.environ.get('CODEX_HOME',pathlib.Path.home()/'.codex'))/'auth.json')
    s=Server(tmp,profile)
    try:
        # Keep the dynamic tools on the forks, as Adam does with its MCP tool attachment.
        tools=[dict(name=f'shelf_{i}',description=('Find a synthetic entry in the shelf catalogue by its reference number. '*9),inputSchema={'type':'object','properties':{'ref':{'type':'integer'}}}) for i in range(60)]
        opts=dict(model='gpt-6.2-astra',cwd=str(tmp),sandbox='read-only',approvalPolicy='never',dynamicTools=tools)
        def new(e):return s.request('thread/start',{**opts,'ephemeral':e})['thread']['id']
        opts_fork={k:v for k,v in opts.items() if k!='dynamicTools'}
        def fork(t):return s.request('thread/fork',{**opts_fork,'threadId':t,'ephemeral':True,'excludeTurns':True})['thread']['id']
        base={k:new(k=='memory') for k in ['primed','unprimed','memory']}
        s.turn(base['primed'],'Reply only READY. Do not call tools.','growing prime cost')
        initial=record(uuid.uuid4().hex)
        for t in base.values():s.inject(t,initial)
        parts=[initial]
        for i,order in enumerate([['memory','primed','fresh','unprimed'],['unprimed','fresh','primed','memory'],['fresh','memory','unprimed','primed']]):
            delta=f'The latest shared shelf number is {391+i}.'
            parts.append(delta)
            for k in order:
                if k=='fresh':
                    t=new(True)
                    for part in parts:s.inject(t,part)
                else:
                    s.inject(base[k],delta)
                    t=base[k] if k=='memory' else fork(base[k])
                s.turn(t,'Reply only with the latest shared shelf number.',f'growing {k} {i}')
        rows=s.request('thread/list',{'sourceKinds':['appServer'],'limit':100})['data']
        emit('codex',label='stored during test',found={k:any(r['id']==t for r in rows) for k,t in base.items()})
        for k in ['primed','unprimed']:s.request('thread/delete',{'threadId':base[k]})
        rows=s.request('thread/list',{'sourceKinds':['appServer'],'limit':100})['data']
        emit('codex',label='stored after cleanup',count=len(rows))
    finally:s.p.terminate();s.p.wait(timeout=10)

def run_claude(tmp):
    import shutil
    project=pathlib.Path.home()/'.claude'/'projects'/str(tmp).replace('/','-')
    if project.exists():raise RuntimeError('Expected fresh workspace')
    def ask(label,msg,flags):
        start=time.monotonic()
        p=subprocess.run(['claude','-p','--model','sonnet','--output-format','json','--strict-mcp-config','--setting-sources','','--tools','','--system-prompt','Answer with the requested number only.',*flags],input=msg,text=True,cwd=tmp,capture_output=True,timeout=75)
        if p.returncode:raise RuntimeError((p.stderr or p.stdout)[:300])
        x=json.loads(p.stdout);emit('claude',label=label,ms=round(1000*(time.monotonic()-start)),answer=x.get('result','')[:64],models=list(x.get('modelUsage',{})),usage=x['usage'])
    try:
        parts=[record(uuid.uuid4().hex)]; prev=None
        for i in range(3):
            parts.append(f'The latest shared shelf number is {391+i}.')
            prompt='Reply only with the latest shared shelf number.'
            child=str(uuid.uuid4())
            for mode in (['chain','fresh'] if i%2==0 else ['fresh','chain']):
                if mode=='fresh':ask(f'growing fresh {i}','\n\n'.join(parts+[prompt]),['--no-session-persistence'])
                else:ask(f'growing chain {i}','\n\n'.join((parts if not prev else parts[-1:])+[prompt]),(['--resume',prev,'--fork-session'] if prev else [])+['--session-id',child])
            prev=child
    finally:
        if project.exists():shutil.rmtree(project)

def execute(fn):
    with tempfile.TemporaryDirectory(prefix='adamgrow') as d:fn(pathlib.Path(d))
if __name__=='__main__':
    with ThreadPoolExecutor(2) as pool:
        for fut in [pool.submit(execute,fn) for fn in (run_codex,run_claude)]:fut.result()
