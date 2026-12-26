// HTTP media and real-time Socket.IO packets share the desktop relay socket.
// Keep at most one bulk write pending across all transfers. Voice, pings and
// room controls may enter the socket immediately between slices.
const block=24*1024
module.exports=function relayFlow(socket){
 const queue=new Set()
 let pending=false,tick=null,closed=false
 function schedule(){
  if(closed||pending||tick||!queue.size)return
  tick=setImmediate(drain)
 }
 function drain(){
  tick=null
  if(closed||socket.readyState!==1)return
  if(socket.bufferedAmount>2*block){
   tick=setTimeout(drain,5)
   return
  }
  for(const c of queue){
   queue.delete(c)
   if(c.paused||c.closed)continue
   const stream=c.res
   if(!stream.readableLength){stream.read(0);continue}
   const chunk=stream.read(Math.min(block,stream.readableLength))
   if(!chunk)continue
   const frame=Buffer.allocUnsafe(4+chunk.length)
   frame.writeUInt32BE(c.id,0);chunk.copy(frame,4)
   pending=true
   if(stream.readableLength)queue.add(c)
   else stream.read(0)
   // send() queues in FIFO order even when the HTTP response ends before
   // the socket callback. A remote cancellation discards only unread bytes.
   try{
    socket.send(frame,err=>{
     pending=false
     if(err){if(!closed)socket.terminate();return}
     schedule()
    })
   }catch{socket.terminate()}
   return
  }
 }
 function attach(id,res){
  const c={id,res,closed:false,paused:false}
  function ready(){
   if(closed||c.closed||c.paused)return
   queue.add(c)
   schedule()
  }
  res.on('readable',ready)
  ready()
  return {
   pause(){c.paused=true;queue.delete(c)},
   resume(){c.paused=false;ready()},
   cancel(){c.closed=true;queue.delete(c);res.off('readable',ready)}
  }
 }
 function close(){
  closed=true;queue.clear()
  // An already queued drain sees closed before touching the socket.
 }
 return {attach,close}
}
// A complete binary Socket.IO event consists of a header and a payload. The
// volatile flag drops the *next* event while either part is being written.
// A relay can deliver several singers' packets in the very same event-loop
// turn. Let Engine.IO drain such bursts in order, with no offline replay.
module.exports.forwardVoice=function forwardVoice(peer,event,...args){
 if(!peer?.connected||peer.conn?.readyState!=='open')return false
 const {transport,writeBuffer}=peer.conn
 if(transport.name!=='websocket'){
  if(!transport.writable)return false
  peer.volatile.emit(event,...args)
  return true
 }
 // Bound the transient backlog per receiver. 40 Opus frames cover up to
 // 800 ms from a single singer. Never build a second application queue.
 if(writeBuffer.length>=80||transport.socket?.bufferedAmount>=32768)return false
 peer.emit(event,...args)
 return true
}
// Per connected socket. Refill continuously so a delayed batch does not
// consume the next second of controls. Keep room for transport/clock events
// even when voice is arriving faster than the connection can handle.
module.exports.incomingEvents=function incomingEvents(clock=()=>performance.now()){
 const perSecond=89,reserved=12
 let balance=perSecond,stamp=clock()
 return event=>{
  const now=clock()
  if(now>stamp){
   balance=Math.min(perSecond,balance+(now-stamp)*perSecond/1000)
   stamp=now
  }
  const audio=event==='opus'||event==='voice'||event==='screenVoice'
  if(balance<1+(audio?reserved:0))return false
  balance--
  return true
 }
}
