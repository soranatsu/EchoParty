"""Soft guitar role estimates. No performer identification."""
import numpy as np
from scipy.ndimage import gaussian_filter,maximum_filter1d,uniform_filter1d

def lead_side(src):
    # One pan prior per song. Compare sustained midrange to low-string energy.
    energy=np.zeros((2,2))
    freq=np.fft.rfftfreq(4096,1/src.samplerate)
    bands=[(freq>=70)&(freq<225),(freq>=290)&(freq<960)]
    for block in src.blocks(blocksize=4096*80,dtype='float32',always_2d=True):
        frames=block[:len(block)//4096*4096].reshape(-1,4096,2)
        if not len(frames):continue
        spectrum=np.abs(np.fft.rfft(frames*np.hanning(4096)[None,:,None],axis=1))
        for i,mask in enumerate(bands):
            energy[i]+=np.minimum(spectrum[1:,mask],spectrum[:-1,mask]).sum((0,1))
    src.seek(0)
    ratio=np.log((energy[1]+1e-6)/(energy[0]+1e-6))
    return float(np.tanh(2*(ratio[0]-ratio[1])))

def roles(power,balance,sr,prior):
    # A persistent ridge above a local noise floor is more likely to carry a melody.
    mag=np.sqrt(power)
    freq=np.arange(len(mag))*sr/4096
    smooth=gaussian_filter(mag,(.65,1))
    body=uniform_filter1d(smooth,11,axis=1)
    focus=smooth/(uniform_filter1d(smooth,13,axis=0)+1e-7)
    steady=np.minimum(1,body/(smooth+1e-7))
    pitch=np.tanh(np.log2(np.maximum(freq,55)/260)*1.7)[:,None]
    evidence=1.35*pitch+1.2*(steady-.75)+.6*np.clip(focus-1.7,-1,1)
    # Share the fundamental's role with its distortion products, including high partials.
    w=np.zeros_like(mag)
    vote=np.zeros_like(mag)
    roots=maximum_filter1d(smooth,3,axis=0)
    for h in range(1,9):
        idx=np.rint(np.arange(len(freq))/h).astype(int)
        weight=roots[idx]*((freq[idx]>=62)&(freq[idx]<=1350))[:,None]/np.sqrt(h)
        if h>1:weight*=np.exp(-2*np.abs(balance-balance[idx]))
        w+=weight
        vote+=weight*evidence[idx]
    score=vote/(w+1e-7)
    score+=2.7*prior*balance
    return .5+.498*np.tanh(2.7*gaussian_filter(score,(.9,1.6)))
