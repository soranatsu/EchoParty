// No account, real user searches or external network. Run beside catalog-agent.cjs.
const assert=require('node:assert/strict')
const {once}=require('node:events')
const WS=require('ws')
const {createDispatcher,maintain}=require('./catalog-agent.cjs')
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const search=(query,page=1)=>({op:'search',query,page})
async function queue(){
 let time=100,active=0,peak=0,calls=0
 const dispatch=createDispatcher(async job=>{
  calls++;active++;peak=Math.max(active,peak)
  await wait(10);active--
  if(job.query==='error')throw Error()
  return job
 },()=>time)
 const repeated=await Promise.all(Array.from({length:12},()=>dispatch(search('test'))))
 assert.equal(calls,1)
 assert.deepEqual(repeated,Array(12).fill(search('test')))
 await dispatch(search('test'));assert.equal(calls,1)
 assert.deepEqual(await dispatch(search('test',2)),search('test',2))
 time+=90001
 assert.deepEqual(await dispatch(search('test')),search('test'))
 assert.equal(calls,3)
 assert.equal(await dispatch(search('error')),null)
 assert.equal(await dispatch(search('error')),null)
 for(const j of [{op:'other'},search('z'.repeat(101)),search('test',51),{op:'info',bv:'not-a-bv'}])assert.equal(await dispatch(j),null)
 assert.equal(calls,5)
 const all=await Promise.all(Array.from({length:13},(_,i)=>dispatch(search('x'+i))))
 assert.equal(peak,4);assert.equal(all.filter(Boolean).length,12);assert.equal(calls,17)
 const slow=Array.from({length:5},(_,i)=>dispatch(search('late'+i)))
 time+=1000;assert.equal((await Promise.all(slow)).filter(Boolean).length,4)
 assert.equal(calls,21)
 console.log('Catalogue: 12 equal requests -> 1, paged cache/expiry, 4 active, burst cap, stale work and error retry OK')
}
async function connection(){
 const server=new WS.Server({host:'127.0.0.1',port:0,autoPong:false})
 await once(server,'listening')
 let sockets=0,pings=0
 server.on('connection',s=>{
  const n=++sockets
  s.on('ping',data=>{pings++;if(n!==1)s.pong(data)})
 })
 const start=Date.now()
 const stop=maintain(()=>new WS('ws://127.0.0.1:'+server.address().port),createDispatcher(async j=>j),{idle:70,grace:80,retry:40})
 try{
  await once(server,'connection')
  const [second]=await once(server,'connection')
  const elapsed=Date.now()-start
  assert(elapsed<2000)
  const id=require('node:crypto').randomUUID()
  const answer=once(second,'message')
  second.send('null');second.send('invalid');second.send(JSON.stringify({id,op:'info',bv:'BV1234567890'}))
  assert.deepEqual(JSON.parse((await answer)[0]),{id,result:{op:'info',bv:'BV1234567890'}})
  await wait(370);assert(pings>=3);assert.equal(sockets,2)
  second.close(1000,'Reconnected')
  await wait(270);assert.equal(sockets,2)
  console.log('Silent socket restored in',elapsed,'ms with accelerated test timers. Replies and clean replacement OK.')
 }finally{
  stop()
  for(const s of server.clients)s.terminate()
  server.close()
 }
}
const limit=setTimeout(()=>{console.error('timeout');process.exit(1)},7000)
queue().then(connection).catch(e=>{console.error(e);process.exitCode=1}).finally(()=>clearTimeout(limit))
