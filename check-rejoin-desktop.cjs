// Two isolated browser profiles, desktop Socket.IO transport and local practice audio.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',PORT:'16674',TLS_PORT:'16675',BIND:'127.0.0.1'})
;(async()=>{
 await require('./server')
 const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+require('./test-fixtures.cjs').tone]})
 const h=await b.newPage(),g=await b.newPage(),errors=[]
 let phase='open'
 try{
  for(const p of [h,g]){
   p.setDefaultTimeout(12000);p.on('pageerror',e=>errors.push(e.message))
   await p.addInitScript(()=>{window.RTCPeerConnection=undefined})
  }
  await h.goto('http://127.0.0.1:16674')
  await h.waitForFunction(()=>t?.demo&&!$('play').disabled)
  await h.click('#add');await h.click('#demo')
  await h.waitForFunction(()=>a.queue.length===2)
  await g.goto(h.url());await g.waitForFunction(()=>a?.people.length===2&&t?.demo)
  await h.waitForFunction(()=>a.people.length===2&&voiceRelay.enabled())
  const signature=p=>p.evaluate(()=>[a.owner,me,a.code,...a.people,...a.queue.map(x=>x.uid)].join('|'))
  const start=await Promise.all([h,g].map(signature))
  const assertUsers=async()=>assert.deepEqual(await Promise.all([h,g].map(signature)),start)
  async function drop(p,ms){
   const old=await p.evaluate(()=>s.id)
   await p.context().setOffline(true)
   await p.evaluate(()=>s.io.engine?.close())
   await p.waitForFunction(()=>!s.connected)
   await p.waitForTimeout(ms)
   const t0=Date.now()
   await p.context().setOffline(false)
   await p.waitForFunction(old=>s.id!==old&&s.connected&&s.recovery.state==='online',old)
   await g.waitForFunction(()=>hall.shared.latest.people.length===2&&!hall.shared.latest.reconnecting.length)
   console.log(phase,'offline',ms,'recovered in',Date.now()-t0,'ms')
  }
  phase='choir'
  await g.click('#mic');await g.waitForFunction(()=>!!stream)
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
  await drop(g,1200)
  await h.waitForFunction(()=>a.choir.length===1&&network.delay(a.choir[0])>0)
  await g.waitForFunction(()=>!!stream&&voiceRelay.enabled())
  await assertUsers()
  await g.click('#mic');await g.waitForFunction(()=>!stream)
  phase='owner'
  await drop(h,11000)
  await g.waitForFunction(()=>playing&&music.currentTime>9)
  await assertUsers()
  await h.evaluate(()=>seekTo(20));await g.waitForFunction(()=>music.currentTime>19)
  await h.click('#play');await g.waitForFunction(()=>!playing&&music.paused)
  assert.equal(await g.evaluate(()=>!!stream),false)
  console.log('Host role, queue, mic, seek, pause OK')
  phase='cinema'
  await h.click('#toWatch')
  const frame=async p=>await(await p.waitForSelector('#hallView')).contentFrame()
  const f=await frame(h),v=await frame(g)
  for(const p of [f,v])await p.waitForFunction(()=>typeof a!=='undefined'&&a?.mode==='watch')
  await f.evaluate(()=>unlockTalk())
  await v.click('#mic')
  await f.waitForFunction(()=>a.choir.length===1&&network.delay(a.choir[0])>0)
  await drop(g,1500)
  await v.waitForFunction(()=>!!talkStream&&a.choir.includes(me))
  await f.waitForFunction(()=>network.delay(a.choir[0])>0)
  await v.click('#mic')
  await v.evaluate(()=>s.emit('chat','test-watch'))
  await f.waitForFunction(()=>hall.shared.log.some(x=>x[1]==='test-watch'))
  await f.click('#ktv');await g.waitForFunction(()=>hall.active()&&!playing)
  await assertUsers()
  console.log('Cinema mic, chat, return OK')
  phase='half-open'
  await g.evaluate(()=>new Promise((resolve,reject)=>{
   const sock=io({forceNew:true,auth:{transportPatches:1,tab:'0'.repeat(32)}})
   sock.on('connect',()=>sock.emit('join',a.code,ok=>{sock.disconnect();ok?reject(Error('wrong tab admitted')):resolve()}))
  }))
  await g.evaluate(()=>new Promise((resolve,reject)=>{
   const sock=io({forceNew:true,auth:s.auth})
   sock.on('connect',()=>sock.emit('join',a.code,ok=>ok?resolve():reject(Error('same tab denied'))))
  }))
  await h.waitForFunction(()=>a.people.length===2&&a.reconnecting.length===0)
  assert.deepEqual(errors,[])
  console.log('Half-open socket replacement, different tab denied OK')
 }catch(e){console.log('phase',phase,errors);throw e}
 finally{await b.close()}
})().then(()=>process.exit(0),e=>{console.error(e.stack?.slice(0,600));process.exit(1)})
