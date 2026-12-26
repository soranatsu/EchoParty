// A silent audio channel is different from a dropped WebSocket or a failed ICE pair.
// Three isolated Chrome profiles and a generated test tone. No real microphone.
const assert=require('node:assert/strict'),{chromium}=require('playwright-core')
const web=process.argv.includes('--web'),live=web&&process.argv.includes('--live')
const base='https://echoparty.pages.dev/',baseline=process.argv.includes('--baseline')
const sleep=ms=>new Promise(ok=>setTimeout(ok,ms))
async function bridge(p,local){
 const proxy=local.url.replace('http:','ws:')
 await p.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname
  if(path.startsWith('/web-channel/'))return r.fulfill({status:200,body:'online',headers:{'X-Echo-Route':'bridge'}})
  const file={'/':'stage.html','/web-hall-watch':'theatre.html','/web-capture.js':'web-capture.js'}[path]
  return file?r.fulfill({path:'website/site/'+file}):r.fulfill({status:404,body:'{}'})
 })
 await p.routeWebSocket(/web-(bridge|channel)/,sock=>{
  const W=require('ws'),w=new W(sock.url().replace(/^wss:.*?\/web-(bridge|channel)/,proxy),{origin:new URL(base).origin})
  p.socket=w
  w.on('message',d=>sock.send(d.toString()))
  w.on('error',e=>console.log(e.name))
  w.on('close',code=>sock.close({code:code===1006?1011:code}).catch(()=>{}))
  sock.onMessage(m=>w.readyState===1?w.send(m):w.once('open',()=>w.send(m)))
  sock.onClose(()=>w.close())
 })
}
async function sample(p,watch){
 await p.evaluate(watch=>{
  window.routeTrace=[]
  if(watch)unlockTalk()
  else unlock()
  const original=network.schedule
  network.schedule=(name,now,len,stamp,direct,mix)=>{
   const at=original(name,now,len,stamp,direct,mix)
   if(at!=null)window.routeTrace.push({time:Date.now(),at,len,direct:!!direct,beat:mix?.[1],stamp})
   return at
  }
 },watch)
}
async function run(){
 const local=web&&!live?await require('./check-bridge-resume.cjs')():null
 const desktop='http://127.0.0.1:16690'
 if(!web){
  Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'16690',TLS_PORT:'16691'})
  await require('./server')
 }
 const args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+require('./test-fixtures.cjs').tone]
 const b=await chromium.launch({channel:'chrome',args}),errors=[]
 const h=await b.newPage(),g=await b.newPage(),l=await b.newPage()
 let phase='setup'
 try{
  for(const p of [h,g,l]){
   p.setDefaultTimeout(live?30000:10500)
   p.on('pageerror',e=>{errors.push(e.name);console.log(e.message.slice(0,110))})
   await p.addInitScript(()=>{
    const send=RTCDataChannel.prototype.send
    RTCDataChannel.prototype.send=function(data){
     if(this===window.silent&&data.byteLength>256){window.lost++;return}
     return send.call(this,data)
    }
    window.RTCPeerConnection=class extends RTCPeerConnection{
     constructor(opts){super({...opts,iceServers:[]})}
    }
    window.WebSocket=class extends WebSocket{constructor(...args){super(...args);window.roomSocket=this}}
   })
   if(local)await bridge(p,local)
   if(live&&process.env.CANDIDATE)await p.route(base+'*',r=>{
    const file={'/':'stage.html','/web-hall-watch':'theatre.html','/web-capture.js':'web-capture.js'}[new URL(r.request().url()).pathname]
    return file?r.fulfill({path:'website/site/'+file}):r.continue()
   })
  }
  await h.goto(web?base:desktop)
  await h.waitForFunction(()=>typeof a!=='undefined'&&t?.demo&&!$('play').disabled)
  if(web){
   await h.click('#invite');await h.waitForSelector('#webQr')
   const num=await h.evaluate(()=>a.number);await h.keyboard.press('Escape')
   for(const p of [g,l])await p.goto(base+'?room='+num)
  }else for(const p of [g,l])await p.goto(h.url())
  phase='three seats'
  for(const p of [h,g,l])await p.waitForFunction(()=>typeof a!=='undefined'&&a?.people.length===3&&t?.demo)
  const who=await g.evaluate(()=>me)
  if(!web)await h.evaluate(()=>{for(const n of a.people)if(n!==me)createPeer(n,true)})
  phase='open'
  await h.waitForFunction(()=>Array.from(peers.values()).filter(r=>r.mic?.readyState==='open'&&r.control?.readyState==='open').length>=2)
  await h.evaluate(n=>{window.pipe=peers.get(n);window.lost=0;window.seats=a.people.join()},who)
  for(const p of [g,l])await sample(p,false)
  await h.click('#mic');await h.waitForFunction(()=>!!stream)
  await h.click('#play')
  async function challenge(target,other,mode){
   phase=mode+' direct'
   for(const p of [target,other])await p.waitForFunction(()=>routeTrace.filter(x=>x.direct).length>=22)
   const cut=await h.evaluate(()=>{window.silent=pipe.mic;return Date.now()})
   phase=mode+' silent'
   if(baseline){
    await sleep(1900)
    const got=await target.evaluate(s=>routeTrace.filter(x=>x.time>s+150).length,cut)
    console.log(mode,'baseline delivered after silent channel:',got,'blocked frames:',await h.evaluate(()=>lost))
    assert.equal(got,0)
    return
   }
   await target.waitForFunction(c=>routeTrace.filter(x=>x.time>c&&!x.direct).length>=18,cut,{polling:20,timeout:live?8000:3000})
   const status=await h.evaluate(()=>[pipe.pc.connectionState,pipe.mic.readyState,pipe.voice.blocked,lost])
   assert.deepEqual(status.slice(0,3),['connected','open',true]);assert(status[3]>6)
   await h.waitForTimeout(340)
   const restored=await h.evaluate(()=>{window.silent=null;return Date.now()})
   phase=mode+' restored'
   await target.waitForFunction(s=>routeTrace.filter(x=>x.time>s&&x.direct).length>=24,restored,{polling:20,timeout:3500})
   const data=await target.evaluate(()=>routeTrace)
   const ms=x=>Math.max(0,Math.round(x*1000))
   const switched=data.find(x=>x.time>cut&&!x.direct).time-cut
   const recovered=data.find(x=>x.time>=restored&&x.direct).time-restored
   const overlap=Math.max(...data.slice(1).map((x,i)=>ms(data[i].at+data[i].len-x.at)))
   const backwards=data.slice(1).filter((x,i)=>x.stamp&&data[i].stamp&&data[i].stamp>x.stamp+12).length
   const [otherDirect,otherRelay]=await other.evaluate(c=>[true,false].map(d=>routeTrace.filter(x=>x.time>c&&x.direct===d).length),cut)
   console.log(mode,JSON.stringify({switched,recovered,overlap,backwards,otherDirect,otherRelay,blockedFrames:status[3]}))
   assert(otherDirect>30&&otherRelay===0)
   assert(switched<(live?4200:1500)&&recovered<1150)
   assert(overlap<=2&&backwards===0)
   assert(await h.evaluate(n=>pipe===peers.get(n)&&!pipe.voice.blocked&&seats===hall.shared.latest.people.join(),who))
  }
  await challenge(g,l,'KTV')
  if(!baseline){
   phase='cinema'
   await h.click('#toWatch')
   const frame=async p=>await(await p.waitForSelector('#hallView')).contentFrame()
   const [host,guest,listener]=await Promise.all([h,g,l].map(frame))
   for(const p of [guest,listener,host])await p.waitForFunction(()=>typeof a!=='undefined'&&a?.mode==='watch')
   for(const p of [guest,listener])await sample(p,true)
   await host.click('#mic');await host.waitForFunction(()=>!!talkStream)
   await challenge(guest,listener,'Cinema')
   await host.click('#mic')
   await host.click('#ktv')
   await g.waitForFunction(()=>hall.active()&&!playing)
   assert.deepEqual(errors,[])
  }
 }catch(err){console.error('phase',phase);for(const p of [h,g,l])console.log(await p.evaluate(()=>({ready:typeof a!=='undefined'&&!!a,samples:window.routeTrace?.length,peers:[...window.echoPartyRoom?.peers?.values()||[]].map(r=>[r.pc.connectionState,r.mic?.readyState,r.voice?.blocked])})).catch(()=>null));throw err}
 finally{
  if(web)for(const p of [g,l,h])try{await p.evaluate(()=>window.roomSocket?.send('["leave"]'));await sleep(70)}catch{}
  await b.close()
  if(local)await local.mf.dispose()
 }
}
run().then(()=>process.exit(0),err=>{console.error(err.stack.slice(0,400).replace(/https?:\S+|[a-f0-9]{14,}/gi,'[redacted]'));process.exit(1)})
