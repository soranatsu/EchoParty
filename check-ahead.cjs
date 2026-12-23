const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15780',TLS_PORT:'15781',ECHO_VIDEO_KEY:'test'})
const base='http://127.0.0.1:15780'
const ready=require('./server')
;(async()=>{
 await ready
 const b=await chromium.launch({channel:'msedge',args:['--autoplay-policy=no-user-gesture-required']})
 try{
  const p=await b.newPage()
  p.on('pageerror',e=>console.log(e.message.slice(0,140)))
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().split('?')[0].slice(0,120))})
  p.on('response',r=>{if(r.url().includes('echo-'))console.log(r.status(),new URL(r.url()).pathname.split('/')[1])})
  await p.route('https://player.bilibili.com/**',route=>route.abort())
  await p.addInitScript({content:"if(location.origin==='"+base+"')window.chrome.webview={};"+fs.readFileSync('desktop/frame-clock.js','utf8').replaceAll('__HOST__',base).replaceAll('__VIDEO_KEY__','test')})
  await p.goto(base)
  await p.waitForFunction(()=>t?.demo&&music.readyState>=3)
  assert.equal(await p.evaluate(()=>defaultQuality()),'80')
  await p.click('#account')
  await p.selectOption('#preferHD','64')
  await p.evaluate(()=>dialog.close())
  assert.equal(await p.evaluate(()=>defaultQuality()),'64')
  await p.evaluate(()=>{window.requests=0;window.gate=new Promise(resolve=>window.go=resolve)})
  await p.addInitScript(()=>{
   if(location.pathname!=='/echo-player')return
   const realFetch=window.fetch
   window.fetch=async(...args)=>{
    if(args[0]==='/echo-cache'){parent.requests++;await parent.gate}
    return realFetch(...args)
   }
  })
  await p.evaluate(()=>{for(const title of ['A','B','C'])s.emit('add',{title,bv:'BV1SbyZB9EAD',duration:90,skipLyrics:true})})
  await p.waitForFunction(()=>a.lineup.length===4&&nextFrame)
  await p.waitForFunction(()=>window.requests>=2)
  await p.evaluate(()=>{window.removedFrame=nextFrame;s.emit('remove',a.lineup[1].uid)})
  await p.waitForFunction(()=>a.lineup[1]?.title==='B'&&!window.removedFrame.isConnected&&nextFrame?.dataset.uid===a.lineup[1].uid)
  await p.evaluate(()=>moveSong(a.lineup[2].uid,'next'))
  await p.waitForFunction(()=>a.lineup[1]?.title==='C'&&nextFrame?.dataset.uid===a.lineup[1].uid)
  await p.evaluate(()=>{window.staged=nextFrame;finish()})
  await p.waitForFunction(()=>t?.title==='C'&&a.autoStart,null,{timeout:4000})
  console.log('Waiting for the staged track')
  await p.waitForTimeout(900)
  assert(await p.evaluate(()=>!playing&&pos()===0&&window.staged===$('video')))
  await p.evaluate(()=>window.go())
  await p.waitForTimeout(1600)

  await p.waitForFunction(()=>!$('video').contentDocument.querySelector('button').hidden||playing&&videoBridge&&lastVideoTime?.rate&&nextFrame?.dataset.uid===a.lineup[1].uid,null,{timeout:24000})
  assert(await p.evaluate(()=>playing&&pos()<3),await p.evaluate(()=>$('video').contentDocument.querySelector('small').textContent))
  console.log('Preload, remove, reorder, reuse, delayed autoplay OK')
  await p.goto(base+'/watch.html')
  await p.waitForFunction(()=>a?.mode==='watch')
  assert.equal(await p.evaluate(()=>defaultQuality()),'hd')
  await p.click('#account')
  await p.selectOption('#preferHD','32')
  assert(await p.evaluate(()=>defaultQuality()==='32'&&localStorage.echoKtvQuality==='64'))
  console.log('Independent default quality OK')
 }finally{await b.close()}
})().then(()=>process.exit(),e=>{console.error(e.stack);process.exit(1)})
