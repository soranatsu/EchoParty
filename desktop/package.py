from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import hashlib
from PIL import Image,ImageDraw
im=Image.new('RGBA',(512,512))
d=ImageDraw.Draw(im)
d.rounded_rectangle((4,4,508,508),116,'#1b112b',outline='#58356f',width=6)
for i,h in enumerate([72,220,365,184,102]):
 x=68+94*i
 for j in range(-h//2,h//2):
  u=(i+(j+h/2)/h)*.2
  d.ellipse((x-31,225+j,x+31,287+j),fill=(int(255-78*u*u),int(126-55*u),int(115+140*u)))
im.save('desktop/party.ico',sizes=[(k,k) for k in (16,24,32,48,64,128,256)])
files=[Path(x) for x in ('server.js','bili-audio.js','relay-host.js','lan.js','watch-room.js','watch-catalog.js','remote.js','launch.js','desktop/startup.js','desktop/frame-clock.js','desktop/video-cache.js','desktop/updates.js','desktop/separate.js','desktop/vocals.py','bin/cloudflared.exe','README.md','relay/README.md','relay/server.cjs','relay/server.example.json','relay/package.json','relay/package-lock.json','package.json')]
for folder in ('public','desktop/runtime','node_modules'):
 for f in Path(folder).rglob('*'):
  if not f.is_file():continue
  if folder=='node_modules':
   if f.parts[1] in ('@tensorflow','@esbuild','playwright-core','esbuild','.bin','lucide','@webgpu','typescript','@types') and 'license' not in f.name.lower():continue
   if f.parts[1]=='@spotify' and f.parts[3]!='model' and f.name!='LICENSE':continue
   if f.suffix in ('.map','.ts'):continue
  files.append(f)
with ZipFile('desktop/app.zip','w',ZIP_DEFLATED,compresslevel=3) as z:
 for f in files:z.write(f)
digest=hashlib.sha256(Path('desktop/app.zip').read_bytes()).hexdigest()[:14]
Path('desktop/Build.cs').write_text('class Build { public const string Id = "'+digest+'"; }')
print(digest,len(files),Path('desktop/app.zip').stat().st_size)
