const fs=require('node:fs')
process.chdir(__dirname)
const qr=require('esbuild').buildSync({entryPoints:['../node_modules/qrcode/lib/browser.js'],bundle:true,write:false,globalName:'webQR',minify:true}).outputFiles[0].text
const netVideo=fs.readFileSync('../server.js','utf8').split('async function netVideo(')[1].split("app.get('/music/:id'")[0]
const captions=fs.readFileSync('../watch-catalog.js','utf8').split('function captionURL(')[1].split('function installCaptions(')[0]
const worker=fs.readFileSync('site/_worker.js','utf8').split('// BEGIN PUBLIC CAPTIONS')[0].trimEnd()
const {guestViews,renderGuest}=require('../remote.js')
const guestTypes={}
for(const [mode,{html,mime}] of Object.entries(guestViews())){
 fs.writeFileSync('site/guest-'+mode+'.txt',html)
 guestTypes[mode]=mime
}
const guestGlue='const guestTypes='+JSON.stringify(guestTypes)+'\n'+renderGuest.toString()+'\n'
fs.writeFileSync('site/_worker.js',worker+'\n// BEGIN PUBLIC CAPTIONS\n'+guestGlue+'function captionURL('+captions+'\nasync function netVideo('+netVideo)
const read=f=>fs.readFileSync('../public/'+f,'utf8')
const rules=fs.readFileSync('rooms.js','utf8').split('\n sync(){')[1]
if(!rules)throw Error('Stage rules missing')
const personal=fs.readFileSync('personal.js','utf8').replace('/* STAGE_METHODS */',()=> 'sync(){'+rules.trimEnd().slice(0,-1))
function script(f){
 if(f.includes('socket.io'))return qr+'\nwindow.webGuide='+read('guide.json')+'\n'+fs.readFileSync('client.js','utf8').replace('/* PERSONAL */',()=>personal)+'\n'+fs.readFileSync('profile.js','utf8')
 let js=read(f).replace(/\r\n/g,'\n')
 if(f==='app.js')js=js.replace('queueMicrotask(init)','webRoom.ready.then(init)').replace('autoDemo=!code','autoDemo=webRoom.created').replace('x.demo&&externalGuest','x.demo').replace('history.replaceState(null,\'\',\'#\'+id);','').replace(/function uploadMedia[^]*?\n}\nfunction paintLyrics/,'function uploadMedia(file){const id=crypto.randomUUID().replaceAll("-","");localFiles.set(id,file);return Promise.resolve(id)}\nfunction paintLyrics')
 if(f==='app.js'&&!js.includes('function uploadMedia(file){const id='))throw Error('Missing browser-only upload adapter')
 if(f==='song-videos.js')js=js.replace('song.video&&song.fromNet', "song.video&&(song.fromNet||localFiles.get(song.file)?.name==='NetEase-MV.mp4')")
 if(f==='app.js')js=js.replace('results.forEach((x,i)=>', "if(!results.length)webMusicFallback(box,$('q').value);results.forEach((x,i)=>")
 if(f==='hall.js')js=js.replace("location.pathname==='/hall-'+mode","location.pathname==='/web-hall-'+mode").replace("frame.src='/hall-'","frame.src='/web-hall-'").replace(/history.replaceState[^\n]*/,'')
 if(f==='invite.js')js=js.replace('function updateOnline(){','function updateOnline(){return webButtons();')
 if(f==='watch.js')js=js.replace(" $('embed').replaceChildren(frame)"," const source=document.createElement('a')\n source.className='webBiliSource'\n source.target='_blank';source.rel='noopener noreferrer'\n source.textContent=L('B 站原片 ↗','B 站原片 ↗','Bilibili で開く ↗','Open on Bilibili ↗')\n source.href='https://www.bilibili.com/video/'+film.bv+'/?p='+film.part\n source.onclick=()=>{source.href='https://www.bilibili.com/video/'+film.bv+'/?p='+film.part+'&t='+Math.floor(pos())}\n $('embed').replaceChildren(frame,source)")
 if(f==='watch.js')js=js.replace('局域网邀请','邀请朋友')
 if(f==='jobs.js')js=js.replace('if(file){song.file=',"if(file){song.video=file.type.startsWith('video/');song.file=")
 if(f==='talk.js'||f==='app.js')js=js.replaceAll('/capture.js','/web-capture.js')
 if(f==='peers.js')js=js.replace("hall.shared.latest.queue):[]","hall.shared.latest.queue):[hall.shared.latest.film].filter(Boolean)")
 if(f==='watch.js')js=js.replace("localUid=file?id:''","if(file)localFiles.set(id,file);localUid=file?id:''")
  .replace("const file=$('pick').files[0];if(!file)return","$&;if(file.size>300000000)return toast('Web · 300 MB max')")
  .replace("else movie.src='/screen/'+a.code+'/'+f.uid","else {const uid=f.uid;directFile(f,'/audio/'+uid,new AbortController().signal).then(blob=>{if(a?.film?.uid!==uid||!hall.active())return;if(!blob)return toast('本地影片需要 WebRTC 直连');movie.src=objectUrl=URL.createObjectURL(blob);alignFile(true)});return}")
 if(f==='watch-library.js')js=js.replace("  }finally{if(live())","   if(live())webSearchFallback(note,term)\n  }finally{if(live())")
 if(f==='song-videos.js')js=js.replace("load.disabled=false;load.hidden=false","webSearchFallback(count,original);load.disabled=false;load.hidden=false")
 return js
}
for(const [mode,file] of [['stage','index.html'],['theatre','watch.html']]){
 const html=read(file).replaceAll('logo.svg','data:image/svg+xml;base64,'+Buffer.from(read('logo.svg')).toString('base64'))
 .replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,f)=>'<style>'+read(f)+'</style>')
 .replace(/<script src="([^"]+)"><\/script>/g,(_,f)=>'<script>'+script(f).replace(/<\/script/gi,'<\\/script')+'\n</script>')
 .replace('</head>',()=>'<style>'+fs.readFileSync('profile.css','utf8')+'</style></head>')
 .replace('</head>', '<style>.biliSession small[role=status]{display:block!important;white-space:normal!important;overflow:visible!important;max-height:none!important;line-height:1.65;overflow-wrap:anywhere;min-width:0}#online:not([hidden]){display:inline-flex!important;white-space:nowrap;color:#eee6ff;background:#352945}#invite.primary{display:inline-flex!important;background:linear-gradient(110deg,#f54680,#c747ab);color:white;white-space:nowrap}#online{min-height:36px}#code:before{content:attr(data-role);margin-right:5px;color:#80eedc;font:600 12px system-ui}#code:not([hidden]){display:inline-flex!important;align-items:center;white-space:nowrap}#online{font-size:13px!important;min-width:34px;padding:0 8px} @media(max-width:660px){#invite.primary span{display:inline!important;font-size:12px}#invite.primary svg{display:none}#invite.primary{padding:8px}#room,#roomTitle{display:none!important}#code{flex-direction:column;font-size:12px!important;letter-spacing:0}#code:before{margin:0}.head,.roomBar{flex-wrap:wrap;gap:4px!important}}</style></head>')
 fs.writeFileSync('site/'+mode+'.html',html)
}

fs.writeFileSync('site/web-capture.js',read('capture.js'))
