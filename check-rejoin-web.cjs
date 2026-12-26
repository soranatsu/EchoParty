// Two isolated tabs. WebSocket interruptions are deliberate and restricted to the test room.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const base='https://echoparty.pages.dev/',live=process.argv.includes('--live')
;(async()=>{
 const local=live?null:await require('./check-bridge-resume.cjs')()
 const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
 let phase='setup'
 try{
  const h=await b.newPage(),g=await b.newPage({viewport:{width:390,height:844}}),errors=[]
  for(const p of [h,g]){
   p.setDefaultTimeout(18000)
   p.on('pageerror',e=>{errors.push(e.name);console.log('page error',e.message.slice(0,120))})
   await p.addInitScript(direct=>{
    if(!direct)window.RTCPeerConnection=undefined
    window.WebSocket=class extends WebSocket{constructor(...args){super(...args);window.testRoomSocket=this}}
   },process.argv.includes('--direct'))
   if(live&&process.env.CANDIDATE)await p.route(base+'*',r=>{
    const path=new URL(r.request().url()).pathname
    const file={'/':'stage.html','/web-hall-watch':'theatre.html','/web-capture.js':'web-capture.js'}[path]
    return file?r.fulfill({path:'website/site/'+file}):r.continue()
   })
   if(local){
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
     w.on('message',d=>{if(!w.silent)sock.send(d.toString())})
     w.on('error',e=>console.log(e.name))
     w.on('close',code=>sock.close({code:code===1006?1011:code}).catch(()=>{}))
     sock.onMessage(m=>{if(w.silent||w.muteUp)return;w.readyState===1?w.send(m):w.once('open',()=>w.send(m))})
     sock.onClose((code)=>{if(code===4101)w.terminate();else w.close()})
    })
   }
   await p.goto(base)
   await p.waitForFunction(()=>typeof a!=='undefined'&&a?.owner===me&&t?.demo&&!$('play').disabled)
  }
  await h.click('#add');await h.click('#demo')
  await h.waitForFunction(()=>a.queue.length===2)
  await h.click('#invite');await h.waitForSelector('#webQr')
  const num=await h.evaluate(()=>a.number);await h.keyboard.press('Escape')
  await g.click('#online');await g.fill('#webCode',num)
  await g.waitForFunction(()=>typeof a!=='undefined'&&a?.people.length===2&&a.queue.length===2)
  const signature=p=>p.evaluate(()=>[me,a.number,a.owner,a.people.slice().sort(),a.queue.map(x=>x.uid)].join('|'))
  const initial=await Promise.all([h,g].map(signature))
  if(process.argv.includes('--direct')){
   phase='open direct'
   await h.evaluate(()=>unlock());await g.evaluate(()=>unlock())
   await g.waitForFunction(()=>hall.shared.peers.get(a.owner)?.control?.readyState==='open')
   const counts=()=>g.evaluate(()=>[hall.shared.playbackPath.received,hall.shared.playbackPath.relay])
   const frameNumber=p=>p.evaluate(()=>hall.shared.latest.frame)
   const change=async(action,condition)=>{
    const begin=Date.now(),prev=await frameNumber(h)
    await action()
    await h.waitForFunction(prev=>hall.shared.latest.frame>prev,prev,{polling:8})
    await g.waitForFunction(condition,undefined,{polling:8})
    return Date.now()-begin
   }
   // A stranger or an out-of-sequence suggestion cannot advance the player's clock.
   assert(await g.evaluate(()=>{
    const before=a.frame
    const p={uid:t.uid,frame:before+1,revision:1,start:0,offset:100,now:Date.now(),cue:100,mixEpoch:1,choir:[],mics:[]}
    hall.shared.quickControl(me,JSON.stringify(['ktv',p]))
    hall.shared.quickControl(a.owner,JSON.stringify(['ktv',{...p,frame:p.frame+1}]))
    return a.frame===before
   }))
   const delays=[]
   phase='ktv fast path'
   delays.push(await change(()=>h.click('#play'),()=>playing))
   delays.push(await change(()=>h.evaluate(()=>seekTo(12)),()=>playing&&a.offset>11))
   delays.push(await change(()=>h.click('#play'),()=>!playing&&music.paused))
   await g.waitForTimeout(950)
   const [hits,relayed]=await counts()
   console.log('KTV play, seek, pause (ms incl browser action)',delays,'direct',hits,'via room',relayed)
   assert(hits>=2)
   assert.equal(await frameNumber(g),await frameNumber(h))
   phase='no timing channel'
   await h.evaluate(()=>{const r=Array.from(hall.shared.peers.values())[0];window.savedChannel=r.control;r.control=null})
   const fallback=await change(()=>h.evaluate(()=>seekTo(6)),()=>!playing&&a.offset>=5&&a.offset<=7)
   assert((await counts())[1]>relayed)
   console.log('Room fallback seek ms',fallback)
   await h.evaluate(()=>{Array.from(hall.shared.peers.values())[0].control=window.savedChannel})
   phase='cinema direct file'
   const {execFileSync}=require('node:child_process')
   const video=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=128x72:rate=12','-t','18','-an','-pix_fmt','yuv420p','-c:v','libx264','-g','12','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
   await h.click('#toWatch')
   const frame=async p=>await(await p.waitForSelector('#hallView')).contentFrame()
   const f=await frame(h),v=await frame(g)
   for(const p of [f,v])await p.waitForFunction(()=>typeof a!=='undefined'&&a?.mode==='watch')
   await f.setInputFiles('#pick',{name:'pattern.mp4',mimeType:'video/mp4',buffer:video})
   await v.waitForFunction(()=>a.film?.kind==='file'&&movie.readyState>=2)
   await v.evaluate(()=>{movie.muted=true})
   phase='cinema fast path'
   const waiting=async(action,condition)=>{
    const start=Date.now()
    await action()
    await v.waitForFunction(condition,undefined,{polling:8})
    return Date.now()-start
   }
   const times=[]
   times.push(await waiting(()=>f.click('#play'),()=>playing&&!movie.paused))
   times.push(await waiting(()=>f.evaluate(()=>controls('seek',7)),()=>playing&&movie.currentTime>6.5))
   times.push(await waiting(()=>f.click('#play'),()=>!playing&&movie.paused))
   await v.waitForTimeout(950)
   const skew=Math.round(Math.abs(await v.evaluate(()=>movie.currentTime)-await f.evaluate(()=>movie.currentTime))*1000)
   console.log('Cinema play, seek, pause ms',times,'direct',(await counts())[0]-hits,'paused skew ms',skew)
   assert(skew<160)
   assert((await counts())[0]>=hits+2)
   await f.click('#ktv');await g.waitForFunction(()=>hall.active()&&!playing)
  }else{
   async function drop(p,hold=600){
    const start=Date.now()
    await p.context().setOffline(true)
    if(local)p.socket.terminate();else await p.evaluate(()=>window.testRoomSocket.close(4101,'test interruption'))
    await p.waitForFunction(()=>s.recovery?.state==='retry')
    await p.waitForTimeout(hold)
    await p.context().setOffline(false)
    await p.waitForFunction(()=>s.connected&&s.recovery?.state==='online')
    await g.waitForFunction(()=>s.connected&&a.people.length===2&&!a.reconnecting?.length)
    console.log(phase,'ms incl. forced offline',Date.now()-start)
   }
   phase='guest singing'
   await h.evaluate(()=>unlock());await g.click('#mic');await g.waitForFunction(()=>!!stream)
   await h.click('#play')
   await h.waitForFunction(()=>voiceTime>0&&playing)
   await h.waitForFunction(()=>$('status').dataset.voice?.endsWith(' ms')&&$('status').textContent.includes('↓'))
   await g.waitForFunction(()=>$('status').dataset.voice?.endsWith(' ms')&&$('status').textContent.includes('↑'))
   for(const [idx,p] of [h,g].entries()){
    const header=await p.evaluate(()=>{
     const st=$('status'),rect=st.getBoundingClientRect()
     return {text:st.textContent,inner:innerWidth,edge:Math.ceil(rect.right),width:rect.width,
      clipped:st.scrollWidth>st.clientWidth+2,headerOverflow:document.querySelector('header').scrollWidth>innerWidth+1}
    })
    console.log('Header',header)
    if(process.env.ECHO_TEST_UI)await p.locator('header').screenshot({path:process.env.ECHO_TEST_UI+idx+'.png'})
    assert(header.width>0&&header.edge<=header.inner&&!header.clipped)
   }
   await h.click('#status');await h.waitForSelector('#networkReadings .linkUser')
   assert.match(await h.innerText('#networkReadings'),/语音接收/)
   if(process.env.ECHO_TEST_UI)await h.locator('dialog[open]').first().screenshot({path:process.env.ECHO_TEST_UI+'panel.png'})
   await h.keyboard.press('Escape')
   if(local&&process.argv.includes('--silent')){
    phase='silent relay'
    const before=Date.now()
    g.socket.silent=true
    await g.evaluate(()=>roomTime.ping())
    await g.waitForFunction(()=>s.recovery?.state==='retry')
    const detected=Date.now()-before
    await g.waitForFunction(()=>s.connected&&s.recovery?.state==='online'&&playing)
    await h.waitForFunction(()=>a.choir.length===1&&network.delay(a.choir[0])>0)
    assert.deepEqual(await Promise.all([h,g].map(signature)),initial)
    assert(detected<=7000)
    console.log('Silent relay detected and restored ms',detected,Date.now()-before)
    phase='uplink only'
    const oneWay=g.socket,begin=Date.now()
    oneWay.muteUp=true
    await g.evaluate(()=>roomTime.ping())
    const notify=setInterval(()=>h.evaluate(()=>s.emit('chat','downlink-only')).catch(()=>{}),750)
    try{await g.waitForFunction(()=>s.recovery?.state==='retry')}finally{clearInterval(notify)}
    const elapsed=Date.now()-begin
    await g.waitForFunction(()=>s.connected&&s.recovery?.state==='online'&&playing)
    await h.waitForFunction(()=>a.choir.length===1&&network.delay(a.choir[0])>0)
    assert((await g.evaluate(()=>hall.shared.log.filter(x=>x[1]==='downlink-only').length))>=3)
    assert(elapsed<=7100)
    assert.notEqual(oneWay,g.socket)
    assert.deepEqual(await Promise.all([h,g].map(signature)),initial)
    console.log('Uplink stalled during chat, detected and restored ms',elapsed,Date.now()-begin)
    phase='wifi handoff'
    // Model a route change where the old WebSocket never reports onclose.
    const stale=g.socket
    stale.silent=true
    await g.waitForTimeout(150)
    const handoff=Date.now()
    await g.evaluate(()=>{window.dispatchEvent(new Event('offline'));window.dispatchEvent(new Event('online'))})
    await g.waitForFunction(()=>s.recovery?.state==='retry')
    const failedAt=Date.now()-handoff
    await g.waitForFunction(()=>s.connected&&s.recovery?.state==='online'&&playing)
    await h.waitForFunction(()=>a.choir.length===1&&network.delay(a.choir[0])>0)
    assert.notEqual(stale,g.socket)
    assert.deepEqual(await Promise.all([h,g].map(signature)),initial)
    assert(failedAt<4750)
    console.log('Network handoff detected and restored ms',failedAt,Date.now()-handoff)
    phase='guest singing'
   }
   await drop(g,1200)
   await h.waitForFunction(()=>playing&&a.choir.length===1&&network.delay(a.choir[0])>0)
   if(JSON.stringify(initial)!==JSON.stringify(await Promise.all([h,g].map(signature))))throw Error('guest changed identity or queue')
   await g.click('#mic')
   phase='host playing'
   await drop(h,1200)
   await g.waitForFunction(()=>playing&&music.currentTime>1)
   if(JSON.stringify(initial)!==JSON.stringify(await Promise.all([h,g].map(signature))))throw Error('host changed identity or queue')
   await h.evaluate(()=>seekTo(14));await g.waitForFunction(()=>music.currentTime>13)
   await h.click('#play');await g.waitForFunction(()=>!playing&&music.paused)
   console.log('original identities, queue, live audio, seek and pause OK')
   phase='cinema'
   await h.click('#toWatch')
   const frame=async p=>await(await p.waitForSelector('#hallView')).contentFrame()
   const f=await frame(h),v=await frame(g)
   for(const p of [f,v])await p.waitForFunction(()=>typeof a!=='undefined'&&a?.mode==='watch')
   await drop(g)
   await v.evaluate(()=>s.emit('chat','test-watch'))
   await f.waitForFunction(()=>hall.shared.log.some(x=>x[1]==='test-watch'))
   await f.click('#ktv');await g.waitForFunction(()=>hall.active()&&!playing)
   if(JSON.stringify(initial)!==JSON.stringify(await Promise.all([h,g].map(signature))))throw Error('state changed after hall switch')
   await g.evaluate(()=>s.emit('chat','test-ktv'));await h.waitForFunction(()=>hall.shared.log.some(x=>x[1]==='test-ktv'))
   console.log('cinema reconnect and return OK')
  }
  phase='leave'
  if(local)g.socket.send('["leave"]');else await g.evaluate(()=>window.testRoomSocket.send('["leave"]'));await h.waitForFunction(()=>a.people.length===1)
  if(local)h.socket.send('["leave"]');else await h.evaluate(()=>window.testRoomSocket.send('["leave"]'))
  assert.deepEqual(errors,[])
  console.log('explicit leave OK')
 }catch(e){console.log('phase',phase);throw e}
 finally{await b.close();if(local)await local.mf.dispose()}
})().catch(e=>{console.error(e.stack.slice(0,450).replace(/https?:\S+|[a-f0-9]{14,}/gi,'[redacted]'));process.exitCode=1})
