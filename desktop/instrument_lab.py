"""Offline experiment for an existing local mix. Never use the room server."""
import argparse, csv, json, struct
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly
from scipy.ndimage import median_filter
from contextlib import ExitStack

SR=44100

def worker_threads(cores):
    # Leave capacity for the room, audio callback and video decoder.
    return max(1,min(8,(cores or 4)//2))

def cuda_busy():
    # Only sample aggregate usage. No device names or process lists.
    import os,subprocess
    if os.name!="nt" or os.environ.get("CUDA_VISIBLE_DEVICES") not in (None,'0'):
        return False
    root=os.environ.get("SystemRoot")
    if not root or not Path(root).is_absolute():return False
    exe=Path(root)/'System32'/'nvidia-smi.exe'
    if not exe.is_file():return False
    try:
        util,free=map(int,subprocess.check_output(
            [str(exe),'--id=0','--query-gpu=utilization.gpu,memory.free','--format=csv,noheader,nounits'],
            stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW,timeout=1.2).split(b','))
        return util>=90 or free<1280
    except (OSError,subprocess.SubprocessError,ValueError):
        return False

def select_device(cuda):
    try:
        if not cuda.is_available():return "cpu","default"
        if cuda_busy():return "cpu","busy"
        return "cuda","default"
    except (RuntimeError,OSError):
        return "cpu","retry"

def infer_segment(torch,model,x,device,seconds):
    audio=torch.as_tensor(x.T.copy(),device=device)
    scale=audio.std(unbiased=False).clamp_min(1e-5)
    padded=torch.nn.functional.pad(audio/scale,(0,seconds*SR-audio.shape[1]))
    result=(model(padded[None])[0]*scale).cpu().numpy()
    if not np.isfinite(result).all():raise RuntimeError("Non-finite stem")
    return result

def split(src, dest, six=False):
    import os,hashlib,sys,time
    import torch
    torch.set_num_threads(worker_threads(os.cpu_count()))
    device,reason=select_device(torch.cuda)
    if six:
        root=Path(os.environ["EP_BAND"])
        sys.path.insert(0,str(root/"lib"))
        from demucs.states import load_model
        weights=root/"models"/"six.th"
        def create_model():
            if hashlib.sha256(weights.read_bytes()).hexdigest()!="34c22ccb381c6f9fdbf324f04e1e2fe21aaaf293f5ded163a162697ff9a02ddd":
                raise ValueError("Six stem model checksum failed")
            m=load_model(torch.load(weights,map_location="cpu",weights_only=False)).eval()
            if set(m.sources)!={"drums","bass","other","vocals","guitar","piano"}:raise ValueError("Unexpected stems")
            return m
    else:
        import torchaudio
        bundle=torchaudio.pipelines.HDEMUCS_HIGH_MUSDB_PLUS
        assert bundle.sample_rate==SR
        def create_model():return bundle.get_model().eval()
    def report():
        print('DEVICE',device,reason,flush=True)
    report()
    model=create_model()
    if device=='cuda':
        try:model.to(device)
        except (RuntimeError,OSError):
            device,reason='cpu','retry'
            report()
            model=create_model()
    print(device,model.sources,flush=True)
    slow=0
    with ExitStack() as stack, torch.inference_mode():
        mix=stack.enter_context(sf.SoundFile(src))
        if not len(mix) or mix.channels>2: raise ValueError("Use nonempty mono or stereo input")
        outs=[stack.enter_context(sf.SoundFile(dest/(s+".wav"),"w",SR,2,subtype="PCM_16" if six else "FLOAT")) for s in model.sources]
        # Five seconds of output, one second of context on both sides.
        prev=None
        rate=mix.samplerate
        for begin in range(0,len(mix),5*rate):
            left=max(0,begin-rate)
            mix.seek(left)
            x=mix.read(begin+6*rate-left,dtype="float32",always_2d=True)
            x=resample_poly(x,SR,rate,axis=0)
            if x.shape[1]==1: x=np.repeat(x,2,axis=1)
            start=round(begin*SR/rate)
            length=min(5*SR,round(len(mix)*SR/rate)-start)
            if length<=0: break
            off=SR if begin else 0
            # Retry the same segment on CPU before writing any of its samples.
            # Keep the previous overlap to preserve both timing and the crossfade.
            clock=time.monotonic()
            try:
                stems=infer_segment(torch,model,x,device,7 if six else 8)
            except (RuntimeError,OSError):
                if device!='cuda':raise
                device,reason='cpu','retry'
                report()
                model=create_model()
                stems=infer_segment(torch,model,x,device,7 if six else 8)
            elapsed=time.monotonic()-clock
            slow=slow+1 if elapsed>5 else 0
            if device=='cuda' and (elapsed>10 or slow>=2) and begin+5*rate<len(mix):
                device,reason='cpu','slow'
                report()
                model=create_model()
            # Crossfade two estimates of the same samples without shifting the timeline.
            if prev is not None:
                count=min(length,prev.shape[-1])
                ramp=np.linspace(0,1,count,dtype=np.float32)
                stems[:,:,off:off+count]=prev[:,:,:count]*(1-ramp)+stems[:,:,off:off+count]*ramp
            prev=stems[:,:,off+length:off+length+SR//4].copy()
            for out,stem in zip(outs,stems): out.write(stem[:,off:off+length].T)
            print(start+length, "/", round(len(mix)*SR/rate),flush=True)
    return list(model.sources)

def transcribe(src,kind,minimum=None):
    # Single strongest pitched line only. Leave weak or ambiguous frames blank.
    low,high={"bass":(28,67),"guitar":(40,88),"piano":(36,92),"vocals":(38,86),"other":(48,92)}[kind]
    if minimum is not None:low=minimum
    win=1536 if kind=="bass" else 768
    size=4096
    bins=440*2**((np.arange(low,high+1)-69)/12)*size/11025
    harmonics=np.rint(bins[:,None]*np.arange(1,5)).astype(int).clip(0,size//2)
    taper=np.hanning(win)
    scores=[]
    with sf.SoundFile(src) as audio:
        duration=len(audio)/audio.samplerate
        for base in range(0,len(audio),30*SR):
            l=max(0,base-SR)
            audio.seek(l)
            y=resample_poly(audio.read(base+31*SR-l,dtype="float32",always_2d=True).mean(1),1,4)
            first=round(base*50/SR)
            last=min(first+1500,int(np.ceil(duration*50)))
            idx=np.rint(np.arange(first,last)*220.5).astype(int)-l//4
            for frames in np.array_split(idx,max(1,len(idx)//100)):
                chunk=np.lib.stride_tricks.sliding_window_view(np.pad(y,win//2),win)[frames]
                spec=np.abs(np.fft.rfft(chunk*taper,n=size))
                power=spec[:,harmonics]@np.array([1.,.45,.26,.15])
                choice=power.argmax(1)
                strength=power.max(1)
                share=strength/np.maximum(1e-8,np.linalg.norm(spec,axis=1))
                scores.extend(zip(choice+low,strength,share))
    pitch,strength,share=np.array(scores).T
    pitch[(strength<max(.02,np.percentile(strength,95)*.09))|(share<.18)]=0
    pitch=median_filter(pitch,5,mode="nearest").astype(int)
    edges=np.r_[0,np.where(np.diff(pitch))[0]+1,len(pitch)]
    return [[round(a/50,3),round(min(b/50,duration)-a/50,3),int(pitch[a])] for a,b in zip(edges,edges[1:]) if pitch[a] and b-a>=5]

def midi(notes,path,drums=False):
    # 500 ticks per quarter at 120 BPM is a millisecond clock, no tempo inference.
    def delta(v):
        buf=[v&127]
        while v>127:
            v>>=7
            buf.insert(0,128|(v&127))
        return bytes(buf)
    buf=bytearray.fromhex('00 ff 51 03 07 a1 20')
    events=[]
    for t,d,n in notes:
        events.extend([(round(t*1000),144,n,80),(round((t+d)*1000),128,n,0)])
    cursor=0
    for tick,op,n,vel in sorted(events):
        buf+=delta(tick-cursor)+bytes([op+(9 if drums else 0),n,vel])
        cursor=tick
    buf+=bytes.fromhex('00 ff 2f 00')
    path.write_bytes(struct.pack('>4sIHHH4sI',b'MThd',6,0,1,500,b'MTrk',len(buf))+buf)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--seven',action='store_true')
    p.add_argument('--five',action='store_true')
    p.add_argument('--roles',action='store_true')
    p.add_argument("--six",action="store_true")
    p.add_argument('--pass-name',choices=['all','separate','score'],default='all')
    p.add_argument('input',type=Path)
    p.add_argument('output',type=Path)
    args=p.parse_args()
    if not args.input.is_file(): p.error("Select a local audio file")
    levels={};bp={};bass_tune=None
    if args.pass_name=='score':
        stems=['drums','bass','other','vocals','guitar','piano']
        levels=json.loads((args.output/'stage.json').read_text())
    else:
        args.output.mkdir(parents=True,exist_ok=False)
        stems=split(args.input,args.output,args.six)
    if args.six:
        import sys
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        import poly
        if args.pass_name!='score':levels['stereo']=poly.stereo(args.output,levels.setdefault('guitars',{}) if args.roles else None)
        if args.pass_name!='score':
            print('LAYERS',flush=True)
            from parts import separate
            separate(args.output,transcribe)
            levels['extendedMix']=True
        if args.pass_name=='separate':
            (args.output/'stage.json').write_text(json.dumps(levels))
            return
        import fusion
        bp=fusion.load(args.output)
        levels['dual']=bool(bp)
        levels['fusion']={}
        levels['tuning']={k:fusion.pitch_evidence(args.output,k,bp.get(k,[]),args.seven if k=='guitar' else args.five) for k in ['guitar','bass']}
        bass_tune=levels['tuning']['bass']['strings']
        stems+=['left','right']
        if levels.get('extendedMix'):stems+=['harmony','strings','synth']
    for stem in stems:
        source={'vocals':'leadvoice','other':'residue'}.get(stem,stem) if levels.get('extendedMix') else stem
        wav=args.output/(source+'.wav')
        with sf.SoundFile(wav) as audio:
            # The third strongest 250 ms window also catches short instrumental breaks.
            energy=0.0
            powers=[]
            for block in audio.blocks(blocksize=audio.samplerate//4):
                power=float(np.sum(block**2))
                energy+=power
                if len(block)>=audio.samplerate//5:powers.append(power/block.size)
            if len(powers)>=3:
                levels.setdefault('sustainedDb',{})[stem]=round(float(10*np.log10(max(1e-12,sorted(powers)[-3]))),2)
            levels[stem]=round(float(10*np.log10(max(1e-12,energy/(len(audio)*audio.channels)))),2)
        if stem in ('guitar','left','right'):
            report=levels['fusion'][stem]={}
            rows=poly.poly(args.output,stem,levels.setdefault('gestures',{}),bp.get(stem),report,levels['tuning']['guitar']['strings']) if levels[stem]>=-60 else []
            poly.output(args.output,stem,rows,levels['tuning']['guitar']['strings'][-1],args.seven)
            continue
        if stem in ('harmony','strings','synth'):
            notes=[[round(t,4),round(d,4),n] for t,d,n,v in sorted(bp.get(stem,[]))
                   if 28<=n<=100 and v>=.30 and d>=.095]
            if stem not in bp:notes=transcribe(wav,'other')
            if levels[stem]<-65:notes=[]
            (args.output/(stem+'.tab.json')).write_text(json.dumps(notes))
            if stem=='synth':(args.output/'pad.tab.json').write_text(json.dumps([r for r in notes if r[1]>=.55]))
            continue
        if args.six and stem in ('piano','drums'):
            if stem=='drums':
                notes,beat=poly.rhythm(args.output)
                levels.update(beat)
                levels['chords']=poly.harmony(args.output,beat)
            else:notes=poly.poly(args.output,stem)
            if levels[stem]<-60:notes=[]
            (args.output/(stem+'.tab.json')).write_text(json.dumps(notes))
            (args.output/(stem+'.json')).write_text(json.dumps(notes))
            if notes:midi(notes,args.output/(stem+'.mid'),stem=='drums')
            continue
        if stem not in ("vocals","bass","other","guitar","piano"): continue
        notes=[] if levels[stem]<-60 else transcribe(wav,stem,bass_tune[-1] if stem=="bass" and bass_tune else None)
        (args.output/(stem+".json")).write_text(json.dumps(notes))
        with (args.output/(stem+".csv")).open("w",newline="") as f:
            writer=csv.writer(f)
            writer.writerow(["start_s","duration_s","midi_note"])
            writer.writerows(notes)
        if stem in ('vocals','other'):(args.output/(stem+'.tab.json')).write_text(json.dumps(notes))
        if stem in ("guitar","bass"):
            import sys;sys.path.insert(0,str(Path(__file__).resolve().parent));from frets import tablature
            tablature(notes,stem,args.output,bass_tune if stem=="bass" else None)
        if notes: midi(notes,args.output/(stem+".mid"))
        print(stem,len(notes))
    (args.output/'levels.json').write_text(json.dumps(levels))
if __name__=="__main__":main()
