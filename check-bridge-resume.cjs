// Offline integration test: run with Miniflare 4 or 5 (SQLite-backed Durable Object).
const assert=require('node:assert/strict'),{Miniflare}=require('miniflare'),WS=require('ws')
const origin='https://echoparty.pages.dev'
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function localBridge(ttl){
 const source=require('fs').readFileSync('website/bridge.js','utf8')
 const opts={host:'127.0.0.1',port:0,workers:[{name:"entry",modules:true,compatibilityDate:'2026-04-01',script:ttl?source.replace('const seatMs=65000','const seatMs='+ttl):source,
  durableObjects:{ROOM:{className:'Bridge',useSQLite:true}},ratelimits:{LIMIT:{namespace_id:'1',simple:{limit:100,period:60}}}}]}
 const mf=new Miniflare(require('miniflare').convertV4MiniflareOptions?.(opts)??opts)
 const url=(await mf.ready).origin
 return {url,mf}
}
module.exports=localBridge
async function test(){
 const {mf,url}=await localBridge(2600)
 const sockets=[]
 function open(path,initial){
  const ws=new WS(url.replace('http:','ws:')+'/123456'+path,{origin})
  sockets.push(ws)
  const entries=[]
  ws.on('message',d=>entries.push(d.toString()==='ep:pong'?['pong']:JSON.parse(d)))
  ws.on('close',code=>entries.push(['close',code]))
  ws.on('error',e=>console.log('WS',e.message))
  ws.write=(...v)=>ws.send(JSON.stringify(v))
  if(initial)ws.once('open',()=>ws.write(...initial))
  ws.take=async op=>{
   for(let i=0;i<250;i++){
    const k=entries.findIndex(r=>r[0]===op)
    if(k>=0)return entries.splice(k,1)[0]
    await wait(15)
   }
   throw Error('Missing '+op+', got '+entries.map(r=>r[0]))
  }
  return ws
 }
 try{
  const path='?create=1&v=2&name='+encodeURIComponent('Echo·ff22aa33')
  let h=open(path)
  const host=(await h.take('hosted'))[2]
  assert.equal(host.length,64)
  h.send('ep:ping');await h.take('pong')
  let g=open('',['hello','join',2])
  const [,name,,,key]=await g.take('hello')
  assert.equal((await h.take('peerIn'))[1],name)
  assert.equal((await open('?resume=1',['resume','1'.repeat(64)]).take('close'))[1],4005)
  const takeover=open('?resume=1',['resume',key])
  assert.equal((await takeover.take('hello'))[1],name)
  assert.equal((await g.take('close'))[1],4006)
  await h.take('peerIn')
  g=takeover
  g.terminate()
  await h.take('peerHold')
  g=open('?resume=1',['resume',key])
  assert.equal((await g.take('hello'))[1],name)
  await h.take('peerIn')
  h.terminate()
  await g.take('hostWaiting')
  assert.equal((await open(path).take('close'))[1],4001)
  h=open('?resume=1',['resume',host])
  assert.deepEqual((await h.take('restored'))[2],[name])
  await g.take('hostBack')
  g.write('chat',0,'ok');assert.equal((await h.take('command'))[1],name)
  g.write('linkStats',0,{mode:'ktv',heard:{'Echo·ff22aa33':74}})
  assert.equal((await h.take('linkStats'))[2].voice,74)
  console.log('Heartbeat, live replacement, role + seat recovery, join conflict, chat, voice receipt passed')
  g.terminate();await h.take('peerHold')
  await wait(2800)
  await h.take('peerOut')
  assert.equal((await open('?resume=1',['resume',key]).take('close'))[1],4005)
  g=open('',['hello','join',2]);await g.take('hello')
  h.terminate();await g.take('hostWaiting')
  assert.equal((await g.take('close'))[1],4004)
  assert.equal((await open('?resume=1',['resume',host]).take('close'))[1],4005)
  h=open(path);await h.take('hosted')
  g=open('',['hello','join']);await g.take('hello')
  h.write('leave');assert.equal((await g.take('close'))[1],4004)
  console.log('Shortened test leases, no late revival, legacy join, explicit leave passed')
 }finally{
  for(const s of sockets)if(s.readyState===1)s.close()
  await mf.dispose()
 }
}
if(require.main===module)test().catch(e=>{console.error(e.stack.slice(0,700));process.exitCode=1})
