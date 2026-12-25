"""Compare an EchoParty project with user-supplied, time-aligned CSV notes."""
import argparse,csv,json,struct,math
from collections import defaultdict

def score(predicted,reference,tolerance=.05):
    if not reference:raise ValueError('No reference events')
    if any(not math.isfinite(t) or not 0<=p<=127 for t,p in predicted+reference):
        raise ValueError('Invalid time or pitch')
    def group(rows):
        by=defaultdict(list)
        for t,n in sorted(rows):by[n].append(t)
        return by
    count=0
    pred=group(predicted)
    for n,times in group(reference).items():
        i=0
        for t in times:
            while i<len(pred[n]) and pred[n][i]<t-tolerance-1e-9:i+=1
            if i<len(pred[n]) and pred[n][i]<=t+tolerance+1e-9:
                i+=1
                count+=1
    return dict(matched=count,predicted=len(predicted),reference=len(reference),
                precision=count/max(len(predicted),1),recall=count/len(reference),
                F1=2*count/(len(reference)+len(predicted)))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('project')
    p.add_argument('csv')
    p.add_argument('track',choices=['guitar','left','right','bass','piano','drums','vocals'])
    p.add_argument('--offset',type=float,default=0,help='seconds added to reference times')
    a=p.parse_args()
    with open(a.project,'rb') as f:
        if f.read(8)!=b'ECHOBND1':p.error('Invalid project')
        size=struct.unpack('<I',f.read(4))[0]
        if not 0<size<=32000000:p.error('Invalid project header')
        data=json.loads(f.read(size))
    with open(a.csv,encoding='utf-8-sig',newline='') as f:
        ref=[(float(r['time'])+a.offset,int(r['midi'])) for r in csv.DictReader(f)]
    print(json.dumps(score([(r[0],r[2]) for r in data['notes'][a.track]],ref),indent=2))
