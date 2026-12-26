// One resampler per input. Preserve fractional phase between capture callbacks.
// Filtering before decimation prevents high frequency noise from folding into the voice band.
function speechSampler(rate){
 const outRate=24000, taps=32,phases=160,cutoff=.88*Math.min(1,outRate/rate)
 const filters=Array.from({length:phases},(_,index)=>{
  const weights=new Float32Array(taps)
  let sum=0
  for(let k=0;k<taps;k++){
   const x=k-(taps/2-1)-index/phases
   const win=.5+.5*Math.cos(Math.PI*x/(taps/2))
   weights[k]=win*(x===0?cutoff:Math.sin(Math.PI*cutoff*x)/(Math.PI*x))
   sum+=weights[k]
  }
  return weights.map(x=>x/sum)
 })
 let saved=new Float32Array(taps-1),phase=0
 return x=>{
  const samples=new Float32Array(saved.length+x.length)
  samples.set(saved);samples.set(x,saved.length)
  const count=Math.ceil((outRate*x.length-phase)/rate),pcm=new Int16Array(count)
  for(let i=0;i<count;i++,phase+=rate){
   const first=Math.floor(phase/outRate),weights=filters[Math.floor(phase%outRate*phases/outRate)]
   let y=0
   for(let j=0;j<taps;j++)y+=weights[j]*samples[first+j]
   pcm[i]=Math.round(Math.max(-1,Math.min(1,y))*32767)
  }
  saved.set(samples.subarray(x.length))
  phase-=x.length*outRate
  return pcm
 }
}
// Socket.IO can mark a WebSocket unwritable for a single microtask between
// the JSON header and its binary attachment. Preserve short encoder bursts
// without carrying a backlog across a disconnect. The website adapter already
// bounds its own WebSocket queue and does not expose Engine.IO.
function emitLive(socket,op,...args){
 if(!socket.connected||socket.recovery&&socket.recovery.state!=='online')return false
 const engine=socket.io?.engine,transport=engine?.transport
 if(!engine?.writeBuffer||transport?.name!=='websocket'){
  if(transport?.writable===false)return false
  socket.volatile.emit(op,...args)
  return true
 }
 const ws=transport.ws
 if(engine.readyState!=='open'||engine._hasPingExpired?.()||ws?.readyState!==1||
    engine.writeBuffer.length>=24||ws.bufferedAmount>=12288)return false
 socket.emit(op,...args)
 return true
}
// Compress only the relay leg. Direct peers, recording, monitors and pitch detection keep their PCM.
const voiceRelay=(()=>{
 const decoderConfig={codec:'opus',numberOfChannels:1,sampleRate:48000}
 const encodeConfig={...decoderConfig,sampleRate:24000,bitrate:64000,opus:{frameDuration:20000}}
 const frameSize=480,decoders=new Map()
 let allowed=false,failed=false,encoder,source,packet=new Int16Array(frameSize),fill=0,tick=0
 function resetSend(){
  if(encoder?.state==='configured')encoder.close()
  encoder=null;source=null;fill=tick=0
 }
 function reset(){
  resetSend()
  for(const {decoder} of decoders.values())if(decoder.state==='configured')decoder.close()
  decoders.clear()
 }
 function fallback(){
  const notify=!failed
  failed=true;allowed=false;reset()
  if(notify&&s.connected)s.emit('voiceCodec',false)
 }
 async function announce(){
  if(failed||!window.AudioEncoder||!window.AudioDecoder||!window.AudioData||!window.EncodedAudioChunk)return
  try{
   const [enc,dec]=await Promise.all([AudioEncoder.isConfigSupported(encodeConfig),AudioDecoder.isConfigSupported(decoderConfig)])
   if(enc.supported&&dec.supported&&enc.config.opus?.frameDuration===20000&&s.connected&&!failed)s.emit('voiceCodec',true)
  }catch{fallback()}
 }
 function init(socket){
  if(!hall.child)socket.on('connect',announce)
  else allowed=!!hall.shared.opus
  socket.on('disconnect',()=>{allowed=false;reset()})
  socket.on('voiceCodec',yes=>{
   allowed=!!yes&&!failed
   if(!allowed)reset()
  })
  socket.on('opus',receive)
 }
 function valid(uid,name){
  if(!hall.active()||!a?.people.includes(name))return false
  if(a.mode==='watch')return uid===''&&a.choir.includes(name)
  return playing&&t?.uid===uid&&(t.by===name||a.choir?.includes(name))
 }
 function start(uid){
  resetSend()
  const frames=[]
  const enc=encoder=new AudioEncoder({
   output:chunk=>{
    if(encoder!==enc)return
    const f=frames.shift()
    if(!f||chunk.duration!==20000||chunk.byteLength>1275)return fallback()
    if(!s.connected||!valid(uid,me))return
    const bytes=new Uint8Array(chunk.byteLength)
    chunk.copyTo(bytes)
    emitLive(s,'opus',uid,hall.wire(bytes.buffer),f.pitch,f.at,f.sent,f.stamp,f.mix)
   },error:()=>{if(encoder===enc)fallback()}
  })
  enc.configure({...encodeConfig,bitrate:uid?64000:40000})
  source={uid,frames}
 }
 function send(uid,pcm,pitch,at,sent,stamp,mix){
  if(!allowed||!s.connected)return false
  try{
   if(uid!==source?.uid)start(uid)
   // A stalled JS task should reset only this stale queue, not change the codec of the whole room.
   if(encoder.encodeQueueSize>8||source.frames.length>12)start(uid)
   for(let j=0;j<pcm.length;){
    const n=Math.min(frameSize-fill,pcm.length-j)
    packet.set(pcm.subarray(j,j+n),fill);j+=n;fill+=n
    if(fill<frameSize)break
    fill=0
    const data=new AudioData({format:'s16',numberOfChannels:1,numberOfFrames:frameSize,sampleRate:24000,timestamp:tick++*20000,data:packet})
    const offset=(j-frameSize/2-pcm.length/2)/24000
    source.frames.push({pitch,at:Math.max(0,at+offset),sent,stamp:stamp?stamp+offset*1000:null,mix:mix?[mix[0],mix[1]+offset]:null})
    try{encoder.encode(data)}finally{data.close()}
   }
   return true
  }catch{fallback();return false}
 }
 function receive(name,uid,bytes,pitch,at,stamp,mix){
  if(uid&&mix&&mix[0]!==a?.mixEpoch)return
  if(!allowed||!valid(uid,name)||Object.prototype.toString.call(bytes)!=='[object ArrayBuffer]'||bytes.byteLength>1275)return
  try{
   for(const [who,d] of decoders)if(!valid(d.uid,who)){
    d.decoder.close();decoders.delete(who)
   }
   let entry=decoders.get(name)
   // Relay bursts exceeding 320 ms are normal on uneven routes. Give the
   // decoder room for a bounded batch; the listener timeline rejects late
   // frames individually. Never evict the first sixteen as a group on arrival.
   if(entry&&entry.frames.length>=(uid&&mix?60:30)){
    decoders.delete(name)
    if(entry.decoder.state==='configured')entry.decoder.close()
    entry=null
   }
   if(!entry){
    entry={uid,frames:[],tick:0}
    const decoder=entry.decoder=new AudioDecoder({
     output:audio=>{
      try{
       if(entry!==decoders.get(name))return
       const f=entry.frames.shift()
       if(!f||!valid(uid,name))return
       if(audio.numberOfChannels!==1||audio.numberOfFrames!==audio.sampleRate/50)return fallback()
       const pcm=new Float32Array(audio.numberOfFrames)
       audio.copyTo(pcm,{planeIndex:0,format:'f32-planar'})
       if(uid)hear(uid,pcm,f.pitch,f.at,name,audio.sampleRate,f.stamp,false,f.mix)
       else hearTalk(name,pcm,audio.sampleRate,f.stamp)
      }catch{fallback()}finally{audio.close()}
     },error:()=>{if(decoders.get(name)===entry)fallback()}
    })
    decoder.configure(decoderConfig);decoders.set(name,entry)
   }
   entry.frames.push({pitch,at,stamp,mix})
   entry.decoder.decode(new EncodedAudioChunk({type:'key',timestamp:entry.tick++*20000,duration:20000,data:bytes}))
  }catch{fallback()}
 }
 return {init,send,reset,resetSend,enabled:()=>allowed}
})()
