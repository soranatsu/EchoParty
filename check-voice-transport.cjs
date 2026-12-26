// Socket.IO marks a WS temporarily unwritable while the binary header and data
// are in flight. Replay a realistic batch from two singers in one Node turn.
const assert=require('node:assert/strict'),http=require('node:http'),{once}=require('node:events')
const {Server}=require('socket.io'),{io:client}=require('socket.io-client')
const {forwardVoice}=require('./relay-flow')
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
