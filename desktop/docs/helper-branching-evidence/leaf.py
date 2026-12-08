"""One Claude anchor, sibling forks that should leave no transcript files."""
import json,os,pathlib,re,shutil,subprocess,tempfile,time,uuid
from probe import record,emit
with tempfile.TemporaryDirectory(prefix='adamleaf') as wd:
    folder=pathlib.Path(wd); project=pathlib.Path(os.environ.get('CLAUDE_CONFIG_DIR',str(pathlib.Path.home()/'.claude')))/'projects'/re.sub(r'[^a-zA-Z0-9-]','-',wd)
    assert not project.exists()
    parent=str(uuid.uuid4()); marker=uuid.uuid4().hex[:16]
    emit('claude',experiment='private sibling',marker=marker)
    try:
        for i in range(3):
            sid=str(uuid.uuid4()) if i else parent
            args=['claude','-p','--model','sonnet','--tools','','--setting-sources','','--strict-mcp-config','--output-format','json','--session-id',sid]
            if i:args+=['--resume',parent,'--fork-session','--no-session-persistence']
            prompt=[record(uuid.uuid4().hex)+'\nReply READY.', 'Latest shared fact: shelf 51. The private sibling marker is '+marker+'. Reply only 51.', 'Latest shared fact: shelf 52. Answer with the latest shelf number followed by the private sibling marker if you have seen it, otherwise UNKNOWN.'][i]
            start=time.monotonic();p=subprocess.run(args,input=prompt,text=True,cwd=wd,capture_output=True,timeout=80)
            if p.returncode:raise RuntimeError((p.stderr or p.stdout)[:200])
            x=json.loads(p.stdout)
            emit('claude',label='anchor' if not i else f'static anchor leaf {i}',ms=round(1000*(time.monotonic()-start)),answer=x['result'][:100],usage=x['usage'],sessionIdMatched=x['session_id']==sid,parentFile=(project/(parent+'.jsonl')).is_file(),ownFile=(project/(sid+'.jsonl')).is_file())
    finally:
        if project.exists():shutil.rmtree(project)
