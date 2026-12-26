// Private room signalling via the existing authenticated channel. Media can travel peer-to-peer.
const peers=hall.shared.peers,localFiles=hall.shared.files
function receiveMic(name,b){
 if(!hall.active()||!a||Object.prototype.toString.call(b)!=='[object ArrayBuffer]')return
 if(b.byteLength<26||b.byteLength>4128||b.byteLength%2)return
 const dv=new DataView(b)
 const version=dv.getUint32(0),timed=version===0x45504333
 if(timed?b.byteLength<34:version!==0x45504332)return
 const stamp=dv.getFloat64(16),id=dv.getUint32(4)
 if(a.mode==='watch'){
  if(!timed&&id===0&&a.choir.includes(name))hearTalk(name,b.slice(24),24000,stamp,true)
  return
 }
 if(!t||(t.by!==name&&!a.choir?.includes(name))||id!==parseInt(t.uid.slice(0,8),16))return
 const pitch=dv.getFloat32(8),at=dv.getFloat32(12)
 const mix=timed?[dv.getUint32(24),dv.getFloat32(28)]:null
 if(pitch>=0&&pitch<120&&Number.isFinite(at))hear(t.uid,b.slice(timed?32:24),pitch,at,name,24000,stamp,true,mix)
}
const allowedFiles=()=>hall.shared.mode==='ktv'?(hall.shared.latest.lineup||hall.shared.latest.queue):[]
function handlePeers(){
 if(!hall.active()||!a||!s.connected||!window.RTCPeerConnection)return
 for(const [name,r] of peers)if(!a.people.includes(name)){r.pc.close();peers.delete(name)}
 for(const name of a.people){
 if(name===me||a.reconnecting?.includes(name)||peers.has(name)||!a.remote?.length||(!a.remote.includes(name)&&!externalGuest))continue
 if(a.people.indexOf(me)<a.people.indexOf(name)&&Date.now()>=(peerRetry.get(name)?.at||0)){
  const failures=(peerRetry.get(name)?.failures||0)+1
  // Retry the first lost offer promptly, then ease off if this pair needs relay.
  const delay=Math.min(90000,9500*2**Math.min(4,failures-1))
  peerRetry.set(name,{failures,at:Date.now()+delay*(.9+.2*Math.random())})
  createPeer(name,true)
 }
 }
}
// Re-attempt a failed direct path in the background, without stopping relay audio.
const peerRetry=hall.shared.peerRetry??=new Map()
function repairPeers(){
 if(!hall.active()||!s?.connected)return
 for(const [name,r] of peers){
  if(r.pc.connectionState==='failed'||r.pc.connectionState==='closed'||r.mic?.readyState==='closed')r.discard()
 }
 for(const name of peerRetry.keys())if(!peers.has(name))peerRetry.delete(name)
 handlePeers()
}
window.addEventListener('online',repairPeers)
navigator.connection?.addEventListener?.('change',repairPeers)
setInterval(()=>{
 if(!hall.active()||!hall.shared.latest?.remote?.length)return
 for(const name of peerRetry.keys())if(!hall.shared.latest.people.includes(name))peerRetry.delete(name)
 handlePeers()
},2500)
// ICE may stay "connected" for seconds while media no longer arrives. Confirm
// real PCM packets over the existing timing channel, separately for each sink.
// Legacy receivers never advertise support and keep the unwrapped PCM format.
function micRoute(r,now=()=>performance.now()){
 const sampled=0x45504d31,probe=0x45505031
 const pending=new Map()
 let serial=0,capable=false,blocked=false,good=0,lastGood=-Infinity,lastTry=-Infinity,lastSend=-Infinity
 let rtt=0,lastAck=-Infinity,switches=0
 function control(text){
  const ch=r.control
  if(ch?.readyState==='open'&&ch.bufferedAmount<2048)try{ch.send(text)}catch{}
 }
 function hello(){control('ep-mic/1')}
 function feedback(text){
  if(typeof text!=='string'||!text.startsWith('ep-mic'))return false
  if(text==='ep-mic/1'&&!capable){capable=true;hello();return true}
  if(text.length>18||!/^ep-mic!\d{1,10}$/.test(text))return true
  const id=+text.slice(7),at=pending.get(id)
  if(at==null)return true
  const time=now(),age=time-at
  if(age<0||age>1600)return true
  for(const [key,t] of pending)if(t<=at)pending.delete(key)
  lastAck=time;rtt=rtt?rtt*.78+age*.22:age
  if(blocked){
   // Two distinct, timely round trips are required before resuming direct.
   good=age>800?0:time-lastGood<700?good+1:1
   lastGood=time
   if(good>=2){blocked=false;pending.clear();switches++}
  }
  return true
 }
 function receive(bytes){
  if(Object.prototype.toString.call(bytes)!=='[object ArrayBuffer]'||bytes.byteLength<8||bytes.byteLength>4136)return
  const view=new DataView(bytes),kind=view.getUint32(0)
  if(kind!==probe&&kind!==sampled)return bytes
  if(bytes.byteLength<34||bytes.byteLength%2)return
  control('ep-mic!'+view.getUint32(4))
  if(kind===sampled)return bytes.slice(8)
 }
 function divert(){
  if(!blocked){blocked=true;switches++;pending.clear();good=0;lastTry=-Infinity}
 }
 function send(pcm){
  const ch=r.mic
  if(ch?.readyState!=='open'||r.pc.connectionState!=='connected')return false
  if(!capable){
   if(ch.bufferedAmount>=4096)return false
   try{ch.send(pcm);return true}catch{return false}
  }
  const time=now()
  if(time-lastSend>450){pending.clear();good=0;lastTry=-Infinity}
  lastSend=time
  const oldest=pending.values().next().value
  const deadline=Math.min(1550,Math.max(550,3*rtt+220))
  if(ch.bufferedAmount>=4096||pending.size>=3&&time-oldest>deadline)divert()
  if(ch.bufferedAmount>=4096)return false
  try{
   if(time-lastTry>=(blocked?210:140)){
    const packet=new Uint8Array(pcm.byteLength+8),view=new DataView(packet.buffer)
    const id=serial=(serial+1)>>>0
    view.setUint32(0,blocked?probe:sampled);view.setUint32(4,id)
    // During fallback the probe contains padding only. Keep the packet size
    // representative even on a path that passes small keepalives but loses PCM.
    if(!blocked)packet.set(pcm,8)
    pending.set(id,time);lastTry=time
    if(pending.size>16)pending.delete(pending.keys().next().value)
    ch.send(packet)
   }else if(!blocked)ch.send(pcm)
   return !blocked
  }catch{divert();return false}
 }
 return {send,receive,hello,feedback,get blocked(){return blocked},get switches(){return switches},
  get rtt(){return now()-lastAck<2500?Math.round(rtt):null}}
}
function createPeer(name,offer){
 const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]})
 const r={pc,ice:[],parts:new Map(),discard}
 r.voice=micRoute(r)
 peers.set(name,r)
 function signal(data){if(peers.get(name)===r&&s.connected)s.emit('signal',name,data)}
 function channels(ch){
 ch.binaryType='arraybuffer'
 if(ch.label==='mic'){
 r.mic=ch
 ch.onopen=()=>{if(peers.get(name)===r){clearTimeout(watchdog);peerRetry.delete(name)}}
 ch.onclose=()=>{if(peers.get(name)===r)discard()}
 ch.onmessage=({data:b})=>{
  if(peers.get(name)!==r||r.mic!==ch)return
  const bytes=r.voice.receive(b)
  if(bytes)hall.shared.views[hall.shared.mode]?.mic(name,bytes)
 }
 }else if(ch.label==='timing'){
  r.control=ch
  ch.onopen=()=>{
   if(peers.get(name)!==r)return
   r.voice.hello()
   for(const delay of [370,1350])setTimeout(()=>{if(r.control===ch&&peers.get(name)===r)r.voice.hello()},delay)
   if(name!==hall.shared.latest?.owner)return
   roomTime.probe()
   for(const delay of [230,640])setTimeout(()=>{if(r.control===ch&&peers.get(name)===r)roomTime.probe()},delay)
  }
  ch.onmessage=({data})=>{
   if(peers.get(name)===r&&r.control===ch&&!r.voice.feedback(data)&&!roomTime.directMessage(name,ch,data))hall.shared.quickControl?.(name,data)
  }
 }else if(ch.label==='file'){
 r.file=ch
 ch.onmessage=async({data})=>{
 if(typeof data==='string'){
 let msg
 try{msg=JSON.parse(data)}catch{return}
 if(msg?.get&&allowedFiles().some(q=>q.by===me&&(q.file===msg.get||q.mv===msg.get))){
 let file=localFiles.get(msg.get);if(!file||r.sending)return
 r.sending=true
 try{
 ch.send(JSON.stringify({id:msg.get,size:file.size,type:file.type}))
 for(let i=0;i<file.size;i+=16384){
 while(ch.readyState==='open'&&ch.bufferedAmount>131072)await new Promise(resolve=>setTimeout(resolve,12))
 if(ch.readyState!=='open'||!allowedFiles().some(q=>q.file===msg.get||q.mv===msg.get))break
 ch.send(await file.slice(i,i+16384).arrayBuffer())
 }
 }catch{}finally{r.sending=false}
 }else{
 let job=r.parts.get(msg?.id)
 r.receiving=null
 if(job&&msg.size>0&&msg.size<=300000000&&/^(audio|video)\/[a-z0-9-]+$/i.test(msg.type)){
 job.size=msg.size;job.type=msg.type;r.receiving=job;job.refresh()
 }
 }
 }else if(r.receiving){
 let job=r.receiving
 if(!r.parts.has(job.id))return
 job.bytes+=data.byteLength
 if(job.bytes>job.size){job.done(null);return}
 job.chunks.push(data);job.refresh()
 if(job.bytes===job.size)job.done(new Blob(job.chunks,{type:job.type}))
 }
 }
 }
 }
 // A lost offer can leave a peer in 'new' forever. Keep relay audio live during retries.
 function discard(){
  clearTimeout(watchdog)
  if(peers.get(name)===r)peers.delete(name)
  pc.close()
 }
 let watchdog=setTimeout(discard,offer?9500:14000)
 pc.onicecandidate=e=>{if(e.candidate&&peers.get(name)===r)signal({ice:e.candidate.toJSON()})}
 pc.onconnectionstatechange=()=>{
  if(peers.get(name)!==r)return
  if(pc.connectionState==='connected'){clearTimeout(watchdog);if(r.mic?.readyState!=='open')watchdog=setTimeout(discard,6000);return}
  if(pc.connectionState==='disconnected'){clearTimeout(watchdog);watchdog=setTimeout(discard,4500);return}
  if(!['failed','closed'].includes(pc.connectionState))return
  clearTimeout(watchdog)
  peers.delete(name)
  if(pc.connectionState==='failed')pc.close()
 }
 pc.ondatachannel=e=>channels(e.channel)
 if(offer){
 channels(pc.createDataChannel('mic',{ordered:true,maxPacketLifeTime:80}))
 channels(pc.createDataChannel('timing',{ordered:false,maxRetransmits:0}))
 channels(pc.createDataChannel('file'))
 pc.createOffer().then(x=>pc.setLocalDescription(x)).then(()=>signal({desc:pc.localDescription})).catch(discard)
 }
 return r
}
async function negotiate(name,msg){
 if(!hall.shared.latest?.people.includes(name)||name===me||!window.RTCPeerConnection)return
 let r=peers.get(name)
 if(msg.desc?.type==='offer'){r?.discard();r=createPeer(name,false)}
 if(!r)return
 try{
 if(msg.desc){
 await r.pc.setRemoteDescription(msg.desc)
 for(let c of r.ice)await r.pc.addIceCandidate(c).catch(()=>{})
 r.ice=[]
 if(msg.desc.type==='offer'){
 await r.pc.setLocalDescription(await r.pc.createAnswer())
 s.emit('signal',name,{desc:r.pc.localDescription})
 }
 }else if(msg.ice){if(r.pc.remoteDescription)await r.pc.addIceCandidate(msg.ice).catch(()=>{});else if(r.ice.length<64)r.ice.push(msg.ice)}
 }catch{r.discard()}
}
// Use one framed datagram format in both modes. This prevents a late KTV
// packet from being played as movie chat. Timestamp is independent of scoring.
function transmit(uid,buffer,pitch,at,stamp,mix){
 if(!s.connected||s.recovery&&s.recovery.state!=='online')return
 const sent=[]
 let data
 for(const [name,r] of peers)if(r.mic?.readyState==='open'&&r.pc.connectionState==='connected'&&a.people.includes(name)&&!a.reconnecting?.includes(name)){
  if(!data){
   data=new Uint8Array((mix?32:24)+buffer.byteLength)
   const dv=new DataView(data.buffer)
   dv.setUint32(0,mix?0x45504333:0x45504332);dv.setUint32(4,uid?parseInt(uid.slice(0,8),16):0)
   dv.setFloat32(8,pitch);dv.setFloat32(12,at);dv.setFloat64(16,stamp||0)
   if(mix){dv.setUint32(24,mix[0]);dv.setFloat32(28,mix[1])}
   data.set(new Uint8Array(buffer),mix?32:24)
  }
  if(r.voice.send(data))sent.push(name)
 }
 if(sent.length>=a.people.length-1){voiceRelay.resetSend();return}
 if(!s.connected||voiceRelay.send(uid,new Int16Array(buffer),pitch,at,sent,stamp,mix))return
 if(uid)emitLive(s,'voice',uid,hall.wire(buffer),pitch,at,sent,stamp,mix)
 else emitLive(s,'screenVoice',hall.wire(buffer),sent,stamp)
}
async function directFile(x,url,abort){
 if(!url.startsWith('/audio/')||x.biliAudio&&url==='/audio/'+x.file&&!localFiles.has(x.file))return
 let id=url.slice(7)
 if(x.by===me)return localFiles.get(id)
 if(!a.remote?.length)return
 for(let i=0;i<30&&peers.get(x.by)?.file?.readyState!=='open'&&!abort.aborted;i++)await new Promise(resolve=>setTimeout(resolve,100))
 let r=peers.get(x.by)
 if(r?.file?.readyState!=='open'||abort.aborted)return
 return new Promise(resolve=>{
 let timer
 const job={id,bytes:0,chunks:[],done(value){clearTimeout(timer);r.parts.delete(id);if(r.receiving===job)r.receiving=null;resolve(value)},refresh(){clearTimeout(timer);timer=setTimeout(()=>job.done(null),4000)}}
 r.parts.set(id,job);job.refresh()
 try{r.file.send(JSON.stringify({get:id}))}catch{job.done(null)}
 })
}
// Use the bundled composition on clients without requiring a media download.
function practiceBlob(notes){
 const sr=24000,out=new Float32Array(40*sr)
 let seed=7
 function tone(t,m,d,v,kind=0){
 const f=2*Math.PI*440*2**((m-69)/12),i=Math.round(t*sr)
 for(let j=0;j<sr*d;j++){
 let x=j/sr,u=f*x,y
 if(kind===1)y=Math.sin(2*Math.PI*(48*x+2.6*(1-Math.exp(-40*x))))*Math.exp(-14*x)
 else if(kind===2)y=((seed=seed*16807%2147483647)/1073741824-1)*1.73*Math.exp(-60*x)
 else if(kind===3)y=Math.sin(u+.06*Math.sin(32*x))+.15*Math.sin(2*u)
 else y=(Math.sin(u)+.24*Math.sin(2.003*u)+.1*Math.sin(3*u))*Math.exp(-2*x/d)
 out[i+j]+=v*y*Math.min(1,x*160)*Math.min(1,(d-x)*18)
 }
 }
 for(let i=0;i<19;i++){
 let t=i*2,c=[[48,55,59,64],[43,50,59,62],[45,52,55,60],[41,48,55,57]][i%4]
 c.forEach((n,j)=>tone(t+j*.03,n,1.88,.08))
 for(let j=0;j<8;j++)tone(t+j*.25,c[[1,2,3,2][j%4]]+12,.24,.033)
 for(let j=0;j<4;j++){
 tone(t+j*.5,c[0]-12,.44,.16);tone(t+j*.5,0,.36,.22,1);tone(t+j*.5+.25,0,.14,.048,2)
 if(j%2)tone(t+j*.5,0,.22,.12,2)
 }
 }
 for(let [t,d,n] of notes)tone(t,n,d,.115,3)
 const y=Int16Array.from(out,x=>Math.max(-32767,Math.min(32767,x*30000))),size=y.byteLength
 return new Blob(['RIFF',new Uint32Array([size+36]),'WAVEfmt ',new Uint32Array([16]),new Uint16Array([1,1]),new Uint32Array([sr,sr*2]),new Uint16Array([2,16]),'data',new Uint32Array([size]),y],{type:'audio/wav'})
}
