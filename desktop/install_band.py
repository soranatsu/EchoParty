"""Per-user isolated Windows CPU runtime. Only pinned, digest-verified archives."""
import concurrent.futures,hashlib,json,os,shutil,subprocess,sys,urllib.request,zipfile,uuid
from pathlib import Path
base=Path(__file__).resolve().parent/'band-runtime'
root=Path(sys.argv[1]).resolve()
cache=root/'download'
cache.mkdir(exist_ok=True,parents=True)
items=json.loads((base/'packages.json').read_text())
def digest(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def download(item):
    url,expected=item
    dst=cache/expected
    if dst.exists() and digest(dst)==expected:return dst
    temp=dst.with_suffix('.part')
    for proxies in [{},None,{}]:
        try:
            opener=urllib.request.build_opener(urllib.request.ProxyHandler(proxies))
            with opener.open(url,timeout=45) as r,temp.open('wb') as f:
                if not r.geturl().startswith('https://'):raise ValueError()
                shutil.copyfileobj(r,f,1024*1024)
            if digest(temp)!=expected:raise ValueError()
            temp.replace(dst)
            return dst
        except Exception:pass
    raise RuntimeError(url.split('/')[-1])
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    jobs=[pool.submit(download,item) for item in items]
    for i,p in enumerate(concurrent.futures.as_completed(jobs)):
        p.result()
        print(int((i+1)*80/len(items)),flush=True)
stage=root/('build-'+uuid.uuid4().hex)
shutil.copytree(base,stage,ignore=shutil.ignore_patterns('__pycache__'))
for url,sha in items:
    if url.endswith('.th'):
        (stage/'models').mkdir(exist_ok=True)
        shutil.copyfile(cache/sha,stage/'models/six.th')
    else:
        with zipfile.ZipFile(cache/sha) as z:
            for entry in z.namelist():
                if not (stage/'lib'/entry).resolve().is_relative_to(stage/'lib'):raise ValueError()
            z.extractall(stage/'lib')
print(90,flush=True)
shutil.copyfile(next((stage/'lib/imageio_ffmpeg/binaries').glob('*.exe')),stage/'ffmpeg.exe')
subprocess.run([stage/'ffmpeg.exe','-version'],check=True,stdout=subprocess.DEVNULL)
code="""import torch,torchaudio,numpy,soundfile,scipy.signal,sys
from demucs.states import load_model
torch.set_num_threads(2)
m=load_model(torch.load(sys.argv[1],map_location='cpu',weights_only=False)).eval()
with torch.inference_mode():
 y=m(torch.zeros(1,2,44100))
 assert y.shape[1]==6 and torch.isfinite(y).all()
"""
subprocess.run([stage/'python.exe','-c',code,stage/'models/six.th'],check=True)
(stage/'ready').write_text('six-v1')
(stage/'ready').stat()
(stage/'ffmpeg.exe').stat()
(stage/'python.exe').stat()
(stage/'models/six.th').stat()
(root/'active.new').write_text(stage.name)
(root/'active.new').replace(root/'active')
print(100,flush=True)
