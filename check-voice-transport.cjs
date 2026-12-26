// Socket.IO marks a WS temporarily unwritable while the binary header and data
// are in flight. Replay a realistic batch from two singers in one Node turn.
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events')
const {Server}=require('socket.io'),{io:client}=require('socket.io-client')
const {forwardVoice,incomingEvents}=require('./relay-flow')
const env={}
require('node:vm').runInNewContext(require('node:fs').readFileSync('public/relay-voice.js','utf8'),env)
const {emitLive}=env
function routing(){
 const scope={window:{addEventListener(){}},navigator:{},hall:{shared:{}},setInterval(){}}
 require('node:vm').runInNewContext(require('node:fs').readFileSync('public/peers.js','utf8'),scope)
 let now=0
 const audio=[],ctl=[]
 const channel=packets=>({readyState:'open',bufferedAmount:0,send:frame=>packets.push(frame)})
 const r={pc:{connectionState:'connected'},mic:channel(audio),control:channel(ctl)}
 const route=scope.micRoute(r,()=>now)
 const pcm=new Uint8Array(984).fill(27)
 new DataView(pcm.buffer).setUint32(0,0x45504332)
 const send=t=>{now=t;return route.send(pcm)}
 // An unmodified guest never receives a new wire format.
 for(let i=0;i<45;i++)assert(send(20*i))
 assert(audio.every(b=>b===pcm));audio.length=0
 assert(!route.feedback('control'))
 route.feedback('ep-mic/1')
 assert.deepEqual(ctl.splice(0),['ep-mic/1'])
 const decode=packet=>route.receive(packet.buffer)
 assert(send(910))
 assert.deepEqual(Buffer.from(decode(audio.shift())),Buffer.from(pcm))
 const first=ctl.shift()
 now=965;route.feedback(first)
 assert.equal(route.rtt,55)
 // A brief gap, a single lost acknowledgement and inactivity are harmless.
 for(let t=990;t<1490;t+=20)assert(send(t))
 assert(send(3300));assert.equal(route.rtt,55)
 for(let t=3320;t<3860;t+=20)assert(send(t))
 assert(!send(3860));assert(route.blocked)
 const probe=audio.at(-1)
 assert(probe.length===pcm.length+8&&probe.slice(8).every(v=>v===0))
 assert.equal(decode(probe),undefined)
 const ack=ctl.shift()
 now+=25
 for(const s of [first,ack,ack,'ep-mic!0000000000','ep-mic!999999999999999999'])route.feedback(s)
 assert(route.blocked)
 assert(!send(4080));assert.equal(decode(audio.at(-1)),undefined)
 now+=26;route.feedback(ctl.shift())
 assert(!route.blocked);assert.equal(route.switches,2)
 assert(send(4110))
 const count=audio.length
 r.mic.bufferedAmount=4096;assert(!send(4130));assert.equal(audio.length,count)
 r.mic.bufferedAmount=0;assert(!send(4160))
 now=7800;assert.equal(route.rtt,null)
 assert.equal(route.receive(new ArrayBuffer(4200)),undefined)
 assert.equal(route.receive(new ArrayBuffer(4)),undefined)
 console.log('Legacy PCM, idle resume, blocked sink, padded probes, duplicate replies and recovery OK')
}
routing()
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
  if(!c.connected)await once(c,'connect')
  const uplink=[]
  peer.on('batch',bytes=>uplink.push(bytes[0]))
  async function clientBurst(legacy){
   uplink.length=0
   const done=once(peer,'end-batch')
   for(let i=0;i<12;i++){
    const block=Buffer.alloc(160,i)
    if(legacy)c.volatile.emit('batch',block)
    else assert(emitLive(c,'batch',block))
   }
   c.emit('end-batch')
   await done
   if(!legacy)assert.deepEqual(uplink,Array.from({length:12},(_,i)=>i))
   return uplink.length
  }
  const initial=await clientBurst(true),fixed=await clientBurst(false)
  console.log('Client uplink one-turn burst, volatile:',initial,'bounded:',fixed,'of 12')
  const engine={readyState:'open',transport:{name:'websocket',ws:{readyState:1,bufferedAmount:12288}},writeBuffer:[]}
  const stub={connected:true,io:{engine},emit(){throw Error('must not send')}}
  assert(!emitLive(stub,'voice'))
  engine.transport.ws.bufferedAmount=0;engine.writeBuffer.length=24
  assert(!emitLive(stub,'voice'))
  engine.writeBuffer=[];engine._hasPingExpired=()=>true
  assert(!emitLive(stub,'voice'))
  stub.connected=false
  assert(!emitLive(stub,'voice'))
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
