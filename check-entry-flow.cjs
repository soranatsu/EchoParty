const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const site='https://example.test'
async function lookup(){
 const src=fs.readFileSync('website/site/_worker.js','utf8')
 const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
 const token='a'.repeat(48)
 const real=global.fetch
 try{
  let calls=0,status=200,code=404,old=404
  const env={BRIDGE:{fetch:async()=>new Response(null,{status:code})},WEB:{fetch:async()=>new Response(null,{status:old})},ROOM_ORIGIN:'https://echoparty-room-v1.example.workers.dev'}
  global.fetch=async(url,init)=>{
   calls++
   assert.equal(String(url),env.ROOM_ORIGIN+'/lookup')
   assert.deepEqual(init.headers,{origin:env.ROOM_ORIGIN,'x-echo':'join'})
   assert.equal(init.method,'POST');assert.equal(init.body,'123456')
   return new Response(JSON.stringify({go:token,extra:'ignored'}),{status})
  }
  const check=(origin=site,join='join')=>worker.fetch(new Request(site+'/web-channel/123456',{method:'POST',headers:{origin,'x-echo':join,cookie:'test=example',authorization:'test'}}),env)
  assert.equal((await check('https://other.test')).status,403)
  assert.equal((await check(site,'')).status,404)
  code=200;assert.equal((await check()).headers.get('X-Echo-Route'),'bridge')
  code=409;assert.equal((await check()).status,409)
  code=404;old=200;assert.equal((await check()).status,200)
  assert.equal(calls,0)
  old=404
  const hit=await check()
  assert.equal(hit.headers.get('X-Echo-Route'),'desktop')
  assert.deepEqual(await hit.json(),{go:token})
  for(status of [404,429,503])assert.equal((await check()).status,status)
  status=404;code=429;assert.equal((await check()).status,429)
  assert.equal(calls,5)
  console.log('Room lookup: web, reconnect, legacy, desktop, not found, quota and origin checks OK')
 }finally{global.fetch=real}
}
function idle(){
 let now=0,seq=0,socket,pings=0
 const timers=new Map(),events={}
 const parent={}
 function tick(ms){
  const until=now+ms
  for(;;){
   const soon=[...timers].filter(([,v])=>v.when<=until).sort((a,b)=>a[1].when-b[1].when)[0]
   if(!soon)break
   timers.delete(soon[0]);now=soon[1].when;soon[1].fn()
  }
  now=until
 }
 class WebSocket{
  constructor(url){this.url=url;socket=this;this.readyState=1}
  send(data){if(data==='ep:ping')pings++;this.last=data}
  close(){this.readyState=3}
  reply(data){this.onmessage({data})}
 }
 const addEventListener=(key,fn)=>events[key]=fn
 const context={URLSearchParams,WebSocket,addEventListener,parent,window:parent,history:{replaceState(){}},navigator:{onLine:true},Date:{now:()=>now},
  location:{host:'example.test',search:'?room=123456'},document:{addEventListener,createElement:()=>({remove(){}}),body:{append(){}}},
  setTimeout(fn,ms){timers.set(++seq,{fn,when:now+ms});return seq},clearTimeout(id){timers.delete(id)}}
 const api=vm.runInNewContext(fs.readFileSync('website/client.js','utf8').split('function io(){')[0]+'; webRoom.api',context)
 const hello=JSON.stringify(['hello','demo','123456',false,'mock-ticket'])
 socket.onopen();socket.reply(hello)
 for(let i=1;i<=4;i++){tick(16000);assert.equal(pings,i);socket.reply('ep:pong')}
 // Silently stop accepting frames at the remote end, with no TCP close event.
 tick(16000+7501)
 assert.equal(api.connected,false);assert.equal(api.recovery.state,'retry')
 tick(1000);assert.match(socket.url,/resume=1/);assert(!socket.url.includes('mock-ticket'))
 socket.onopen();assert.deepEqual(JSON.parse(socket.last),['resume','mock-ticket'])
 socket.reply(hello);assert(api.connected)
 tick(2000);events.online();events.pageshow({persisted:true});assert.equal(pings,6)
 socket.reply('ep:pong');tick(7700);assert(api.connected)
 console.log('Idle socket: four idle probes, half-open recovery, repeated wake, private seat restore OK')
 // Losing a clock reply with a working bridge must leave the room intact.
 let lost=0
 api.timeout(3800).emit('syncPing',err=>{if(err)lost++})
 tick(3800);assert.equal(pings,7);socket.reply('ep:pong')
 tick(4700);assert(api.connected)
 api.timeout(3800).emit('syncPing',err=>{if(err)lost++})
 tick(2400);socket.reply('ep:pong');tick(1400)
 assert.equal(pings,8);assert(api.connected)
 // An ACK which arrives after the fast probe still demonstrates a return path.
 api.timeout(3800).emit('syncPing',err=>{if(err)lost++})
 const id=JSON.parse(socket.last)[1]
 tick(2000);socket.reply(JSON.stringify(['ack',id,now]));tick(3600)
 assert.equal(pings,9);assert(api.connected);assert.equal(lost,2)
 // The downstream still delivers messages, but nothing sent is acknowledged.
 for(const inbound of [false,true]){
  const prev=pings
  api.timeout(3800).emit('syncPing',err=>{if(err)lost++})
  for(let i=0;i<9;i++){tick(500);if(inbound)socket.reply('["chat","test","still receiving"]')}
  tick(499);assert.equal(pings,prev+1);assert(api.connected)
  tick(2);assert(!api.connected)
  tick(1000);socket.onopen();socket.reply(hello);assert(api.connected)
 }
 assert.equal(lost,4)
 console.log('Round trip: late ACK survived. Silent and uplink-only failures both detected at 5000 ms, seat restored')
 // The connection survives a Wi-Fi switch syntactically but its route is gone.
 // A quick switch used to skip the liveness check until the next regular ping.
 const before=pings
 events.offline();tick(80);events.online()
 assert.equal(pings,before+1)
 tick(1800);socket.reply('ep:pong');tick(1500);assert(api.connected)
 const retained=socket
 events.offline();tick(90);events.online()
 tick(2999);assert(api.connected)
 tick(2);assert.equal(api.recovery.state,'retry')
 tick(800);assert.notEqual(socket,retained)
 const broken=socket
 context.navigator.onLine=false
 events.offline()
 tick(1000);assert.equal(broken.readyState,3)
 context.navigator.onLine=true;events.online()
 assert.notEqual(socket,broken)
 const next=socket;events.online();events.pageshow({persisted:true})
 assert.equal(socket,next)
 socket.onopen();socket.reply(hello);tick(9000)
 assert(api.connected);assert.equal(socket,next)
 console.log('Wi-Fi switch: working socket kept, blackhole detected in 3000 ms, offline handshake discarded, one replacement')
 // A TCP handshake with no response should not cost the entire application
 // acknowledgement deadline. Open sockets still get the full reply interval.
 socket.onclose({code:1006});tick(700)
 const pending=socket
 pending.readyState=0
 tick(4300);assert.equal(socket,pending)
 tick(2000);assert.notEqual(socket,pending)
 const later=socket
 later.onopen();tick(6400);later.reply(hello);assert(api.connected)
 assert.equal(socket,later)
 console.log('First stalled dial retried; successful socket allowed a delayed valid reply')
}
lookup().then(idle).catch(e=>{console.error(e.message);process.exitCode=1})
