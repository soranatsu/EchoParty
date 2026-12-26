"""Conservative stereo guitar estimates and polyphonic TAB from existing stems."""
from pathlib import Path
import json
import numpy as np
import soundfile as sf
from scipy.signal import stft,istft,resample_poly
from scipy.ndimage import median_filter,maximum_filter1d,gaussian_filter
from contextlib import ExitStack

def stereo(folder,role_info=None):
    # Complementary masks keep centre notes shared. Never label these as two performers.
    with ExitStack() as stack:
        x=stack.enter_context(sf.SoundFile(folder/'guitar.wav'))
        sr=x.samplerate
        if role_info is not None:
            from guitar_roles import lead_side,roles
            side=lead_side(x)
            role_info.update(mode='roles',panPrior=round(side,3))
        outs=[stack.enter_context(sf.SoundFile(folder/(name+'.wav'),'w',sr,2)) for name in ('left','right')]
        panned=energy=0.
        for start in range(0,len(x),sr*12):
            before=min(start,8192)
            x.seek(start-before)
            raw=x.read(sr*12+before+8192,dtype='float32',always_2d=True).T
            raw=np.pad(raw,((0,0),(0,max(0,4096-raw.shape[1]))))
            _,_,z=stft(raw,fs=sr,nperseg=4096,noverlap=3072)
            l,r=np.abs(z)
            power=l*l+r*r
            balance=gaussian_filter(l*l-r*r,(1.25,2))/(gaussian_filter(power,(1.25,2))+1e-11)
            panned+=float(power[np.abs(balance)>.32].sum())
            energy+=float(power.sum())
            mask=roles(power,balance,sr,side) if role_info is not None else .5+.5*np.tanh(3.2*balance)
            for out,m in zip(outs,[mask,1-mask]):
                _,y=istft(z*m,fs=sr,nperseg=4096,noverlap=3072)
                out.write(y[:,before:before+min(sr*12,len(x)-start)].T)
    return round(panned/max(energy,1e-9),3)

