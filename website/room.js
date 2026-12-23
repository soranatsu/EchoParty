// Personal practice has its own in-tab transport. No remote mic or file access.
const media=$('#media'),seek=$('#seek'),action=$('#play'),studio=$('#studio')
let personalTrack='',lyrics=[],sourceURL,device,context,opening=false,raf
const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
function renderPractice(){
 studio.hidden=!!ticket
 if(ticket)return
 $('#roomName').textContent=L('我的练唱房','我嘅練歌房','マイルーム','My rehearsal room')
 $('#solo').textContent=L('仅自己','只有我','自分のみ','Just me')
 $('#mic').textContent=device?L('关麦','閂咪','マイクオフ','Mic off'):L('试麦','試咪','マイクテスト','Test mic')
 $('#mic').setAttribute('aria-pressed',String(!!device))
 $('#load').textContent=L('本地歌曲','本機歌曲','曲を開く','Open song')
 $('#demo').textContent=L('练习曲','練習曲','練習曲','Demo')
 $('#demo').hidden=!personalTrack
 $('#songName').textContent=personalTrack||L('霓虹之夜','霓虹之夜','ネオンの夜','Neon Nights')
 $('#privacy').textContent=L('试麦和本地文件只在本机播放。可同时选择歌曲和 LRC 歌词。','試咪同檔案只喺本機使用，可同時選取 LRC。','マイクとファイルは端末内のみ。LRC 歌詞も選択できます。','Your mic and files stay on this device. Select an LRC file with your song.')
 update()
}
function update(){
 const t=media.currentTime||0,d=media.duration||40
 seek.max=d;seek.value=t;$('#at').textContent=fmt(t);$('#duration').textContent=fmt(d)
 const words=L(['让星光落在肩上','让歌声越过海洋','在城市亮起之前','陪我再唱一遍吧'],['今晚星光咁好睇','一齊唱到天光啦','喺城市醒來之前','陪我唱多一次啦'],['夜空に響く','君のメロディー','朝が来るまで','もう一度歌おう'],['Let the stars fall on our skin','Let our voices ride the waves','Till the city wakes again','Let us sing another day'])
 $('#verse').textContent=personalTrack?lyrics.findLast(r=>r[0]<=t)?.[1]||'':t>=4&&t<36?words[(Math.floor(t/4)-1)%4]:'EchoParty Originals'
}
// Render the original practice loop locally on first play.
function synth(){
 const rate=22050,n=rate*40,b=new ArrayBuffer(44+n*2),v=new DataView(b)
 const put=(at,s)=>[...s].forEach((c,i)=>v.setUint8(at+i,c.charCodeAt(0)))
 put(0,'RIFF');v.setUint32(4,b.byteLength-8,true);put(8,'WAVEfmt ');v.setUint32(16,16,true)
 for(const [offset,x] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(offset,x,true)
 v.setUint32(24,rate,true);v.setUint32(28,2*rate,true);put(36,'data');v.setUint32(40,n*2,true)
 const pcm=new Int16Array(b,44)
 function tone(start,nn,len,amp){
  const k=2*Math.PI*440*Math.pow(2,(nn-69)/12)
  for(let j=0;j<rate*len;j++){
   const t=j/rate
   pcm[start*rate+j]+=amp*Math.sin(k*t)*Math.min(1,t*70,(len-t)*15)*Math.exp(-2*t/len)
  }
 }
 const tune=[[60,62,64,67,64,62,60],[57,60,64,67,69,67,64],[65,67,69,72,69,67,65],[64,62,60,62,64,62,60]]
 for(let sec=0;sec<40;sec+=2){
  const root=[48,43,45,41,48,43,41,43][((sec+12)/2)%8]
  tone(sec,root-12,2,4700);tone(sec,root+7,2,2200)
  for(let i=0;i<4;i++)tone(sec+i*.5,root+[0,7,12,7][i],.44,3000)
  if(sec%4===0&&sec>=4&&sec<36)tune[(sec/4-1)%4].forEach((x,i)=>tone(sec+i*.5,x,i===6 ? .94 : .48,6200))
 }
 return new Blob([b],{type:'audio/wav'})
}
function loadMedia(file){
 media.pause()
 if(sourceURL)URL.revokeObjectURL(sourceURL)
 media.src=sourceURL=URL.createObjectURL(file)
}
media.onloadedmetadata=()=>{studio.classList.toggle('visual',!!media.videoWidth);update()}
media.ontimeupdate=update
media.onplay=media.onpause=()=>{
 studio.classList.toggle('active',!media.paused)
 action.setAttribute('aria-label',media.paused?'Play':'Pause')
 action.querySelector('path').setAttribute('d',media.paused?'M6 3L21 12 6 21Z':'M5 3H10V21H5ZM14 3H19V21H14Z')
}
media.onerror=()=>{$('#privacy').textContent=L('当前设备无法播放此文件','播放唔到','再生できません','Cannot play this file')}
action.onclick=async()=>{
 if(!sourceURL)loadMedia(synth())
 if(!media.paused)return media.pause()
 try{await media.play()}catch{media.onerror()}
}
seek.oninput=()=>{if(!sourceURL)loadMedia(synth());media.currentTime=+seek.value}
$('#load').onclick=()=>$('#files').click()
$('#demo').onclick=()=>{personalTrack='';lyrics=[];loadMedia(synth());renderPractice()}
$('#files').onchange=async e=>{
 const files=[...e.target.files],lrc=files.find(x=>/\.lrc$/i.test(x.name)),file=files.find(x=>x!==lrc)
 if(file){personalTrack=file.name.replace(/\.[^.]+$/,'');lyrics=[];loadMedia(file)}
 if(lrc&&lrc.size<1000000&&personalTrack)lyrics=(await lrc.text()).split(/\r?\n/).flatMap(line=>Array.from(line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g),m=>[60*+m[1]+ +m[2],line.replace(/\[.*?\]/g,'').trim()])).sort((x,y)=>x[0]-y[0])
 e.target.value='';renderPractice()
}
function quiet(){
 cancelAnimationFrame(raf);device?.getTracks().forEach(x=>x.stop());device=null
 context?.close();context=null;$('#pitch').hidden=true;renderPractice()
}
$('#mic').onclick=async()=>{
 if(device)return quiet()
 if(opening)return
 opening=true
 try{
  device=await navigator.mediaDevices.getUserMedia({audio:true})
  context=new AudioContext();const meter=context.createAnalyser(),frame=new Float32Array(1024)
  meter.fftSize=1024;context.createMediaStreamSource(device).connect(meter)
  device.getAudioTracks()[0].onended=quiet
  function read(){
   meter.getFloatTimeDomainData(frame)
   const rms=Math.sqrt(frame.reduce((s,x)=>s+x*x,0)/frame.length)
   $('#pitch').textContent=Math.round(20*Math.log10(Math.max(.0001,rms)))+' dBFS'
   raf=requestAnimationFrame(read)
  }
  $('#pitch').hidden=false;read();renderPractice()
 }catch{quiet();$('#privacy').textContent=L('请允许浏览器使用麦克风','請允許使用咪','マイクを許可してください','Allow microphone access')}
 finally{opening=false}
}
addEventListener('pagehide',()=>{media.pause();quiet()})
