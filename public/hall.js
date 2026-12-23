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
  const server=shared.socket=io({...options,auth:{transportPatches:1}})
  server.on('voiceCodec',ok=>shared.opus=ok)
  server.on('chat',(name,msg)=>{
   shared.log.push([name,msg]);if(shared.log.length>100)shared.log.shift()
   for(const v of Object.values(shared.views))v.chat(name,msg)
  })
  server.on('state',update)
  server.on('transport',({uid,revision,...timing})=>{
   const v=shared.latest,queue=v?.lineup||v?.queue
   if(v?.mode!=='ktv'||queue?.[0]?.uid!==uid)return
   update({...v,...timing,queue:[{...queue[0],revision},...queue.slice(1)]})
  })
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
  const view=shared.views[mode]={
   render(v,resume){
    const button=$(mode==='ktv'?'toWatch':'ktv')
    document.title=mode==='ktv'?'EchoParty · KTV':'EchoParty · '+L('观影厅','觀影廳','シアター','Cinema')
    if(child)parent.document.title=document.title
    button.hidden=v.owner!==me
    if(resume){checkedRoom='';publicLink='';roomTime.ping()}
    render(v,resume)
    if(resume)$('messages').scrollTop=$('messages').scrollHeight
   },
   pause(){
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
