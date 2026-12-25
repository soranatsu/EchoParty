"""Local secondary separation on the six-stem estimate, using complementary STFT masks."""
from contextlib import ExitStack
import numpy as np
import soundfile as sf
from scipy.signal import stft,istft
from scipy.ndimage import gaussian_filter,uniform_filter1d,maximum_filter1d

N=4096
H=768
SR=44100
EPS=1e-10
def voice_mask(z,mag,f,t,notes):
    # Estimate a centre lead comb, preserving independent and stereo backing parts.
    f0=np.zeros(len(t))
    for a,d,n in notes:
        if a>t[-1]+.05:break
        if a+d<t[0]-.05:continue
        f0[(t>=a-.025)&(t<a+d+.025)]=440*2**((n-69)/12)
    mid=np.abs(z[0]+z[1])
    side=np.abs(z[0]-z[1])
    spread=gaussian_filter(side,(1,2))/(gaussian_filter(mid+side,(1,2))+EPS)
    harmonic=np.maximum(1,np.rint(f/np.maximum(f0,1)))
    dist=np.abs(f-f0*harmonic)
    lead=np.exp(-.5*(dist/(17+.021*f))**2)*(f0>0)
    tonal=mag/(uniform_filter1d(mag,15,axis=0)+EPS)
    stable=gaussian_filter(np.clip(tonal-1,0,1),(1,2))
    independent=(1-lead)*stable*(f0>0)*(f>110)*(f<6500)
    backing=np.clip((spread-.10)*1.65,0,1)*(.99-.52*lead)
    h=gaussian_filter(np.maximum(backing,.85*independent),(1,1.4)).astype('float32')
    return [1-h,h]

def textures(z,mag,f):
    # Coherent, phase-stable tones tend to be electronic. Bowed partials drift
    # together. Keep noisy transients and weak evidence in the residual.
    power=mag**2
    avg=uniform_filter1d(power,13,axis=1)
    stationary=np.minimum(1,np.sqrt(np.maximum(0,avg))/(mag+EPS))
    focus=mag/(uniform_filter1d(mag,17,axis=0)+EPS)
    tonal=gaussian_filter(np.clip((focus-.95)*.85,0,1),(1.15,1.6))
    coherence=np.zeros_like(power)
    for ch in z:
        diff=ch[:,1:]*np.conj(ch[:,:-1])
        coherence[:,1:]+=np.abs(uniform_filter1d(diff,17,axis=1))
    lock=np.clip(coherence/(np.maximum(avg,0)+EPS),0,1)
    lock=gaussian_filter(lock*power,(1.25,2))/(gaussian_filter(power,(1.25,2))+EPS)
    sustained=tonal*stationary*(f>=55)*(f<11000)
    pitched=np.clip(1.6*sustained,0,1)
    string_like=np.clip((.965-lock)*3.8,0,1)*(f>=120)*(f<7800)
    # Reject attacks in the string estimate.
    shape=uniform_filter1d(mag,23,axis=1)/(mag+EPS)
    string_like*=np.clip((shape-.25)*1.8,0,1)
    electronic=np.clip((lock-.64)*3.7,0,1)
    weights=np.maximum(1,string_like+electronic)
    v=gaussian_filter(pitched*string_like/weights,(.85,1.25)).astype('float32')
    s=gaussian_filter(pitched*electronic/weights,(.85,1.25)).astype('float32')
    return [1-v-s,v,s]

def separate(folder,transcribe):
    notes=transcribe(folder/'vocals.wav','vocals')
    for source,names in [('vocals',['leadvoice','harmony']),('other',['residue','strings','synth'])]:
        with ExitStack() as stack:
            x=stack.enter_context(sf.SoundFile(folder/(source+'.wav')))
            assert x.samplerate==SR and x.channels==2
            outs=[stack.enter_context(sf.SoundFile(folder/(k+'.wav'),'w',SR,2,subtype='PCM_16')) for k in names]
            block=H*320
            for start in range(0,len(x),block):
                lead=min(start,H*26)
                x.seek(start-lead)
                raw=x.read(block+lead+H*26,always_2d=True,dtype='float32').T
                if raw.shape[1]<N:raw=np.pad(raw,((0,0),(0,N-raw.shape[1])))
                f,t,z=stft(raw,SR,nperseg=N,noverlap=N-H)
                mag=np.sqrt(np.sum(np.abs(z)**2,axis=0))
                masks=voice_mask(z,mag,f[:,None],t+(start-lead)/SR,notes) if source=='vocals' else textures(z,mag,f[:,None])
                for out,m in zip(outs,masks):
                    _,y=istft(z*m,SR,nperseg=N,noverlap=N-H)
                    out.write(y[:,lead:lead+min(block,len(x)-start)].T)
