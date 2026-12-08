"""Run from a signed-in Codex/Claude environment. Uses synthetic text and a temporary workspace."""
import argparse, json, os, pathlib, shutil, subprocess, tempfile, time, uuid
from contextlib import contextmanager

HERE = pathlib.Path(__file__).resolve().parent
def emit(provider, **data):
    line = json.dumps(data)
    print(provider, line, flush=True)
    with (HERE / (provider + '.jsonl')).open('a') as out:
        print(line, file=out)

def record(nonce):
    return 'Synthetic call notebook ' + nonce + '\n' + '\n'.join(
        f'Entry {i}: catalogue item {i * 17}, shelf {i % 23}, inspected and returned unopened.' for i in range(650))
ASK = 'Reply only OK.'
CHECK = 'From your conversation history alone, return the value of the private branch marker, or UNKNOWN if absent. Do not use any tools.'

class Server:
    def __init__(self, cwd, profile):
        self.p = subprocess.Popen(['codex','app-server'], env={**os.environ,'CODEX_HOME':str(profile)}, cwd=cwd,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.n = 0
        self.request('initialize', {'clientInfo':{'name':'branch_probe','version':'1'},'capabilities':{'experimentalApi':True}})
        self.send({'method':'initialized'})
    def send(self, data):
        print(json.dumps(data), file=self.p.stdin, flush=True)
    def read(self):
        line = self.p.stdout.readline()
        if not line: raise RuntimeError('app-server closed')
        return json.loads(line)
    def request(self, method, params):
        self.n += 1
        self.send(dict(id=self.n,method=method,params=params))
        while True:
            r = self.read()
            if r.get('id') == self.n:
                if 'error' in r: raise RuntimeError(r['error'])
                return r['result']
    def turn(self, thread, prompt, label):
        start = time.monotonic()
        self.request('turn/start', {'threadId':thread,'input':[{'type':'text','text':prompt}],'effort':'low'})
        answer = ''; usage = {}; error = None
        while True:
            r = self.read(); method=r.get('method'); args=r.get('params',{})
            if args.get('threadId') != thread: continue
            if method == 'thread/tokenUsage/updated': usage=args['tokenUsage']['last']
            if method == 'item/completed' and args['item']['type']=='agentMessage': answer=args['item']['text']
            if method == 'error': error=args.get('error',{}).get('message','error')
            if method == 'turn/completed':
                if args['turn']['status'] != 'completed': raise RuntimeError(str(error or args['turn'].get('error')))
                break
        emit('codex',label=label,ms=round(1000*(time.monotonic()-start)),answer=answer[:100],**usage)
    def inject(self,t,txt):
        self.request('thread/inject_items',{'threadId':t,'items':[{'type':'message','role':'developer','content':[{'type':'input_text','text':txt}]}]})

def codex(tmp):
    profile=tmp/'profile'; profile.mkdir(mode=0o700)
    # Isolate all generated threads in a disposable profile. Use the existing login.
    (profile/'auth.json').symlink_to(pathlib.Path(os.environ.get('CODEX_HOME',pathlib.Path.home()/'.codex'))/'auth.json')
    s=Server(tmp,profile)
    try:
        # Synthetic tool schemas put a long stable tool prefix in the same position as Adam's tools.
        tools=[dict(name=f'catalogue_lookup_{i}',description=('Look up an imaginary catalogue entry by shelf number and return its description. '*10),
                    inputSchema={'type':'object','properties':{'shelf':{'type':'integer'}}}) for i in range(80)]
        common=dict(model='gpt-6.2-astra',cwd=str(tmp),sandbox='read-only',approvalPolicy='never',dynamicTools=tools)
        def new(e):return s.request('thread/start',{**common,'ephemeral':e})['thread']['id']
        def fork(t):return s.request('thread/fork',{'threadId':t,'ephemeral':True,'excludeTurns':True})['thread']['id']
        text=record(uuid.uuid4().hex)
        answer=uuid.uuid4().hex[:16]
        emit('codex',private_marker=answer,model=common['model'],tools=len(tools))
        for mode in ['fresh','unprimed','primed']:
            base=None if mode=='fresh' else new(False)
            if mode=='primed':s.turn(base,ASK,'prime cost')
            if base:s.inject(base,text)
            for i in range(3):
                child=fork(base) if base else new(True)
                if i and base:s.inject(child,'Follow-up '+str(i))
                if not base:s.inject(child,text+ ('\nFollow-up '+str(i) if i else ''))
                prompt=ASK
                if mode=='primed' and i==0:prompt='The private branch marker is '+answer+'. Reply only OK.'
                if mode=='primed' and i==1:prompt=CHECK
                s.turn(child,prompt,mode+' '+str(i))
                if mode=='primed' and i==0:s.turn(child,CHECK,'same child positive control')
            if base:s.request('thread/delete',{'threadId':base})
    finally:s.p.terminate();s.p.wait(timeout=10)

def claude(tmp):
    marker=uuid.uuid4().hex[:16]
    text=record(uuid.uuid4().hex); markerfile=tmp/'private.txt'; markerfile.write_text('The private branch marker is '+marker)
    emit('claude',private_marker=marker,model='sonnet')
    path=pathlib.Path.home()/'.claude'/'projects'/str(tmp).replace('/','-')
    if path.exists():raise RuntimeError('Expected fresh workspace')
    def ask(label,msg,flags):
        start=time.monotonic()
        p=subprocess.run(['claude','-p','--model','sonnet','--output-format','json','--strict-mcp-config','--setting-sources','','--tools','Read','--allowedTools','Read',*flags],
                         input=msg,text=True,cwd=tmp,capture_output=True,timeout=75)
        if p.returncode:raise RuntimeError((p.stderr or p.stdout)[:350])
        x=json.loads(p.stdout)
        emit('claude',label=label,ms=round(1000*(time.monotonic()-start)),answer=x.get('result','')[:130],models=list(x.get('modelUsage',{})),usage=x.get('usage',{}))
    try:
        a,b,c=(str(uuid.uuid4()) for _ in range(3))
        ask('parent and private tool read',text+'\nRead private.txt with Read and reply only OK. Do not repeat its contents.',['--session-id',a])
        markerfile.unlink()
        for i in range(2):
            ask('fresh '+str(i),text+'\n'+CHECK,['--no-session-persistence'])
            ask('fork '+str(i),CHECK,['--resume',[a,b][i],'--fork-session','--session-id',[b,c][i]])
        ask('ephemeral leaf',CHECK,['--resume',a,'--fork-session','--no-session-persistence'])
    finally:
        if path.exists():shutil.rmtree(path)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('provider',choices=['claude','codex']);args=parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='adambranch') as temp:
        (codex if args.provider=='codex' else claude)(pathlib.Path(temp))
