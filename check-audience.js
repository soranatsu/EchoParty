// Browser/relay regression. Inject transit time at the receiver before decoding;
// measure packet centers on the actual WebAudio and HTML media clocks at playback.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15932',TLS_PORT:'15933'})
const live=process.argv.includes('--public')
if(live)Object.assign(process.env,{LIVE_CHECK:'1',ONLY_RELAY:'1'})
const ready=require('./server')
;(async()=>{
 await ready
 const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+require('./test-fixtures.cjs').tone]})
 const h=await b.newPage(),g=await b.newPage(),l=await b.newPage(),errors=[]
 try{
  for(const page of [h,g,l]){
   page.setDefaultTimeout(live?30000:8500)
   page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
   await page.addInitScript(()=>{window.RTCPeerConnection=undefined})
  }
  await h.goto('http://127.0.0.1:15932');await h.waitForFunction(()=>t?.demo&&!$('play').disabled)
  const url=live?await h.evaluate(async()=>(await remoteCall('open')).url):h.url()
  if(live)assert.equal(new URL(url).host,'echoparty.pages.dev')
  for(const page of [g,l]){await page.goto(url);await page.waitForFunction(()=>t?.demo);await page.click('#listen')}
  if(live)console.log('Remote guests via Pages, forced relay')
  await h.click('#mic');await g.click('#mic')
  await l.waitForFunction(()=>a.mics?.length===2&&voiceRelay.enabled())
  await l.evaluate(live=>{
   window.lag=live?[0,0]:[35,230]
   let i=0,current
   for(const type of ['opus','voice']){
    const receive=s.listeners(type)[0]
    s.off(type,receive)
    s.on(type,(...args)=>{
     const name=type==='opus'?args[0]:args[4]
     if(live)return receive(...args)
     const ms=lag[name===t.by?0:1]+[0,5,8,2,0,9,3][++i%7]
     setTimeout(()=>receive(...args),ms)
    })
   }
   window.samples=[]
   const pending=new Map(),create=ctx.createBufferSource.bind(ctx),orig=hear
   hear=(...args)=>{current=args;try{return orig(...args)}finally{current=null}}
   ctx.createBufferSource=()=>{
    const node=create(),start=node.start.bind(node)
    node.start=(when,...args)=>{
     const mix=current?.[8]
     if(mix)pending.set(node,{due:when+node.buffer.duration/2,n:current[4]===t.by?0:1,beat:mix[1],epoch:mix[0],hold:when-ctx.currentTime})
     return start(when,...args)
    }
    return node
   }
   setInterval(()=>{
    const now=ctx.currentTime
    if(!playing||music.seeking){pending.clear();return}
    for(const [node,r] of pending){
     if(r.due>now)continue
     pending.delete(node)
     if(r.epoch===a.mixEpoch)samples.push({n:r.n,err:1000*(music.currentTime-(now-r.due)*music.playbackRate-r.beat),hold:r.hold*1000})
    }
   },8)
  },live)
  await h.click('#play')
  await l.waitForFunction(()=>samples.length>40)
  async function measure(){
   await l.waitForTimeout(6800)
   await l.evaluate(()=>{samples=[]});await l.waitForTimeout(1800)
   const info=await l.evaluate(()=>{
    const quant=(items,f=.5)=>Math.round(items.sort((a,b)=>a-b)[Math.floor(items.length*f)])
    return {lag,opus:voiceRelay.enabled(),buffer:Math.round(audience.offset()*1000),
     local:Math.round((pos()-music.currentTime)*1000),voices:lag.map((v,n)=>{
      const rows=samples.filter(r=>r.n===n)
      return {n:rows.length,median:quant(rows.map(r=>Math.abs(r.err))),p90:quant(rows.map(r=>Math.abs(r.err)),.9),held:quant(rows.map(r=>r.hold))}
     })}
   })
   console.log(info)
   for(const v of info.voices)assert(v.n>42&&v.median<40&&v.p90<65)
   if(!live)assert((info.voices[0].held-info.voices[1].held)*Math.sign(info.lag[1]-info.lag[0])>115)
   for(const page of [h,g])assert.equal(await page.evaluate(()=>audience.offset()),0)
   assert.equal(await h.evaluate(()=>music.playbackRate),1)
  }
  await measure()
  await l.click('#status');await l.waitForSelector('#ensembleState')
  if(process.env.ECHO_TEST_UI)await l.screenshot({path:'check-audience.png'})
  if(!live){
   await l.selectOption('#audienceReserve','750')
   await l.waitForFunction(()=>audience.offset()>=.75&&Math.abs(pos()-music.currentTime-audience.offset())<.1)
   assert.equal(await l.evaluate(()=>localStorage.audienceReserve),'750')
   for(const page of [h,g])assert.equal(await page.evaluate(()=>audience.offset()),0)
   await l.uncheck('#audienceSync')
   await l.waitForFunction(()=>$('audienceReserve').disabled&&audience.offset()===0&&Math.abs(pos()-music.currentTime)<.1)
   await l.check('#audienceSync')
   await l.waitForFunction(()=>!$('audienceReserve').disabled&&audience.offset()>=.75)
   await l.selectOption('#audienceReserve','0')
   await l.waitForFunction(()=>audience.offset()<.7&&Math.abs(pos()-music.currentTime-audience.offset())<.1)
   console.log('Listener-only reserve, disable, restore and auto controls OK')
  }
  await l.keyboard.press('Escape')
  if(!live){
   await l.evaluate(()=>{lag=[310,50];s.emit('voiceCodec',false)})
   await l.waitForFunction(()=>!voiceRelay.enabled())
   await measure()
  }
  await h.evaluate(()=>seekTo(23))
  await l.waitForFunction(()=>mediaClock()>=23&&activeVoices.size>0)
  await l.click('#mic');await l.waitForFunction(()=>stream&&audience.offset()===0&&Math.abs(pos()-music.currentTime)<.09)
  await h.click('#play')
  await l.waitForFunction(()=>!playing&&music.paused&&!activeVoices.size)
  await l.waitForTimeout(400);assert.equal(await l.evaluate(()=>activeVoices.size),0)
  assert.deepEqual(errors,[])
  console.log('Seek, live mic handoff, pause and stale-packet rejection passed')
 }finally{if(live)await h.evaluate(()=>remoteCall('stop')).catch(()=>{});await b.close()}
})().then(()=>process.exit(),e=>{console.error(e.stack.replace(/https?:\S+|[0-9a-f]{16,}/gi,"[hidden]"));process.exit(1)})
