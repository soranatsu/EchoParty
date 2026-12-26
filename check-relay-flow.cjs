// Loopback HTTP plus a deterministic, bandwidth-limited WebSocket write queue.
// The byte count is application backlog at the sender, not a WAN RTT.
const assert=require('node:assert/strict'),http=require('node:http')
const {once}=require('node:events'),{setTimeout:wait}=require('node:timers/promises')
const relayFlow=require('./relay-flow')
async function run(legacy){
 const size=2*1024*1024+53
 const synth=id=>Buffer.alloc(size,id)
 const server=http.createServer((req,res)=>res.end(synth(+req.url.slice(1))))
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const writes=[],received=[[],[],[],[]],seen=[]
 let max=0,busy=false,controls=[],stopped=false
 const socket={readyState:1,bufferedAmount:0,terminate(){throw Error('unexpected close')},send(data,cb){
  writes.push([data,cb,performance.now()])
  this.bufferedAmount+=data.length
  max=Math.max(max,this.bufferedAmount)
  pump()
 }}
 async function pump(){
  if(busy||!writes.length)return
  busy=true
  while(writes.length){
   const [chunk,cb,at]=writes.shift()
   if(chunk.length<4)controls.push(performance.now()-at)
   else{
    await wait(Math.max(1,chunk.length/4096))
    const id=chunk.readUInt32BE()
    received[id].push(chunk.subarray(4))
    seen.push(id)
   }
   socket.bufferedAmount-=chunk.length
   cb?.()
  }
  busy=false
 }
 const flow=relayFlow(socket)
 const voice=setInterval(()=>{if(!stopped)socket.send(Buffer.from([1]))},20)
 try{
  const open=id=>new Promise((resolve,reject)=>{
   const req=http.get('http://127.0.0.1:'+server.address().port+'/'+id,res=>{
    const end=once(res,'end')
    if(legacy){
     res.on('data',b=>{const frame=Buffer.alloc(4+b.length);frame.writeUInt32BE(id);b.copy(frame,4);socket.send(frame)})
     return resolve({end})
    }
    const lane=flow.attach(id,res)
    if(id===1)lane.pause()
    if(id===3){lane.pause();lane.cancel();res.destroy()}
    resolve({end,lane})
   })
   req.on('error',reject)
  })
  const [a,b]=await Promise.all([open(1),open(2)])
  if(!legacy){
   await open(3)
   await wait(75)
   assert.equal(received[1].length,0)
   assert(received[2].length)
   a.lane.resume()
  }
  await Promise.all([a.end,b.end])
  while(socket.bufferedAmount>=1024)await wait(5)
  stopped=true;clearInterval(voice)
  while(busy)await wait(5)
  for(const id of [1,2])assert.deepEqual(Buffer.concat(received[id]),synth(id))
  assert.equal(received[3].length,0)
  if(!legacy){
   assert(max<32*1024)
   assert(seen.lastIndexOf(2)>seen.indexOf(1))
   assert(seen.lastIndexOf(1)>seen.indexOf(2))
  }
  controls.sort((a,b)=>a-b)
  return {maxBytes:max,controlP95Ms:Math.round(controls[Math.floor(.95*controls.length)]),probes:controls.length}
 }finally{
  clearInterval(voice);flow.close()
  server.closeAllConnections();server.close()
 }
}
;(async()=>{
 const base=await run(true),now=await run(false)
 console.log({base,now})
 assert(base.maxBytes>now.maxBytes*10&&base.probes>10&&base.controlP95Ms>now.controlP95Ms)
 assert(now.probes>10&&now.controlP95Ms<80)
})().catch(e=>{console.error(e.message);process.exitCode=1})
