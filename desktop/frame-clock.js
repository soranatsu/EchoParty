// Desktop DASH range streaming and official-player fallback for the active room.
(()=>{
 if(window.top===window||location.origin!=='https://player.bilibili.com'||location.pathname!=='/player.html')return
 const bv=new URLSearchParams(location.search).get('bvid')
 if(!/^BV[0-9A-Za-z]{10}$/.test(bv))return
 const target='__HOST__'
 if(location.ancestorOrigins[0]!==target)return
 const params=new URLSearchParams(location.search)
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
  const part=Number(params.get('p')||1)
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
  if(variants.length)loadPair(preference)
 }
 function dispose(p){
  if(!p)return
  for(const el of [p.v,p.a]){el.pause();el.removeAttribute('src');el.load()}
  p.host.remove()
 }
 function fallback(){
  const lastPosition=pair?.v.currentTime??wanted?.seconds??0
  serial++;stalled=0
  dispose(pair);pair=null;variants=[]
  const el=document.querySelector('video')
  if(el&&wanted){wanted.seconds=lastPosition;wanted.seek=true;apply(el)}
  qualities()
 }
 function buffer(el,track,at){
  return new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>finish(false),12000)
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
  const track=variants.find(v=>String(v.id)===code)||(code==='hd'?variants[0]:variants.find(v=>v.id<=80)||variants[0])
  const token=++serial
  if(!track||pair?.track===track)return
  const host=document.createElement('div'),v=document.createElement('video'),a=document.createElement('audio')
  const next={host,v,a,track}
  const at=pair?.v.currentTime??document.querySelector('video')?.currentTime??Number(params.get('t')||0)
  try{
   await Promise.all([buffer(v,track,at),buffer(a,audioTrack,at)])
   if(token!==serial){dispose(next);return}
   const old=pair?.v||document.querySelector('video')
   const where=old?.readyState?old.currentTime:wanted?.seconds??at
   if(!wanted)wanted={play:params.get('autoplay')==='1',volume:params.get('muted')==='1'?0:1}
   old?.pause()
   dispose(pair);pair=next;stalled=0
   host.style.cssText='position:fixed;inset:0;background:black;z-index:2147483647'
   v.style.cssText='width:100%;height:100%;object-fit:contain'
   host.attachShadow({mode:'closed'}).append(v,a)
   document.documentElement.append(host)
   v.onerror=a.onerror=()=>{if(pair===next)fallback()}
   wanted.seconds=where;wanted.seek=true
   syncPair();qualities()
  }catch{dispose(next);if(token===serial){if(!pair)fallback();else qualities()}}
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
   if(performance.now()-stalled>9000)fallback()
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
 document.addEventListener('DOMContentLoaded',()=>prepare().catch(()=>{}),{once:true})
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
  if(pair){
   const label=t=>Math.min(t.width,t.height)+'P'+(Number.parseInt(t.frameRate)/Number(t.frameRate?.split?.('/')[1]||1)>50?' 60FPS':'')+(t.id===112?' +':'')
   parent.postMessage({echo:'qualities',bv,direct:true,signedIn,selected:label(pair.track),items:variants.map(t=>({code:String(t.id),label:label(t)})),width:pair.v.videoWidth,height:pair.v.videoHeight},target)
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
  if(pair){if(typeof d.code==='string')loadPair(preference);qualities();return}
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
