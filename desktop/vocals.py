"""Local RVC Studio sidecar. Input is a job-local media copy, output is confined to a fresh job directory."""
import os,sys,subprocess,json
from pathlib import Path
sys.path.insert(0,os.getcwd())
out=Path(sys.argv[1])
def ff(*args):
 return subprocess.run(['ffmpeg.exe','-y','-nostdin','-loglevel','error',*args],check=True)
# MP4 metadata may follow the media stream. Use a seekable, forced container
# for such files and a pipe for other inputs. No external data references.
# ffmpeg inherits the OS file handle. Buffered read-ahead would skip the WAV header.
with (out/'input').open('rb',buffering=0) as raw:
 head=raw.read(16)
 raw.seek(0)
 mp4=head[4:8] in (b'ftyp',b'moov',b'mdat',b'free')
 args=['-protocol_whitelist','file','-f','mov','-enable_drefs','0','-use_absolute_path','0','-i',str(out/'input')] if mp4 else ['-protocol_whitelist','pipe','-i','pipe:0']
 subprocess.run(['ffmpeg.exe','-y','-nostdin','-loglevel','error',*args,'-map','0:a:0','-vn','-t','3600','-ar','44100','-ac','2',str(out/'mix.wav')],stdin=raw,check=True)
print('PCT 2',flush=True)
import numpy as np,torch,soundfile as sf
from scipy.signal import resample_poly
from tools.uvr5.vr import AudioPre
from infer.rmvpe import RMVPE
from scipy.ndimage import median_filter
secondary=len(sys.argv)>2 and sys.argv[2]=='cpu'
def initialize(background):
 torch.set_num_threads(2 if background else 3)
 gpu=not background and torch.cuda.is_available()
 dev='cuda:0' if gpu else 'cpu'
 return (AudioPre(10,'assets/uvr5_weights/HP5_only_main_vocal.pth',torch.device(dev),gpu),
         RMVPE('assets/rmvpe/rmvpe.pt',gpu,device=dev))
class Promote(Exception):
 pass
def promoted():
 return (out/'promote').exists()
secondary=secondary and not promoted()
sep,pitch=initialize(secondary)
notes=[]
print('PCT 4',flush=True)
with sf.SoundFile(out/'mix.wav') as source,sf.SoundFile(out/'back.wav','w',44100,2) as dest:
 start=0
 while start<len(source):
  if secondary and promoted():
   # Move only at a segment boundary. The decoded track and completed vocals are retained.
   del sep,pitch
   secondary=False
   sep,pitch=initialize(False)
  # Stream a short opening first. Keep overlap on both sides for sustained vowels.
  block=44100*(10 if secondary else (26 if not start else 44))
  left=max(0,start-44100)
  # Keep a tiny final fragment with the preceding chunk. RMVPE uses 512-sample reflect padding.
  remaining=len(source)-start
  length=remaining if remaining<=block+2*44100 else block
  source.seek(left)
  data=source.read(length+44100+start-left,dtype='float32')
  sf.write(out/'part.wav',np.pad(data,((0,44100),(0,0))),44100)
  def progress(fraction):
   if secondary and promoted():raise Promote()
   print('PCT '+str(round(4+93*(start+length*float(fraction)*.92)/len(source))),flush=True)
  try:
   sep._path_audio_(str(out/'part.wav'),str(out/'ins'),str(out/'voc'),format='wav',progress_callback=progress)
  except Promote:
   # Restart only this unfinished block on the primary worker.
   continue
  def read(folder):
   x,_=sf.read(next((out/folder).glob('*.wav')),dtype='float32',always_2d=True)
   return x[start-left:start-left+length]
  dest.write(read('ins'))
  vocal=resample_poly(read('voc').mean(axis=1),160,441)
  padded=np.pad(vocal,(0,max(0,1600-len(vocal)))) if len(vocal)<1600 else vocal
  with torch.no_grad():
   f=median_filter(pitch.infer_from_audio(padded,thred=.08),size=7)[:(len(vocal)+159)//160]
  midi=np.where((f>=75)&(f<=1050),np.rint(69+12*np.log2(np.maximum(f,1)/440)),0).astype(int)
  # Vectorized note boundaries, plus an energy gate on the isolated vocal.
  edges=np.r_[0,np.flatnonzero(np.diff(midi))+1,len(midi)].tolist()
  for last,i in zip(edges,edges[1:]):
   if i-last>=6 and midi[last] and last*160<len(vocal) and np.mean(vocal[last*160:i*160]**2)>1e-6:
    notes.append([round(start/44100+last*.01,3),round((i-last)*.01,3),int(midi[last])])
  print('ECHO '+json.dumps([round(4+93*(start+length)/len(source)),notes]),flush=True)
  start+=length
ff('-i',str(out/'back.wav'),'-b:a','192k',str(out/'back.mp3'))
print('ECHO '+json.dumps([100,notes]),flush=True)
