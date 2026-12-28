"""Build in a fresh, public-source checkout on a native Mac."""
from pathlib import Path
import sys, hashlib, json, platform, plistlib, shutil, subprocess, tempfile
def run(*args):
    subprocess.run(args,check=True)
def fetch(url,sha,name):
    run('curl','--fail','--retry','3','-LsS',url,'-o',name)
    if hashlib.sha256(name.read_bytes()).hexdigest()!=sha:
        raise RuntimeError('Archive checksum mismatch')
if platform.system()!='Darwin': raise RuntimeError('macOS required')
arch='arm64' if platform.machine()=='arm64' else 'x64'
native=arch
if sys.argv[1:]==['--arm64']: arch='arm64'
sha,cf,cfsha={
 'arm64':('4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e','arm64','9a01239dc2fbdb1af4b7ea7230db612069ae2e6a2ca4466ee70e18b04b7156e3'),
 'x64':('5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f','amd64','f64432dc7b116f78f70853900cc2bb2fd8bc2d9b38acd704b23dcdce2cacfa97')
}[arch]
version=json.loads(Path('package.json').read_text())['version']
root=Path(tempfile.mkdtemp())
fetch('https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-darwin-'+arch+'.zip',sha,root/'shell.zip')
run('ditto','-x','-k',root/'shell.zip',root)
app=root/'EchoParty.app'
(root/'Electron.app').rename(app)
contents=app/'Contents'
res=contents/'Resources'
(res/'default_app.asar').unlink(missing_ok=True)
js=res/'app'
js.mkdir()
(js/'package.json').write_text(json.dumps(dict(name='echoparty',productName='EchoParty',main='main.cjs',version=version)))
shutil.copy('desktop/mac/main.cjs',js)
clock=Path('desktop/frame-clock.js').read_text().replace("'__HOST__'","config.home").replace("'__VIDEO_KEY__'","config.key")
(js/'preload.cjs').write_text(Path('desktop/mac/preload.cjs').read_text().replace('// FRAME_CLOCK',';\n'+clock))
run('node','--check',js/'preload.cjs')
for f in root.glob('LICENSE*'):shutil.copy(f,res)
if arch==native:
    shutil.copy(shutil.which('node'),res/'node')
else:
    base='node-v24.19.0-darwin-arm64'
    fetch('https://nodejs.org/dist/v24.19.0/'+base+'.tar.gz','8294b7aa9b03997481c06babf1e8b270c859358f27da57a11509afe537ac381d',root/'node.tar.gz')
    run('tar','xzf',root/'node.tar.gz','-C',root,base+'/bin/node')
    shutil.copy(root/base/'bin/node',res/'node')
shutil.copy('desktop/runtime/Node-LICENSE.txt',res)
svc=res/'service'
(svc/'desktop').mkdir(parents=True)
for file in 'package.json server.js launch.js bili-audio.js remote.js relay-host.js relay-flow.js lan.js watch-catalog.js watch-room.js desktop/updates.js desktop/band.js desktop/video-cache.js desktop/startup.js desktop/separate.js'.split():
    shutil.copyfile(file,svc/file)
shutil.copytree('public',svc/'public')
shutil.copytree('desktop/sync',svc/'desktop/sync')
skip={'@tensorflow','@esbuild','esbuild','@webgpu','@tensorflow-models','@spotify','typescript','playwright-core','.bin','@types'}
shutil.copytree('node_modules',svc/'node_modules',ignore=lambda folder,files:skip.intersection(files) if Path(folder)==Path('node_modules') else set())
shutil.copytree('node_modules/@spotify/basic-pitch/model',svc/'node_modules/@spotify/basic-pitch/model')
bin=svc/'bin'
bin.mkdir()
fetch('https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-darwin-'+cf+'.tgz',cfsha,root/'cf.tgz')
run('tar','xzf',root/'cf.tgz','-C',bin,'cloudflared')
shutil.copy('desktop/runtime/Cloudflared-LICENSE.txt',res)
plist=contents/'Info.plist'
info=plistlib.loads(plist.read_bytes())
info.update(CFBundleName='EchoParty',CFBundleDisplayName='EchoParty',CFBundleIdentifier='io.github.soranatsu.echoparty',CFBundleShortVersionString=version,CFBundleVersion=version,CFBundleExecutable='EchoParty',NSMicrophoneUsageDescription='在 KTV 唱歌或在观影厅语音聊天时使用麦克风。',NSLocalNetworkUsageDescription='与同一网络的朋友共享房间。')
plist.write_bytes(plistlib.dumps(info))
(contents/'MacOS/Electron').rename(contents/'MacOS/EchoParty')
for binary in [bin/'cloudflared',res/'node']:
    run('codesign','--force','--sign','-',binary)
(bin/'cloudflared.sha256').write_text(hashlib.sha256((bin/'cloudflared').read_bytes()).hexdigest())
run('codesign','--force','--deep','--sign','-',app)
run('codesign','--verify','--deep','--strict',app)
assert hashlib.sha256((bin/'cloudflared').read_bytes()).hexdigest()==(bin/'cloudflared.sha256').read_text()
for exe in [contents/'MacOS/EchoParty',res/'node',bin/'cloudflared']:
    run('lipo',exe,'-verify_arch','arm64' if arch=='arm64' else 'x86_64')
if arch==native:
    subprocess.run([contents/'MacOS/EchoParty','--verify'],check=True,timeout=100)
else:
    print('Cross-packaged arm64. Architecture and signature checked only.')
out=Path('release')
out.mkdir(exist_ok=True)
run('ditto','-c','-k','--keepParent',app,out/f'EchoParty-v{version}-macOS-{arch}.zip')
