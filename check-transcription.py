"""Small synthetic controls. No song files, public audio, model, or downloads required."""
from pathlib import Path
from tempfile import TemporaryDirectory
import itertools
import sys
import os

import numpy as np
import soundfile as sf

base=Path(sys.argv[1] if len(sys.argv)>1 else '.')
sys.path.insert(0,str(base/'desktop'))
import frets,poly,fusion

# Each independent 1 s window is a separate theory exercise, with a gap at both ends.
SR=44100
t=np.arange(SR)/SR
def tone(n,v=1,detune=0):
    hz=440*2**((n-69+detune/100)/12)
    ph=t*(2*np.pi*hz)
    return v*(np.sin(ph)+.17*np.sin(2*ph)+.08*np.sin(3*ph))

def test_chords(folder):
    labels='C C# D Eb E F F# G Ab A Bb B'.split()
    examples=[('',[0,4,7]),('m',[0,3,7]),('5',[0,7]),('7',[0,4,7,10]),
              ('m7',[0,3,7,10]),('maj7',[0,4,7,11]),('sus4',[0,5,7]),
              ('sus2',[0,2,7]),('dim',[0,3,6]),('aug',[0,4,8]),('',[0,4,7])]
    inputs={k:[] for k in ('guitar','piano','other','bass')}
    expected=[]
    for i,((suffix,steps),key) in enumerate(itertools.product(examples,(0,2,5,9))):
        inverted=i>=len(examples)*4-4
        bass=4 if inverted else 0
        detune=[0,8,-10,0][key%4]
        voiced=sum(tone(48+key+step,.078,detune) for step in steps)
        gate=np.clip((.43-abs(t-.5))*24,0,1)
        inputs['guitar'].append(voiced*gate)
        inputs['bass'].append(tone(36+key+bass,.18 if key%2 else .078,detune)*gate)
        inputs['piano'].append(0*gate)
        inputs['other'].append(0*gate)
        expected.append(labels[key]+suffix+('/'+labels[(key+bass)%12] if bass else ''))
    for key,x in inputs.items():
        sf.write(folder/(key+'.wav'),np.concatenate(x),SR, subtype='FLOAT')
    timeline=poly.harmony(folder,{'bpm':120})
    guesses=[next((name for a,b,name in timeline if a<=i+.5<b),None) for i in range(len(expected))]
    misses=[(e,g) for e,g in zip(expected,guesses) if e!=g]
    print('chord controls',len(expected)-len(misses),'/',len(expected),'misses',misses[:12],flush=True)
    return len(misses)

def test_finger():
    tuning=[64,59,55,50,45,40]
    # A low and very high simultaneous pitch cannot fit one hand. This isolated
    # group should not disable refingering in the rest of the phrase.
    rows=[[0,.2,50,3,0],[.2,.15,55,5,15],[.37,.2,52,3,2],
          [2,.5,41,5,1],[2,.5,88,0,24],[4,.2,50,3,0],[4.2,.15,55,5,15]]
    improved=frets.refinger(rows,tuning)
    assert [r[:3] for r in rows]==[r[:3] for r in improved]
    print('isolated stretch, surrounding two frets',[improved[i][4] for i in (1,6)])
    rng=np.random.default_rng(75301)
    for tuning in [tuning,tuning+[35],[43,38,33,28],[43,38,33,28,23]]:
        rows=[]
        for i in range(135):
            anchor=int(rng.integers(1,17))
            for string in rng.choice(len(tuning),int(rng.integers(1,4)),False):
                fret=anchor+int(rng.integers(5))
                rows.append([i*.15,.4,tuning[string]+fret,int(string),fret])
        output=frets.refinger(rows,tuning)
        assert len(rows)==len(output)
        assert len(set((r[0],r[3]) for r in output))==len(rows)
        for a,b in zip(rows,output):
            assert a[0]==b[0] and a[2]==b[2] and tuning[b[3]]+b[4]==b[2] and 0<b[1]<=a[1]+1e-4
            assert 0<=b[4]<=24
    return max(improved[i][4] for i in (1,6))

def test_restrike(folder):
    guide=[[.06,.39,52,.86],[.51,.4,52,.81]]
    counts=[]
    for depth in (0,.86):
        gate=np.clip((.45-abs(t-.5))*50,0,1)*(1-depth*np.exp(-((t-.48)/.042)**2))
        sf.write(folder/'guitar.wav',.17*tone(52)*gate,SR)
        report={}
        rows=poly.poly(folder,'guitar',{},guide,report)
        counts.append(len([x for x in rows if x[2]==52]))
    print('sustain vs confirmed new attack',counts)
    return counts

def test_partials(folder):
    # Independent isolated notes with a strong third partial. No score or
    # melody is used. Verify that the lower octave is not hallucinated.
    gate=np.clip((.41-abs(t-.5))*32,0,1)
    examples=[]
    for n in (42,54,66,78):
        ph=t*2*np.pi*440*2**((n+.12-69)/12)
        raw=.12*gate*(np.sin(ph)+.39*np.sin(2*ph)+.31*np.sin(3*ph))
        grid=poly.frames(raw,SR)
        assert all(row==[n] for row in grid[10:28]),(n,grid[10:28])
        examples.append(raw)
    signal=np.concatenate(examples)
    for k in ('guitar','bass','piano','other'):
        sf.write(folder/(k+'.wav'),signal if k=='guitar' else signal*0.,SR)
    assert not poly.harmony(folder,{'bpm':120})
    print('No phantom low octave or chord on single-note controls')

def test_tempo():
    # 24 pulses at one speed and a sustained tempo change. The entire
    # waveform also supports a spurious shared subharmonic at 72 BPM.
    for before,after in [(144,108),(126,158),(94,118),(72,72),(184,184)]:
        env=np.zeros(2600)
        change=.25+24*60/before
        for start,stop,speed in [(.25,change-.01,before),(change,26,after)]:
            for k,at in enumerate(np.arange(start,stop,30/speed)):
                i=round(at*100)
                if i+3<len(env):env[i:i+3]=np.array([.4,1.,.5])*(1.8 if not k%8 else .6 if k%2 else 1.)
        path,ticks=poly.local_tempo(env,72 if before==144 else after,.25)
        assert all(a<b for a,b in zip(ticks,ticks[1:]))
        assert abs(path[1][1]-before)<1 and abs(path[-2][1]-after)<1,path
        assert all(min(abs(x[1]-speed) for speed in (before,after))<2 for x in path),path
    print('Local tempo changes and fixed-rate controls OK')

if __name__=='__main__':
    with TemporaryDirectory() as tmp:
        folder=Path(tmp)
        miss=test_chords(folder)
        fret=test_finger()
        repeats=test_restrike(folder)
        if len(sys.argv)==1:
            test_partials(folder)
            test_tempo()
    if len(sys.argv)==1:
        assert miss==0 and fret<=5 and repeats==[1,2]
