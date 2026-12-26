"""Cross-check local polyphonic estimates against Basic Pitch and sustained spectral evidence."""
import json
from collections import defaultdict
from bisect import bisect_left,insort
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

def load(folder):
    src=folder/'bp.json'
    if not src.exists():return {}
    try:data=json.loads(src.read_text())
    except (OSError,ValueError):return {}
    return data if all(k in data for k in ('guitar','left','right','bass')) else {}

def pitch_evidence(folder,k,events,extended=False):
    bass=k=='bass'
    low=28 if bass else 40
    strings=[43,38,33,28] if bass else [64,59,55,50,45,40]
    if extended:
        low-=5
        strings.append(low)
    # Only adjust the lowest string when repeated sub-range fundamentals have independent support.
    below=defaultdict(list);dev=[]
    with sf.SoundFile(folder/(k+'.wav')) as f:
        for t,d,n,amp in events:
            if d<.15 or amp<.30 or not low-5<=n<=83:continue
            f.seek(min(len(f),int((t+min(d*.15,.045))*f.samplerate)))
            chunk=f.read(min(13000,int(d*.78*f.samplerate)),always_2d=True,dtype='float32')
            if len(chunk)<4200:continue
            x=resample_poly(chunk.mean(1),1,4)
            y=np.abs(np.fft.rfft(x*np.hanning(len(x)),16384))
            b=440*2**((n-69)/12)*16384/11025
            i=int(round(b));radius=max(3,round(b*.022))
            j=i-radius+np.argmax(y[i-radius:i+radius+1])
            if y[j]<max(.12,.12*y.max()) or y[j]<max(y[j-1],y[j+1]):continue
            peak=j+.5*(y[j+1]-y[j-1])/max(1e-10,2*y[j]-y[j-1]-y[j+1])
            err=1200*np.log2(peak/b)
            if abs(err)>35:continue
            dev.append(err)
            if not extended and n<low and d>=.18 and amp>=.35 and max(y[2*j-4:2*j+5])>.09*y[j]:
                below[n].append(t)
    for n in sorted(below):
        if len(below[n])>=3 and max(below[n])-min(below[n])>=1.2:
            strings[-1]=n;break
    return dict(strings=strings,lowered=strings[-1]!=low,lowEvidence=sum(map(len,below.values())),
                cents=round(float(np.median(dev)),1) if len(dev)>=10 else None,observations=len(dev))

def merge(runs,events,grid,low,report,envelopes=None):
    # Frame indices use 25 ms. Both sustained and onset evidence count, independently.
    bp=defaultdict(list);by_pitch=defaultdict(list)
    for t,d,n,v in events:
        if low<=n<=88 and v>=.24:bp[n].append((round(t*40),round((t+d)*40),v))
    if not bp or not runs:return runs
    for a,b,n in runs:by_pitch[n].append((a,b))
    for items in bp.values():items.sort()
    for items in by_pitch.values():items.sort()
    def span_index(groups):
        return {n:max(e-s for s,e,*_ in items) for n,items in groups.items()}
    bp_len=span_index(bp)
    run_len=span_index(by_pitch)
    def near(groups,length,a,b,n):
        items=groups.get(n,())
        return items[bisect_left(items,(a-length.get(n,0),)):bisect_left(items,(b+1,))]
    def network(a,b,n):
        return any(abs(s-a)<=4 or min(e,b)-max(s,a)>=min(4,.45*(b-a))
                   for s,e,v in near(bp,bp_len,a-4,b+1,n))
    def lower(a,b,n):
        for step in (12,19,24,28,31,36):
            for s,e in near(by_pitch,run_len,a,a+2,n-step):
                if min(e,b)-max(s,a)>=.62*(b-a) and network(s,e,n-step):return True
        return False
    keep=[];partials=outliers=matched=0
    ordered=sorted(runs);onsets=[r[0] for r in ordered]
    for a,b,n in ordered:
        if network(a,b,n):
            matched+=1;keep.append((a,b,n));continue
        # Unconfirmed short upper partial coinciding with a verified lower fundamental.
        if b-a<=12 and lower(a,b,n):
            partials+=1;continue
        if n>=73 and b-a<=9:
            around=ordered[bisect_left(onsets,a-12):bisect_left(onsets,b+13)]
            before=[p for s,e,p in around if s<a]
            after=[p for s,e,p in around if s>=b]
            if before and after and n-max(before+after)>=10:
                outliers+=1;continue
        keep.append((a,b,n))
    # Recover brief events only with measured peaks in at least three frames.
    added=0
    for n,group in bp.items():
        for s,e,v in group:
            if e-s<4 or v<.45 or any(min(e,b)>max(s,a)-2 for a,b in near(by_pitch,run_len,s-2,e+2,n)):continue
            spans=[i for i in range(max(0,s-1),min(len(grid),e+1)) if n in grid[i]]
            if len(spans)<3 or spans[-1]-spans[0]>len(spans)+2:continue
            a,b=spans[0],spans[-1]+1
            if lower(a,b,n):continue
            keep.append((a,b,n));insort(by_pitch[n],(a,b));added+=1
            run_len[n]=max(run_len.get(n,0),b-a)
    # Split a sustained spectral run only when a second strong onset has
    # independent acoustic support. An amplitude ripple, or two overlapping
    # model windows on a held note, is insufficient by itself.
    restrikes=0
    if envelopes is not None and len(envelopes):
        adjusted=[]
        for a,b,n in keep:
            start=a
            curve=envelopes[:,n-low]
            for s,e,v in near(bp,bp_len,a,b,n):
                if s-start<4 or min(b,e)-s<4 or v<.48:continue
                if not any(left<s-2 and s-5<=right<=s+1 and conf>=.34
                           for left,right,conf in near(bp,bp_len,max(start,s-5),s+1,n)):continue
                before=max(curve[max(start,s-6):s-2],default=0.)
                after=max(curve[s+1:min(s+5,b)],default=0.)
                dip=min(curve[s-2:s+1],default=before)
                if min(before,after)<.12 or dip>.73*min(before,after):continue
                adjusted.append((start,s,n));start=s;restrikes+=1
            adjusted.append((start,b,n))
        keep=adjusted
    report.update(candidates=len(runs),confirmed=matched,partials=partials,outliers=outliers,
                  recovered=added,restrikes=restrikes)
    return keep or runs

def pulse(ac,bpm):
    # Resolve beat-level aliases using the pulse, subdivisions and repeated multiples.
    lag=6000/bpm
    def strength(t):
        i=int(round(t))
        return float(max(ac[i-1:i+2])/ac[0]) if 2<=i<len(ac)-1 else 0.
    ref=strength(lag)
    candidates=[]
    for ratio in (.5,2/3,1,1.5,2,3):
        rate=bpm*ratio
        if not 55<=rate<=220:continue
        period=lag/ratio
        half,one,two,three=[strength(period*k) for k in (.5,1,2,3)]
        if ratio!=1 and (one<max(.11,.66*ref) or two<.45*ref):continue
        stable=half>max(.085,.36*ref)
        candidates.append((rate,stable,one+.45*two+.2*three,ratio))
    good=[c for c in candidates if c[1]]
    best=max(good,key=lambda c:c[0]) if good else None
    return (round(best[0],1) if best else bpm),[round(c[0],1) for c in candidates]
