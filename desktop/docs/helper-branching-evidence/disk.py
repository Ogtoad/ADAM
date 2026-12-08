"""Check actual rollout files separately from app-server listing filters."""
from probe import Server,emit
from pathlib import Path
import tempfile,time
with tempfile.TemporaryDirectory(prefix='adamdsk') as d:
    p=Path(d)/'profile';p.mkdir()
    s=Server(d,p)
    try:
        ids={}
        for tag in ['saved','memory']:
            t=s.request('thread/start',{'ephemeral':tag=='memory','sandbox':'read-only','approvalPolicy':'never'})['thread']['id'];ids[tag]=t
            s.inject(t,'Synthetic sample')
        ids['leaf']=s.request('thread/fork',{'threadId':ids['saved'],'ephemeral':True,'excludeTurns':True})['thread']['id']
        s.inject(ids['leaf'],'Synthetic branch sample')
        time.sleep(1)
        def files():return {k:len(list(p.rglob('rollout-*'+t+'*.jsonl'))) for k,t in ids.items()}
        emit('codex',label='rollouts before cleanup',files=files())
        s.request('thread/delete',{'threadId':ids['saved']})
        emit('codex',label='rollouts after cleanup',files=files())
    finally:s.p.terminate();s.p.wait(timeout=10)
