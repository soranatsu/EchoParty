// Desktop DASH session cache and official-player fallback for the active room.
(()=>{
 if(window.top===window)return
 const local=location.origin==='__HOST__'&&location.pathname==='/echo-player'
 const source=location.origin==='https://api.bilibili.com'&&location.pathname==='/x/web-interface/view'
 if(!local&&!source&&(location.origin!=='https://player.bilibili.com'||location.pathname!=='/player.html'))return
 const bv=new URLSearchParams(location.search).get('bvid')
 if(!/^BV[0-9A-Za-z]{10}$/.test(bv))return
 const target=location.ancestorOrigins[0]
 if(target!=='__HOST__')return
 const params=new URLSearchParams(location.search)
 let cid,lookup,deadline,downloader
 function report(message,percent,failed=false){
  if(!local)return
  const panel=document.getElementById('loading')
  if(!panel)return
  panel.hidden=false;panel.style.display='grid'
  panel.querySelector('small').textContent=message
  const bar=panel.querySelector('progress')
  if(percent==null)bar.removeAttribute('value');else bar.value=percent/100
  bar.hidden=failed
  panel.querySelector('button').hidden=!failed
  parent.postMessage({echo:'cache',bv,message,failed},target)
 }
 function retry(){
  clearTimeout(deadline);lookup?.remove()
  report('正在获取可用画质…')
  lookup=document.createElement('iframe')
  lookup.hidden=true
  const uri=new URL('https://api.bilibili.com/x/web-interface/view')
  uri.searchParams.set('bvid',bv)
  uri.hash=String(Number(params.get('p'))||1)
  lookup.src=uri.href
  document.body.append(lookup)
  deadline=setTimeout(()=>{lookup.remove();report('获取视频信息超时，请重试',null,true)},20000)
 }
 const progressive=params.get('progressive')==='1'
 function cache(track,kind,signal,progress){
  return new Promise((resolve,reject)=>{
   readCache(track,kind,signal,progress,resolve).catch(e=>{
    reject(e)
    if(!signal.aborted&&pair?.progress===progress)fallback()
    progress.failed=true
   })
  })
 }
 async function readCache(track,kind,signal,progress,resolve){
  const urls=[track.baseUrl,...(track.backupUrl||[])].filter(cdn).slice(0,3)
  const response=await fetch('/echo-cache',{signal,method:'POST',headers:{'Content-Type':'application/json','X-Echo-Video':'__VIDEO_KEY__'},body:JSON.stringify({bv,cid,kind,id:track.id,urls,bandwidth:track.bandwidth})})
  if(!response.ok)throw Error()
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending=''
  for(;;){
   const {value,done}=await reader.read()
   if(done)throw Error()
   const lines=(pending+value).split('\n')
   pending=lines.pop()
   for(const line of lines){
    const data=JSON.parse(line)
    if(data.error)throw Error(data.error)
    if(data.src){
     progress[kind]=1
     if(pair?.progress===progress&&progress.audio===1&&progress.video===1)parent.postMessage({echo:'cache',bv,message:''},target)
     resolve({baseUrl:data.src});return
    }
    if(progressive&&data.stream)resolve({baseUrl:data.stream})
    progress[kind]=data.loaded/data.size
    const percent=Math.floor((progress.video*.9+progress.audio*.1)*100)
    progress[kind+'Rate']=data.speed
    const rate=((progress.videoRate||0)+(progress.audioRate||0))*8/progress.bitrate
    const msg=(pair?.progress===progress?'边播边存 ':'正在缓存 ')+progress.label+' · '+percent+'%'+(progressive&&Number.isFinite(rate)?' · 约 '+rate.toFixed(1)+'× 片源码率':'')
    if(!pair)report(msg,percent)
    else parent.postMessage({echo:'cache',bv,message:msg},target)
   }
  }
 }
 let pair=null,variants=[],audioTrack,signedIn=false,serial=0,preference=params.get('echoQuality')||'0',stalled=0
 // Request only the selected public part, with this WebView's own Bilibili session.
 // No session, CDN URL or media bytes are sent to the room.
 async function metadata(path){
  const r=await fetch('https://api.bilibili.com/x/'+path,{credentials:'include',signal:AbortSignal.timeout(6500),redirect:'error'})
  const j=await r.json()
  if(!r.ok||j.code!==0||!j.data)throw Error()
  return j.data
 }
 const cdn=url=>/^https:\/\/[a-z0-9.-]+\.bilivideo\.(com|cn)\//i.test(url)
 const playable=(track,kind)=>cdn(track.baseUrl)&&document.createElement(kind).canPlayType(kind+'/mp4; codecs="'+track.codecs+'"')
 async function prepare(){
  if(params.get('danmaku')==='1'||params.get('official')==='1')return
  const part=Number(location.hash.slice(1)||1)
  const info=await metadata('web-interface/view?bvid='+bv)
  const item=info.pages?.[part-1]
  if(!Number.isSafeInteger(item?.cid)||info.rights?.pay||info.rights?.arc_pay||info.is_upower_exclusive)return
  const [m,login]=await Promise.all([metadata('player/playurl?bvid='+bv+'&cid='+item.cid+'&fnval=16&qn=80&fourk=1'),metadata('web-interface/nav').catch(()=>null)])
  signedIn=login?.isLogin===true
  if(m.is_preview||!m.dash||Math.abs(m.timelength/1000-item.duration)>3)return
  audioTrack=m.dash.audio.filter(t=>playable(t,'audio')).sort((a,b)=>b.bandwidth-a.bandwidth)[0]
  if(!audioTrack)return
  const sorted=m.dash.video.filter(t=>playable(t,'video')).sort((a,b)=>b.id-a.id||Number(b.codecs.startsWith('avc'))-Number(a.codecs.startsWith('avc')))
  variants=sorted.filter((t,i)=>sorted.findIndex(v=>v.id===t.id)===i)
  parent.postMessage({echo:'manifest',bv,cid:item.cid,signedIn,variants,audioTrack},target)
 }
 function dispose(p){
  if(!p)return
  p.controller?.abort()
  for(const el of [p.v,p.a]){el.pause();el.removeAttribute('src');el.load()}
  p.host.remove()
 }
 function fallback(){
  const lastPosition=pair?.v.currentTime??wanted?.seconds??0
  serial++;stalled=0
  dispose(pair);pair=null;variants=[]
  if(local){report('缓存视频无法播放，请重试',null,true);return}
  const el=document.querySelector('video')
  if(el&&wanted){wanted.seconds=lastPosition;wanted.seek=true;apply(el)}
  qualities()
 }
 function buffer(el,track,at){
  return new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>finish(false),progressive?120000:12000)
   function finish(ok){
    clearTimeout(timeout);el.oncanplay=el.onerror=el.onloadedmetadata=null
    if(ok)resolve();else reject(Error())
   }
   el.preload='auto';el.muted=true
   el.onloadedmetadata=()=>{if(at>0&&at<el.duration)el.currentTime=at}
   el.oncanplay=()=>finish(true)
   el.onerror=()=>finish(false)
   el.src=track.baseUrl
  })
 }
 async function loadPair(code){
  const track=variants.find(v=>String(v.id)===code)||(code==='hd'?variants[0]:variants.find(v=>v.id<=(Number(code)||80))||variants.at(-1))
  if(track&&pair?.track===track){if(downloader!==pair.controller){serial++;downloader?.abort();downloader=pair.controller}return}
  const token=++serial
  if(downloader!==pair?.controller)downloader?.abort()
  if(!track||pair?.track===track){if(pair)parent.postMessage({echo:'cache',bv,message:''},target);return}
  const controller=downloader=new AbortController()
  const host=document.createElement('div'),v=document.createElement('video'),a=document.createElement('audio')
  const next={host,v,a,track,controller}
  const at=pair?.v.currentTime??document.querySelector('video')?.currentTime??Number(params.get('t')||0)
  try{
   const progress=next.progress={video:0,audio:0,bitrate:Number(track.bandwidth)+Number(audioTrack.bandwidth),label:Math.min(track.width,track.height)+'P'}
   const [video,audio]=await Promise.all([cache(track,'video',controller.signal,progress),cache(audioTrack,'audio',controller.signal,progress)])
   if(token!==serial)return
   await Promise.all([buffer(v,video,at),buffer(a,audio,at)])
   if(progress.failed)throw Error()
   if(token!==serial){dispose(next);return}
   const old=pair?.v||document.querySelector('video')
   const where=old?.readyState?old.currentTime:wanted?.seconds??at
   if(!wanted)wanted={play:params.get('autoplay')==='1',volume:params.get('muted')==='1'?0:1}
   old?.pause()
   dispose(pair);pair=next;stalled=0
   document.getElementById('loading').style.display='none'
   parent.postMessage({echo:'cache',bv,message:''},target)
   host.style.cssText='position:fixed;inset:0;background:black;z-index:2147483647'
   v.style.cssText='width:100%;height:100%;object-fit:contain'
   host.attachShadow({mode:'closed'}).append(v,a)
   document.documentElement.append(host)
   v.onerror=a.onerror=()=>{if(pair===next)fallback()}
   wanted.seconds=where;wanted.seek=true
   syncPair();qualities()
  }catch(e){
   controller.abort();dispose(next)
   if(token!==serial)return
   const message=e.message==='space'?'缓存空间不足，请释放磁盘空间或退出重开':'下载失败，请重试或更换画质'
   if(!pair)report(message,null,true)
   else parent.postMessage({echo:'cache',bv,message,failed:true},target)
   qualities()
  }
 }
 function syncPair(){
  if(!pair||!wanted)return
  const {v,a}=pair
  if(wanted.seek){
   for(const el of [v,a])if(Math.abs(el.currentTime-wanted.seconds)>.045)el.currentTime=wanted.seconds
   wanted.seek=false
  }
  if(Number.isFinite(wanted.volume))a.volume=Math.min(1,Math.max(0,wanted.volume))
  a.muted=!a.volume
  if(!wanted.play||v.ended){stalled=0;v.pause();a.pause();return}
  if(v.readyState<3||a.readyState<3&&!a.ended){
   a.pause();v.pause()
   if(!stalled)stalled=performance.now()
   if(progressive&&!pair.progress.failed&&(pair.progress.video<1||pair.progress.audio<1)){
    if(performance.now()-stalled>1200){parent.postMessage({echo:'cache',bv,message:'正在缓冲，数据就绪后继续播放'},target);stalled=performance.now()}
   }else if(performance.now()-stalled>9000)fallback()
   return
  }
  stalled=0
  v.playbackRate=Number.isFinite(wanted.rate)?Math.max(.96,Math.min(1.04,wanted.rate)):1
  const skew=a.currentTime-v.currentTime
  if(!a.ended&&Math.abs(skew)>.12)a.currentTime=v.currentTime
  a.playbackRate=v.playbackRate+(Math.abs(skew)<.025?0:skew>0?-.03:.03)
  for(const el of [v,a])if(el.paused&&!el.ended)el.play().catch(e=>{if(e.name==='NotAllowedError'&&pair?.v===v)fallback()})
 }
 document.addEventListener('play',e=>{if(pair&&e.target instanceof HTMLMediaElement)e.target.pause()},true)
 if(source){
  prepare().catch(()=>{}).finally(()=>parent.postMessage({echo:'lookupEnd',bv},target))
  return
 }
 if(local){
  function startCache(){
   document.documentElement.dataset.cacheStarted='1'
   document.querySelector('#loading button').onclick=retry
   retry()
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startCache,{once:true})
  else startCache()
  addEventListener('pagehide',()=>{serial++;downloader?.abort();dispose(pair)})
  addEventListener('message',e=>{
   if(!lookup||e.source!==lookup.contentWindow||e.origin!=='https://api.bilibili.com'||e.data?.bv!==bv)return
   const d=e.data
   if(d.echo!=='manifest'&&d.echo!=='lookupEnd')return
   clearTimeout(deadline);lookup.remove();lookup=null
   if(!d.variants?.length||!d.audioTrack){report('当前视频没有可缓存的音视频流，请检查登录或重试',null,true);return}
   ;({cid,signedIn,variants,audioTrack}=d)
   loadPair(preference)
  })
 }
 let last=0,wanted=null,pending=false
 function wake(){if(performance.now()-last>180){last=performance.now();parent.postMessage({echo:'hover'},target)}}
 document.addEventListener('pointermove',wake,true)
 document.addEventListener('pointerdown',wake,true)
 function apply(el){
 if(!wanted||!el?.readyState)return
 if(wanted.seek&&Math.abs(el.currentTime-wanted.seconds)>.075)el.currentTime=wanted.seconds
 wanted.seek=false
 if(!wanted.play){el.pause();return}
 if(Number.isFinite(wanted.volume)&&wanted.volume>=0&&wanted.volume<=1){
 el.volume=wanted.volume;el.muted=wanted.volume===0
 }
 if(el.paused&&!el.ended&&!pending){
 pending=true
 el.play().catch(()=>{}).finally(()=>{pending=false})
 }
 }
 // Report only official menu items. Leave login and membership restrictions to the player.
 const choices=()=>Array.from(document.querySelectorAll('.bpx-player-ctrl-quality-menu-item[data-value]'))
 function qualities(){
  if(local&&variants.length){
   const label=t=>Math.min(t.width,t.height)+'P'+(Number.parseInt(t.frameRate)/Number(t.frameRate?.split?.('/')[1]||1)>50?' 60FPS':'')+(t.id===112?' +':'')
   parent.postMessage({echo:'qualities',bv,direct:true,signedIn,selected:pair?label(pair.track):null,items:variants.map(t=>({code:String(t.id),label:label(t)})),width:pair?.v.videoWidth,height:pair?.v.videoHeight},target)
   return
  }
  const selected=document.querySelector('.bpx-player-ctrl-quality-result')?.textContent.trim()
  const items=choices().map(el=>({code:el.dataset.value,disabled:el.getAttribute('aria-disabled')==='true',label:el.querySelector('.bpx-player-ctrl-quality-text')?.textContent.trim()||el.textContent.trim(),badge:el.querySelector('.bpx-player-ctrl-quality-badge')?.textContent.trim()||''}))
  const video=document.querySelector('video')
  parent.postMessage({echo:'qualities',bv,selected,items,width:video?.videoWidth,height:video?.videoHeight},target)
 }
 let selection=0
 function selectQuality(code,seq,attempt=0){
  if(pair||seq!==selection)return
  const menu=choices()
  if(!menu.length&&attempt<7){setTimeout(()=>selectQuality(code,seq,attempt+1),250);return}
  const available=menu.filter(el=>!el.querySelector('.bpx-player-ctrl-quality-badge')&&el.getAttribute('aria-disabled')!=='true'&&!el.hasAttribute('disabled'))
  const resolution=el=>Number(el.textContent.match(/(\d{3,4})\s*p/i)?.[1]||0)
  // Only select freely available entries exposed by this official player.
  const item=code==='hd'?available.filter(el=>el.dataset.value!=='0'&&resolution(el)>=720).sort((x,y)=>resolution(y)-resolution(x))[0]:available.find(el=>el.dataset.value===code)
  if(item&&!item.classList.contains('bpx-state-active')){
   item.click()
   for(const ms of [300,1500,4000])setTimeout(qualities,ms)
  }else qualities()
 }
 addEventListener('message',e=>{
 const d=e.data
 if(e.source!==parent||e.origin!==target||d?.bv!==bv)return
 if(d.echo==='quality'){
  if(typeof d.code==='string'&&/^(hd|\d{1,4})$/.test(d.code))preference=d.code
  if(local){if(variants.length&&typeof d.code==='string'&&(!pair||!downloader||pair.track.id!==Number(d.code)))loadPair(preference);qualities();return}
  if(typeof d.code==='string'&&/^(hd|\d{1,4})$/.test(d.code))selectQuality(d.code,++selection)
  else qualities()
  return
 }
 if(d.echo!=='transport'||!Number.isFinite(d.seconds)||d.seconds<0||d.seconds>86400)return
 wanted=d
 if(pair)return syncPair()
 apply(document.querySelector('video'))
 })
 setInterval(()=>{
 if(pair)syncPair()
 const el=pair?.v||document.querySelector('video')
 if(!el||!el.readyState)return
 if(wanted&&!wanted.play&&!el.paused)el.pause()
 parent.postMessage({echo:'time',bv,frames:el.getVideoPlaybackQuality().totalVideoFrames,audioBytes:pair?.a.webkitAudioDecodedByteCount,direct:!!pair,signedIn,skew:pair?pair.a.currentTime-el.currentTime:null,width:el.videoWidth,height:el.videoHeight,duration:el.duration,seconds:el.currentTime,running:!el.paused&&el.readyState>=3,paused:el.paused,ended:el.ended,muted:pair?pair.a.muted:el.muted},target)
 },80)
})()
