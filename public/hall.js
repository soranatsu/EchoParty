// A second seek can be issued before the first one comes back over the relay.
// Only the local slider previews a request. Media, peers and scoring keep the room clock.
const seekPreview=(()=>{
 let pending=[],timer
 function clear(){
  pending=[];clearTimeout(timer)
  document.getElementById('seek')?.removeAttribute('aria-busy')
 }
 function begin(value){
  pending.push(value)
  if(pending.length>48)pending.shift()
  document.getElementById('seek')?.setAttribute('aria-busy','true')
  const rtt=roomTime.rtt()||0
  clearTimeout(timer);timer=setTimeout(clear,Math.min(6000,Math.max(2400,2*rtt+800)))
  return value
 }
 function confirm(offset){
  if(!pending.length)return
  // A change from another controller supersedes unmatched local requests.
  const index=pending.findIndex(x=>Math.abs(x-offset)<.025)
  if(index<0||index===pending.length-1)clear()
  else pending.splice(0,index+1)
 }
 return {begin,clear,confirm,get target(){return pending.at(-1)}}
})()

// Two retained views, one room socket, clock and set of peer connections per tab.
// Only the foreground view owns playback and capture. A selected File stays in its view.
const hall=(()=>{
 const mode=document.getElementById('ktv')?'watch':'ktv'
 const child=parent!==window&&location.pathname==='/hall-'+mode
 const shared=child?parent.echoPartyRoom:(window.echoPartyRoom={
  mode,views:{},log:[],peers:new Map(),files:new Map(),toWire:b=>new Uint8Array(b).slice().buffer
 })
 let frame
 const active=()=>shared.mode===mode
 function socket(options){
  if(child)return shared.socket
  const tab=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
  const server=shared.socket=io({reconnectionDelay:450,reconnectionDelayMax:4600,randomizationFactor:.3,timeout:9500,...options,auth:{transportPatches:1,tab}})
  if(typeof server.io?.on==='function'){
   const retry=server.retryLink=()=>{if(!server.connected&&server.active&&navigator.onLine)server.connect()}
   const feedback=server.recovery={state:'online',attempt:0}
   server.on('disconnect',reason=>{
    feedback.state=reason==='io server disconnect'?'closed':'retry'
    feedback.attempt=0
   })
   server.io.on('reconnect_attempt',n=>{feedback.attempt=n})
   server.on('connect',()=>{feedback.state='online';feedback.attempt=0})
   window.addEventListener('online',retry)
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)retry()})
  }
  server.on('peerHold',name=>{
   const v=shared.latest
   if(v?.people.includes(name))v.reconnecting=[...new Set([...(v.reconnecting||[]),name])]
  })
  server.on('relayHealth',value=>{
   const history=value?.state==='online'?shared.relay?.history||[]:[]
   if(Number.isFinite(value?.rtt))history.push(value.rtt)
   shared.relay=value?{...value,at:Date.now(),history:history.slice(-10)}:null
  })
  server.on('voiceCodec',ok=>shared.opus=ok)
  server.on('chat',(name,msg)=>{
   shared.log.push([name,msg]);if(shared.log.length>100)shared.log.shift()
   for(const v of Object.values(shared.views))v.chat(name,msg)
  })
  // The room server remains authoritative. Forward only timing that the owner
  // has already received. A late relay copy of the same command is idempotent.
  const latest=()=>shared.latest?.frame||0
  const route=shared.playbackPath={received:0,relay:0}
  function forward(mode,p){
   if(!p.frame||shared.latest?.owner!==me||!server.connected)return
   const raw=JSON.stringify([mode,p])
   if(raw.length>2048)return
   for(const [name,r] of shared.peers){
    const ch=r.control
    if(!shared.latest.people.includes(name)||ch?.readyState!=='open'||ch.bufferedAmount>4096)continue
    try{ch.send(raw)}catch{}
   }
  }
  function transport(p,direct=false){
   const {uid,revision,...timing}=p
   const v=shared.latest,queue=v?.lineup||v?.queue
   if(v?.mode!=='ktv'||queue?.[0]?.uid!==uid||p.frame&&p.frame<=latest())return false
   if(!direct)forward('ktv',p)
   update({...v,...timing,queue:[{...queue[0],revision},...queue.slice(1)]})
   return true
  }
  shared.quickControl=(sender,raw)=>{
   const v=shared.latest
   if(!server.connected||!v||sender!==v.owner||sender===me||typeof raw!=='string'||raw.length>2048)return
   let data
   try{data=JSON.parse(raw)}catch{return}
   if(!Array.isArray(data))return
   const [mode,p]=data
   if(!p||mode!==v.mode||!v.frame||p.frame!==v.frame+1)return
   const {frame,uid,revision,start,offset,now}=p
   if(![frame,revision,start,offset,now].every(Number.isFinite)||offset<0||offset>86400)return
   if(mode==='watch'){
    if(!v.available||v.film?.uid!==uid||revision<=v.revision)return
    update({...v,frame,revision,start,offset,now})
   }else{
    const {mixEpoch,autoStart,choir,mics,cue}=p
    if(!Number.isInteger(mixEpoch)||mixEpoch<(v.mixEpoch||0)||!Number.isFinite(cue)||!Number.isSafeInteger(revision)||revision<(v.lineup||v.queue)?.[0]?.revision||
       !Array.isArray(choir)||!choir.every(n=>v.people.includes(n))||!Array.isArray(mics)||
       !mics.every(row=>Array.isArray(row)&&v.people.includes(row[0])&&Number.isFinite(row[1])&&row.length===2))return
    if(!transport({frame,uid,revision,start,offset,now,mixEpoch,autoStart:!!autoStart,choir,mics,cue},true))return
   }
   route.received++;route.at=Date.now()
  }
  server.on('state',next=>{
   const old=shared.latest
   if(next.frame&&old?.code===next.code&&next.frame<latest())return
   if(next.mode==='watch'&&next.film&&old?.mode==='watch'&&old.available&&next.available&&
      next.film.uid===old.film?.uid&&next.owner===me&&next.revision>old.revision){
    const {frame,revision,start,offset,now}=next
    forward('watch',{frame,uid:next.film.uid,revision,start,offset,now})
   }
   update(next)
  })
  server.on('transport',patch=>{if(transport(patch))route.relay++})
  return server
 }
 function update(v){
  const change=shared.mode!==v.mode
  if(change){
   shared.views[shared.mode]?.pause()
   shared.mode=v.mode
   history.replaceState(null,'',v.mode==='watch'?'/watch.html#'+v.code:(externalGuest?'/index.html#':'/#')+v.code)
   if(active()&&$('retryHall'))dialog.close()
   if(!active()&&!frame){
    frame=document.createElement('iframe')
    frame.id='hallView';frame.title=v.mode==='watch'?'EchoParty Cinema':'EchoParty KTV'
    frame.allow='autoplay; fullscreen; microphone'
    frame.src='/hall-'+v.mode+'#'+v.code
    frame.onload=()=>{
     setTimeout(()=>{if(!shared.views[v.mode]&&shared.mode===v.mode){
      // A failed subpage request can be retried without abandoning the room.
      frame.hidden=true;document.body.classList.remove('hallAway')
      modal('EchoParty','<button id="retryHall">'+L('重新加载房间','重試','再試行','Reload room')+'</button>')
      $('retryHall').onclick=()=>{dialog.close();frame.hidden=false;document.body.classList.add('hallAway');frame.src=frame.src}
     }},1800)
    }
    document.body.append(frame)
   }
   document.body.classList.toggle('hallAway',!active())
   if(frame)frame.hidden=active()
  }
  shared.latest=v
  shared.views[v.mode]?.render(v,change)
 }
 function bind(render,pause){
  bindNumber()
  let restore=false,silence
  shared.socket.on('disconnect',reason=>{
   seekPreview.clear();clearTimeout(silence)
   restore=reason!=='io server disconnect'&&active()
   if(restore)silence=setTimeout(()=>{
    if(restore&&active()){restore=false;mode==='ktv'?stopMic():stopTalk()}
   },65000)
  })
  const view=shared.views[mode]={
   render(v,resume){
    const button=$(mode==='ktv'?'toWatch':'ktv')
    document.title=mode==='ktv'?'EchoParty · KTV':'EchoParty · '+L('观影厅','觀影廳','シアター','Cinema')
    if(child)parent.document.title=document.title
    button.hidden=v.owner!==me
    if(resume){checkedRoom='';publicLink='';roomTime.ping()}
    render(v,resume)
    if(restore){
     restore=false;clearTimeout(silence)
     // Only a live, already-open microphone can resume. Never ask for capture on reconnect.
     if(mode==='watch'&&talkStream?.getAudioTracks().some(track=>track.readyState==='live'))s.emit('screenMic',true)
     if(mode==='ktv'&&micSongId&&micSongId===t?.uid&&stream?.getAudioTracks().some(track=>track.readyState==='live'))s.emit('choir',micSongId,true,voiceTiming.mixDelay())
    }
    if(resume)$('messages').scrollTop=$('messages').scrollHeight
   },
   pause(){
    seekPreview.clear()
    if(dialog.open)dialog.close()
    if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
    document.querySelector('.theater')?.classList.remove('theater')
    pause()
   },
   chat,mic:receiveMic
  }
  if(child){
   for(const pair of shared.log)chat(...pair,true)
   if(active()&&shared.latest)view.render(shared.latest,true)
  }
 }
 return {shared,active,child,socket,bind,wire:b=>child?shared.toWire(b):b}
})()