def frames(samples,rate,piano=False,contours=None,low=40,envelopes=None):
    # Return note scores on a 25 ms grid. Require a resolved fundamental.
    x=resample_poly(samples,11025,rate)
    win=2048
    starts=np.rint(np.arange(int(np.ceil(len(x)/275.625)))*275.625).astype(int)
    waves=np.lib.stride_tricks.sliding_window_view(np.pad(x,win//2),win)[starts]
    z=np.abs(np.fft.rfft(waves*np.hanning(win),n=8192))
    keys=np.arange(32,97) if piano else np.arange(low,89)
    bins=440*2**((keys-69)/12)*8192/11025
    # Select a resolved fundamental inside each semitone, not a single FFT
    # bin. At the top of the fretboard a modest detuning spans several bins.
    ix=np.arange(len(z))[:,None]
    radius=np.ceil(bins*(2**(.5/12)-1)).astype(int)
    shift=np.arange(-radius.max(),radius.max()+1)
    candidates=np.rint(bins).astype(int)[:,None]+shift
    neighborhood=z[:,candidates]
    neighborhood[:,np.abs(shift)>radius[:,None]]=0
    idx=np.argmax(neighborhood,axis=2)+candidates[:,0]
    l,c,r=z[ix,idx-1],z[ix,idx],z[ix,idx+1]
    center=idx+np.clip(.5*(r-l)/np.maximum(2*c-l-r,1e-9),-.5,.5)
    offsets=12*np.log2(center/bins)
    resolved=(c>=l)&(c>=r)&(np.abs(offsets)<=.50)&(c>=.055*z.max(axis=1,keepdims=True))
    fundamental=np.where(resolved,c,0.)
    if contours is not None:
        # Track dominant peaks only. A pitch glide alone cannot distinguish a bend from a slide.
        a=z[:,60:850]
        j=a.argmax(1)+60
        ix=np.arange(len(j))
        l,c,r=z[ix,j-1],z[ix,j],z[ix,j+1]
        f=j+np.clip(.5*(r-l)/np.maximum(2*c-l-r,1e-9),-.5,.5)
        pitches=69+12*np.log2(f*11025/8192/440)
        pitches[(c<.16)|(c<.28*np.linalg.norm(a,axis=1))]=np.nan
        # Follow each resolved fundamental locally for vibrato even in polyphony.
        offsets[fundamental<np.maximum(.16,.18*z.max(axis=1,keepdims=True))]=np.nan
        contours.extend(np.column_stack((pitches,offsets)))
    peak=maximum_filter1d(z,5,axis=1)
    freq=np.rint(center[:,:,None]*np.arange(1,5)).astype(int).clip(0,4096)
    p=peak[np.arange(len(z))[:,None,None],freq]
    p[:,:,0]=fundamental
    if envelopes is not None:
        # Attack measurements must precede the median filter and harmonic suppression.
        envelopes.extend(p[:,:,0])
    strength=p[:,:,0]+.32*p[:,:,1]+.15*p[:,:,2]+.08*p[:,:,3]
    # An overtone without a distinct peak at f0 is not a new, lower note.
    strength*=resolved
    # Include fifth and sixth partials from saturated strings. Penalize
    # peaks less when they are offset from a true integer multiple.
    for multiple,step,amount in [(2,12,.46),(3,19,.41),(4,24,.37),(5,28,.30),(6,31,.25)]:
        cents=np.abs(1200*np.log2(center[:,step:]/(multiple*center[:,:-step])))
        penalty=amount*np.clip((36-cents)/18,.25,1.)
        if multiple in (2,3) and not piano:
            # A second string a near-octave or twelfth above a ringing note can
            # lose its own fundamental to the harmonic penalty. Look for a
            # second series, including both the second and third partials.
            lo=np.maximum(.12,fundamental[:,:-step])
            hi=p[:,step:,:]
            support=np.minimum(np.minimum(hi[:,:,0]/.38,hi[:,:,1]/.22),hi[:,:,2]/.17)/lo
            detached=np.clip((cents-2.0)/4.0,0.,1.)
            qualified=median_filter(np.clip((support-.50)/.64,0.,1.)*detached,(5,1))
            penalty*=1-.62*qualified
        strength[:,step:]=np.maximum(0,strength[:,step:]-penalty*strength[:,:-step])
    # Relative local floor follows dynamics. Require energy above nearby leakage.
    floor=maximum_filter1d(strength.max(axis=1),size=21)
    strength=median_filter(strength,(3,1))
    out=[]
    for row,near in zip(strength,floor):
        best=[]
        for i in np.argsort(-row):
            if row[i]<max(.12,near*.085,row.max()*.32):break
            if any(abs(i-j)<2 for j in best):continue
            best.append(int(i))
            if len(best)==(7 if piano else 6):break
        out.append([i+int(keys[0]) for i in best])
    return out

def gesture_hints(contours,rows,low=40):
    """Conservative candidates, never change note values or exported fingering."""
    measurements=np.array(contours)
    path=measurements[:,0]
    hints={}
    for start,duration,n,string,_ in rows:
        a=round(start*40)
        segment=measurements[a:a+min(40,round(duration*40)),n-low+1]+n
        if len(segment)>=18 and np.isfinite(segment).all() and np.max(np.abs(segment-n))<.65:
            z=segment-np.mean(segment)
            energy=np.abs(np.fft.rfft(z*np.hanning(len(z))))**2
            hz=np.fft.rfftfreq(len(z),.025)
            if .055<np.std(z)<.32 and energy[(hz>=4)&(hz<=9)].sum()>.68*energy.sum():
                hints[f'{a}:{string}']='vibrato'
        b=round((start+duration)*40)
        glide=path[max(a,b-3):b+5]
        if len(glide)<6 or not np.isfinite(glide).all() or abs(glide[0]-n)>.48:continue
        movement=glide[-1]-glide[0]
        steps=np.diff(glide)
        if 1.1<abs(movement)<5 and np.max(np.abs(steps))<1.1 and abs(movement)>.86*np.abs(steps).sum():
            hints[f'{a}:{string}']='up' if movement>0 else 'down'
    return hints

def poly(folder,stem,hints=None,events=None,report=None,tuning=None):
    tuning=tuning or [64,59,55,50,45,40]
    low=tuning[-1]
    with sf.SoundFile(folder/(stem+'.wav')) as f:
        rate=f.samplerate
        duration=len(f)/rate
        grid=[];contours=[];envelopes=[]
        # Overlap analysis windows, keeping only the core of each block.
        for start in range(0,len(f),rate*12):
            lead=min(start,rate//2)
            f.seek(start-lead)
            block=f.read(lead+rate*12+rate//2,dtype="float32",always_2d=True)
            curve=[];energy=[]
            part=frames(block.mean(axis=1),rate,stem=="piano",curve if hints is not None else None,low,energy if events else None)
            skip=round(lead*40/rate)
            end=skip+min(480,int(np.ceil((len(f)-start)*40/rate)))
            grid+=part[skip:end];contours+=curve[skip:end];envelopes+=energy[skip:end]
    # Retain runs lasting at least four frames, allowing one missing frame.
    runs=[]
    for n in (range(32,97) if stem=="piano" else range(low,89)):
        hits=np.array([n in frame for frame in grid])
        if len(hits)>2:hits[1:-1]|=hits[:-2]&hits[2:]
        edges=np.flatnonzero(np.diff(np.r_[0,hits,0]))
        for a,b in edges.reshape(-1,2):
            if b-a>=4:runs.append((int(a),int(b),n))
    if events:
        from fusion import merge
        runs=merge(runs,events,grid,low,report if report is not None else {},np.asarray(envelopes))
    groups=[]
    for a,b,n in sorted(runs):
        if not groups or a>groups[-1][0]+1:groups.append((a,[]))
        groups[-1][1].append((n,b))
    if stem=="piano":return [[a/40,round(min(duration,b/40)-a/40,3),n] for a,notes in groups for n,b in notes]
    rows=[];anchor=4;held={}
    for a,notes in groups:
        # Beam search for playable voicings without assigning two notes to a string.
        paths=[(0,[],[])]
        for n,b in sorted(notes,key=lambda z:-z[1]):
            options=[]
            for cost,used,chosen in paths:
                options.append((cost+24,used,chosen))
                for i,base in enumerate(tuning):
                    fret=n-base
                    if i in used or not 0<=fret<=24:continue
                    frets=[x[3] for x in chosen if x[3]]+([fret] if fret else [])
                    if frets and max(frets)-min(frets)>5:continue
                    score=cost+(.6*abs(fret-anchor) if fret else .5)+.1*fret
                    if i in held and held[i][0]+held[i][1]>a/40:score+=4
                    options.append((score,used+[i],chosen+[(n,b,i,fret)]))
            paths=sorted(options,key=lambda x:x[0])[:24]
        chosen=paths[0][2]
        for n,b,i,fret in chosen:
            # Do not shorten a note on a provisional string. refinger() resolves
            # real string collisions after choosing the final phrase placement.
            row=[a/40,round(min(duration,b/40)-a/40,3),n,i,fret]
            rows.append(row);held[i]=row
        if any(v[3] for v in chosen):anchor=float(np.median([v[3] for v in chosen if v[3]]))
    from frets import refinger
    rows=refinger(rows,tuning)
    if hints is not None:hints[stem]=gesture_hints(contours,rows,low)
    return rows

def output(folder,stem,rows,low=40,extended=False):
    from instrument_lab import midi
    import csv
    folder=Path(folder)
    (folder/(stem+'.tab.json')).write_text(json.dumps(rows))
    notes=[r[:3] for r in rows]
    (folder/(stem+'.json')).write_text(json.dumps(notes))
    with (folder/(stem+'.csv')).open('w',newline='') as f:
        w=csv.writer(f);w.writerow(['start_s','duration_s','midi_note']);w.writerows(notes)
    if rows:midi(notes,folder/(stem+'.mid'))
    groups={}
    for t,_,n,i,fret in rows:groups.setdefault(t,{})[i]=fret
    lowest='C C# D D# E F F# G G# A A# B'.split()[low%12]
    lines=[stem+' | lowest '+lowest+' | seconds | polyphonic estimate']
    for begin in range(0,len(groups),10):
        part=list(groups.items())[begin:begin+10]
        lines+=['','   '+''.join(f'{t:<8.2f}' for t,_ in part)]
        for i,s in enumerate([*('eBGDAE' if extended else 'eBGDA'),lowest]):
            lines.append(s+'|-' + ''.join(str(v.get(i,'')).ljust(8,'-') for _,v in part)+'|')
    (folder/(stem+'.txt')).write_text('\n'.join(lines))

def rhythm(folder):
    """Track drum transients in separate bands. BPM and first beat are estimates."""
    from scipy.signal import find_peaks,correlate
    from scipy.ndimage import maximum_filter1d
    hits=[];env=[]
    with sf.SoundFile(folder/'drums.wav') as f:
        sr=f.samplerate
        for data in f.blocks(blocksize=sr*15,always_2d=True,dtype='float32'):
            _,_,z=stft(np.pad(data.mean(1),(0,max(0,2048-len(data)))),sr,nperseg=2048,noverlap=2048-441)
            z=np.abs(z[:,:int(np.ceil(len(data)/441))])
            power=np.array([np.sqrt(np.sum(z[i:j]**2,axis=0)) for i,j in [(1,6),(6,18),(18,100),(100,230),(230,550)]])
            env.append(power)
    env=np.concatenate(env,axis=1)
    scale=np.percentile(env,98,axis=1,keepdims=True).clip(.0005)
    e=np.log1p(8*env/scale)
    delta=np.maximum(0,np.diff(e,prepend=e[:,:1],axis=1))
    flux=delta.sum(axis=0)
    centered=flux-flux.mean()
    ac=correlate(centered,centered,mode='full',method='fft')[len(flux)-1:]
    bpm=None;phase=0;confidence=0
    if len(flux)>400 and ac[0]>1e-5:
        lags=np.arange(29,94)
        k=lags[np.argmax(ac[lags]+.45*ac[lags*2]+.2*ac[lags*3])]
        confidence=float(ac[k]/ac[0])
        if confidence>.055:
            window=maximum_filter1d(flux,3)
            candidates=[]
            for per in np.arange(k-1,k+1.01,.05):
                for off in range(round(per)):
                    steps=np.arange(off,len(flux)-.5,per).round().astype(int)
                    candidates.append((window[steps[steps<len(window)]].mean(),per,off))
            _,period,phase=max(candidates)
            bpm=round(6000/period,1)
    bands=[(36,delta[0]),(38,.45*delta[1]+.55*delta[2]),(42,.4*delta[3]+.6*delta[4])]
    for n,curve in bands:
        indices=find_peaks(curve,height=max(.13,np.percentile(curve,97)*.55),distance=7,prominence=.09)[0]
        for i in indices:
            # Three onset classes only; cymbal and snare bleed can overlap.
            if n==38 and delta[0,i]>curve[i]*2:continue
            if n==42 and delta[2,i]>curve[i]*2:continue
            hits.append([round(i/100,3),.05,n])
    raw=bpm;aliases=[]
    if bpm:
        from fusion import pulse
        bpm,aliases=pulse(ac,bpm)
        if bpm!=raw:
            period=6000/bpm
            phase=max(range(round(period)),key=lambda off:window[np.arange(off,len(window),period).astype(int)].mean())
    points,ticks=local_tempo(flux,bpm,phase/100)
    if ticks:phase=ticks[0]*100
    if points and abs(points[0][1]-bpm)>.08*bpm:
        bpm=points[0][1]
        if bpm not in aliases:aliases.append(bpm)
    return sorted(hits),dict(rawBpm=raw,aliases=aliases,meters=meter_candidates(flux+delta[0],ticks),tempo=points,beats=ticks,bpm=bpm,phase=round(phase/100,3),periodicity=round(confidence,3))

def harmony(folder,beat):
    """Energy-balanced chroma with independent bass evidence, one chord per two beats."""
    sec=120/beat['bpm'] if beat['bpm'] else 1.
    common=None
    for key in ['guitar','piano','other','bass']:
        with sf.SoundFile(folder/(key+'.wav')) as f:
            if common is None:
                duration=len(f)/f.samplerate
                anchors=beat.get('beats',[])[::2]
                edges=np.array([0.]+[x for x in anchors if .12<x<duration-.12]+[duration]) if anchors else np.r_[np.arange(0,duration,sec),duration]
                common=np.zeros((len(edges)-1,12))
            layer=np.zeros_like(common)
            offset=0
            for data in f.blocks(blocksize=f.samplerate*15,always_2d=True,dtype='float32'):
                x=resample_poly(data.mean(1),11025,f.samplerate)
                hz,t,z=stft(np.pad(x,(0,max(0,4096-len(x)))),11025,nperseg=4096,noverlap=3584,nfft=8192)
                # Low B on a five-string bass is about 31 Hz. Bass partials at
                # higher frequencies should not be treated as extra chord tones.
                bins=np.where((hz>(27 if key=='bass' else 48))&(hz<(230 if key=='bass' else 1300)))[0]
                amps=np.abs(z)
                peaks=amps[bins]
                peaks*=peaks==maximum_filter1d(peaks,5,axis=0)
                j,k=np.nonzero(peaks>=np.maximum(peaks.max(axis=0)*.085,1e-5))
                if len(j):
                    m=bins[j]
                    l,c,r=amps[m-1,k],amps[m,k],amps[m+1,k]
                    center=m+np.clip(.5*(r-l)/np.maximum(2*c-l-r,1e-12),-.5,.5)
                    # A strong third partial used to turn a single pitch
                    # into a power chord. Compare peaks within this instrument
                    # and frame, before folding octaves into the same class.
                    if key!='bass':
                        sub=np.zeros_like(c)
                        for h in (3,5,7):
                            f0=np.rint(center/h).astype(int)-bins[0]
                            base=peaks[f0.clip(0,len(peaks)-1),k]
                            np.maximum(sub,np.where(f0>=0,base,0.),out=sub)
                        c=np.maximum(0.,c-.45*sub)
                    pc=np.rint(69+12*np.log2(center*11025/8192/440)).astype(int)%12
                    idx=np.searchsorted(edges[1:],t[k]+offset,side="right")
                    np.add.at(layer,(np.minimum(idx,len(layer)-1),pc),c**1.25)
                offset+=len(data)/f.samplerate
            if key=='bass':bass=layer
            else:common+=layer
    labels='C C# D Eb E F F# G Ab A Bb B'.split()
    types={'':[0,4,7],'m':[0,3,7],'5':[0,7],'7':[0,4,7,10],'m7':[0,3,7,10],
           'maj7':[0,4,7,11],'sus4':[0,5,7],'sus2':[0,2,7],'dim':[0,3,6],'aug':[0,4,8]}
    candidates=[(root,suffix,(root+np.array(ints))%12) for root in range(12) for suffix,ints in types.items()]
    chords=[]
    for i,raw in enumerate(common):
        if raw.sum()<.0001:continue
        # Compression preserves quieter thirds when the root is doubled.
        # Only give a low-note vote if there is one clearly dominant bass class.
        strength=raw.max()
        c=(raw/strength)**.54
        c[raw<strength*.062]=0.
        low=int(np.argmax(bass[i]))
        confident=bass[i,low]>=max(.0001,.035*strength,.62*bass[i].sum())
        if confident:c[low]=max(c[low],.70)
        c/=np.linalg.norm(c)
        choices=[]
        for root,suffix,idx in candidates:
            pitches=c[idx]
            if min(pitches)<.125:continue
            score=pitches.sum()/np.sqrt(len(idx))+.025*c[root]
            # Small preference for explaining a resolved third or seventh
            # instead of reducing the voicing to its loudest root and fifth.
            score+=.024*(len(idx)-2)
            if confident and root==low:score+=.045
            label=labels[root]+suffix
            if confident and low!=root and low in idx:label+='/'+labels[low]
            choices.append((float(score),label))
        if not choices:continue
        score,label=max(choices)
        if score<.76:continue
        if chords and label==chords[-1][2] and abs(chords[-1][1]-edges[i])<.01:chords[-1][1]=round(edges[i+1],3)
        else:chords.append([round(edges[i],3),round(edges[i+1],3),label])
    return chords

def local_tempo(flux,bpm,phase):
    # Local autocorrelation with continuity penalty, followed by beat alignment
    # to the onset envelope. No inference of bar boundaries or meter.
    if not bpm:return [],[]
    from scipy.signal import correlate
    from scipy.ndimage import maximum_filter1d
    points=[];prior=6000/bpm
    windows=[]
    for start in range(0,len(flux),200):
        s=flux[max(0,start-360):start+560]
        if len(s)<300:continue
        z=s-s.mean()
        ac=correlate(z,z,mode='full')[len(s)-1:]
        lags=np.arange(27,min(110,(len(s)-2)//2))
        # Test the local pulse itself as well as its multiples. A common
        # subharmonic of two different tempi can win the whole-file vote.
        ac/=max(ac[0],1e-9)
        denom=2*(2*ac[lags]-ac[lags-1]-ac[lags+1])
        periods=lags+np.where(denom>1e-9,np.clip((ac[lags+1]-ac[lags-1])/np.maximum(denom,1e-9),-.48,.48),0.)
        peaks=maximum_filter1d(ac,3)
        half=peaks[np.rint(periods/2).astype(int)]
        second=peaks[np.rint(2*periods).astype(int)]
        val=ac[lags]+.32*second
        # Resolve half-time only with a clear subdivision and strong repeat.
        reliable=(ac[lags]>.22)&(second>.20)&(half>np.maximum(.13,.35*ac[lags]))
        rank=val+reliable*.12
        slower=np.zeros_like(reliable)
        for j in np.flatnonzero(reliable):
            slower|=(np.abs(periods-2*periods[j])<1.8)&(val[j]>=.70*val)
        rank[slower]-=.36
        # Dynamic programming over overlapping windows avoids 1-2 stray
        # half-time estimates at a tempo change. Sparse windows cannot vote
        # for silence as a new pulse, so the neighbouring tempo carries over.
        periods=np.clip(periods,6000/220,6000/55)
        if val.max()<.1:rank[:]=0.
        if windows:
            prev=windows[-1]
            dist=np.abs(np.log2(periods[:,None]/prev[1][None,:]))
            cost=prev[3][None,:]-.72*dist-.29*(dist>.45)
            link=cost.argmax(axis=1)
            rank+=cost[np.arange(len(link)),link]
        else:
            rank-=.19*np.abs(np.log2(periods/prior))
            link=None
        windows.append((start,periods,val,rank,link))
    if windows:
        j=int(windows[-1][3].argmax())
        for start,periods,val,_,link in reversed(windows):
            points.append([start/100,round(6000/periods[j],1),round(max(0.,float(val[j])),3)])
            if link is not None:j=int(link[j])
        points.reverse()
    ticks=[];pos=phase*100
    env=maximum_filter1d(flux,3)
    if points and abs(points[0][1]-bpm)>.08*bpm:
        # A faster section later in the recording must not place the first beat.
        step=6000/points[0][1]
        first=env[:min(600,len(env))]
        pos=max(range(round(step)),key=lambda off:first[np.arange(off,len(first),step).astype(int)].mean())
    while pos<len(flux):
        ticks.append(round(float(pos)/100,3))
        period=6000/(points[min(int(pos/200),len(points)-1)][1] if points else bpm)
        expected=pos+period
        radius=max(2,round(period*.14))
        idx=np.arange(max(0,round(expected)-radius),min(len(env),round(expected)+radius+1))
        pos=expected
        if len(idx) and env[idx].max()>.1:
            target=idx[np.argmax(env[idx]/env[idx].max()-.8*((idx-expected)/radius)**2)]
            pos+=.66*(target-pos)
    return points,ticks



def meter_candidates(flux,beats):
    # Compare periodic accents on a warped eighth-note grid. Never write guesses to MIDI.
    if len(beats)<10:return []
    ticks=np.interp(np.arange(0,len(beats)-1,.5),np.arange(len(beats)),beats)
    strength=maximum_filter1d(flux,9)[np.clip(np.rint(ticks*100).astype(int),0,len(flux)-1)]
    forms={'4/4':8,'3/4':6,'5/4':10,'5/8':5,'7/8':7,'9/8':9,'11/8':11,'13/8':13}
    result=[]
    for center in range(0,len(ticks),8):
        lo=max(0,center-20);hi=min(len(ticks),center+28)
        z=strength[lo:hi]
        if len(z)<16 or np.std(z)<max(.03,.15*z.mean()):continue
        z=z-z.mean()
        scores=[]
        for name,n in forms.items():
            if len(z)<3*n:continue
            def match(lag):
                x,y=z[:-lag],z[lag:]
                return float(x@y/max(np.linalg.norm(x)*np.linalg.norm(y),1e-8))
            score=.7*match(n)+.3*match(2*n)
            if n%2==0 and match(n//2)>score-.06:continue
            scores.append((score,name,n))
        if not scores:continue
        scores.sort(reverse=True)
        score,name,n=scores[0]
        if score<.46 or (len(scores)>1 and score-scores[1][0]<.08):continue
        profile=np.array([z[j::n].mean() for j in range(n)])
        offset=int(np.argmax(profile))
        if profile[offset]<.6*np.std(z):continue
        first=center+(lo+offset-center)%n
        if first>=len(ticks):continue
        result.append(dict(start=round(float(ticks[center]),3),end=round(float(ticks[min(center+8,len(ticks)-1)]),3),
                           downbeat=round(float(ticks[first]),3),meter=name,score=round(score,2)))
    return result
