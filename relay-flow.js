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
