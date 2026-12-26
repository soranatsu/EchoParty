// Socket.IO marks a WS temporarily unwritable while the binary header and data
// are in flight. Replay a realistic batch from two singers in one Node turn.
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events')
const {Server}=require('socket.io'),{io:client}=require('socket.io-client')
const {forwardVoice,incomingEvents}=require('./relay-flow')
function ingress(){
 let now=0
 const allow=incomingEvents(()=>now)
 let accepted=0
 // A long uplink gap delivers many valid Opus frames in one read. Continuous
 // control and keepalives must not be starved even if the oldest audio is late.
 for(let i=0;i<150;i++)if(allow(['voice','screenVoice','opus'][i%3]))accepted++
 assert.equal(accepted,77)
 for(const op of ['control','syncPing','signal','choir','linkStats','voiceCodec','watch','chat','join','voiceCodec','control','syncPing'])assert(allow(op))
 assert(!allow('chat'))
 now+=12;assert(allow('control'));assert(!allow('control'))
 now+=3000;assert.equal(Array.from({length:150},()=>allow('chat')).filter(Boolean).length,89)
 assert(!allow('opus'))
 // 50 fps plus controls, delivered in 300 ms clumps, then a 1 s stall.
 now+=1600
 for(const count of [15,15,15,50,15,15,15,15]){
  now+=20*count
  for(let i=0;i<count;i++)assert(allow('opus'))
  assert(allow('syncPing'));assert(allow('control'))
 }
 console.log('Input rate, reserved room controls, refill and isolated 1 s audio burst OK')
}
ingress()
async function trial(){
 const server=http.createServer(),io=new Server(server)
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const join=once(io,'connection')
 const c=client('http://127.0.0.1:'+server.address().port,{transports:['websocket'],reconnection:false})
 try{
  const [peer]=await join
  const received=[]
  for(const event of ['opus','voice','screenVoice']){
   c.on(event,(who,n,data)=>{
    assert.equal(data.length,event==='opus'?160:960)
    assert.equal(data[0],n)
    received.push([event,who,n])
   })
  }
  async function burst(legacy){
   received.length=0
   const done=once(c,'after')
   const expected=[]
   for(let n=0;n<12;n++)for(const event of ['opus','voice','screenVoice']){
    const data=Buffer.alloc(event==='opus'?160:960,n)
    const who='s'+(n%2)
    expected.push([event,who,n])
    if(legacy)peer.volatile.emit(event,who,n,data)
    else assert.equal(forwardVoice(peer,event,who,n,data),true)
   }
   peer.emit('after')
   await done
   if(!legacy)assert.deepEqual(received,expected)
   return received.length
  }
  const prior=await burst(true),now=await burst(false)
  let time=0,old=0,oldControl=0,newControl=0,voice=0
  const accept=incomingEvents(()=>time)
  peer.use(([event],next)=>{
   if(++old<90&&event==='control')oldControl++
   if(accept(event))next()
  })
  peer.on('opus',()=>voice++)
  peer.on('control',()=>{newControl++;peer.emit('accepted',voice)})
  const ack=once(c,'accepted')
  for(let i=0;i<100;i++)c.emit('opus',Buffer.alloc(160))
  c.emit('control')
  assert.deepEqual(await ack,[77])
  assert.equal(oldControl,0);assert.equal(newControl,1)
  console.log('Control after 100 frames, fixed-window:',oldControl,'reserved:',newControl)
  console.log('Frames received in order. Per-turn volatile baseline:',prior,'bounded relay:',now,'of 36')
  const sink={connected:true,conn:{readyState:'open',transport:{name:'websocket',writable:false,socket:{bufferedAmount:0}},writeBuffer:[]},emit(){this.conn.writeBuffer.push('header','binary')}}
  for(let i=0;i<100;i++)assert.equal(forwardVoice(sink,'opus'),i<40)
  assert.equal(sink.conn.writeBuffer.length,80)
  sink.conn.writeBuffer=[];sink.conn.transport.socket.bufferedAmount=32768
  assert.equal(forwardVoice(sink,'voice'),false)
  sink.conn.transport.socket.bufferedAmount=0
  assert.equal(forwardVoice(sink,'voice'),true)
  sink.conn.transport.name='polling'
  assert.equal(forwardVoice(sink,'voice'),false)
  sink.connected=false
  assert.equal(forwardVoice(sink,'screenVoice'),false)
  assert.equal(forwardVoice(null,'voice'),false)
  console.log('Backpressure, recovery, offline and polling limits OK')
 }finally{c.close();io.close();server.close()}
}
const timer=setTimeout(()=>{console.error('timeout');process.exit(1)},10000)
trial().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>clearTimeout(timer))
