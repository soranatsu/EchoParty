"""Independent, synthetic events. Change directory/seed for paired comparisons. No songs."""
import sys,time,importlib.util
from pathlib import Path
from collections import Counter
import numpy as np
def load(folder):
    spec=importlib.util.spec_from_file_location("transcription",Path(folder)/'desktop/poly.py')
    obj=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj

def signal(key,rng,interval,dirt,kind,sr):
    t=np.arange(round(sr*.72))/sr
    lower=rng.uniform(-.09,.09)
    x=.0006*rng.standard_normal(len(t))
    for step in ([0,interval] if interval else [0]):
        u=lower if not step or kind=='together' else rng.uniform(-.12,.12)
        rise=rng.uniform(.02,.045) if not step or kind!='restrike' else rng.uniform(.087,.155)
        gate=np.clip(np.minimum(t-rise,.7-t)*62,0,1)*np.exp(-(t-rise)*rng.uniform(.35,2.5))
        hz=440*2**((key+step+u-69)/12)
        ph=2*np.pi*t*hz
        if kind=='vibrato':
            hzmod=rng.uniform(4.5,7.6)
            ph+=hz*(.13*np.log(2)/12)*np.sin(2*np.pi*hzmod*t)/hzmod
        partials=rng.uniform(.3,1.3,12)
        partials[0]=1
        if kind=='twang':partials[1:3]=rng.uniform(.6,1.12,2)
        raw=sum(am*np.sin(k*ph+rng.uniform(-np.pi,np.pi))/(k**.85) for k,am in enumerate(partials,1))
        if dirt:raw=np.tanh(raw*rng.uniform(1.2,3.8)+rng.uniform(-.19,.19))
        x+=gate*.12*raw*(rng.uniform(.69,1.20) if step else 1)
    return x

def check(src,seed,count):
    model=load(src)
    rng=np.random.default_rng(seed)
    groups=Counter(); total=Counter()
    tic=time.perf_counter()
    for interval in [0,7,12,19]:
        rows=Counter()
        for kind in ['together','restrike','vibrato','twang']:
            for i in range(count):
                root=int(rng.integers(35,min(71,89-interval)))
                sr=[24000,44100,48000][i%3]
                truth={root,root+interval}
                signal_in=signal(root,rng,interval,i%2,kind,sr)
                pred=Counter(k for chord in model.frames(signal_in,sr,low=35)[8:23] for k in chord)
                result={n for n,cnt in pred.items() if cnt>=6}
                rows.update({'events':1,'correct':int(result==truth),'fp':len(result-truth),'fn':len(truth-result),'tp':len(truth&result)})
                groups[(kind,i%2)]+=int(result==truth)
        print('case',interval,dict(rows),flush=True);total.update(rows)
    print('total',dict(total),'F1',round(2*total['tp']/(2*total['tp']+total['fp']+total['fn']),4),'time',round(time.perf_counter()-tic,2))
    print('groups',sorted(groups.items()))
    return total

if __name__=='__main__':
    if len(sys.argv)>1:
        check(sys.argv[1],int(sys.argv[2]),int(sys.argv[3]))
    else:
        stats=check('.',381552,50)
        assert stats['events']==800 and stats['fp']<=6 and stats['fn']<=72,stats
