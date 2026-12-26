const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15685',TLS_PORT:'15686'})
const vm=require('node:vm'),fs=require('node:fs')
const sandbox={}
vm.runInNewContext(fs.readFileSync('public/relay-voice.js','utf8'),sandbox)
for(const rate of [44100,48000,96000]){
 const measure=hz=>{
  const down=sandbox.speechSampler(rate)
  let count=0,sum=0
  for(let k=0;k<rate;k+=2048){
   const x=Float32Array.from({length:Math.min(2048,rate-k)},(_,i)=>Math.sin((k+i)*hz*2*Math.PI/rate))
   const y=down(x)
   sum+=y.reduce((s,a)=>s+(a/32767)**2,0)
   count+=y.length
  }
  assert.equal(count,24000)
  return Math.sqrt(sum/count)
 }
 const voice=measure(440),noise=measure(17000)
 console.log('Sampler',rate,'Hz, 440 Hz RMS',voice.toFixed(4),'aliased 17 kHz',noise.toFixed(4))
 assert(Math.abs(voice-.7071)<.003&&noise<.01)
}
const ready=require('./server')
;(async()=>{
 await ready
 const b=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+require('./test-fixtures.cjs').tone]})
 const base='http://127.0.0.1:15685',errors=[]
 try{
  for(const watch of [false,true]){
   const h=await b.newPage(),g=await b.newPage()
   for(const p of [h,g]){
    p.setDefaultTimeout(8500)
    p.on('pageerror',e=>{console.log('error',e.message);errors.push(e.message)})
   }
   await h.goto(base+(watch?'/watch.html':'/'));await h.waitForFunction(()=>!!a)
   await g.goto(h.url())
   await g.waitForFunction(()=>a?.people?.length===2&&voiceRelay.enabled())
   await h.waitForFunction(()=>a?.people?.length===2&&voiceRelay.enabled())
   await g.evaluate(watch=>{
    if(watch)unlockTalk();else unlock()
    window.sizes=[];window.decoded=[];window.old=0
    s.on('opus',(name,uid,b)=>sizes.push(b.byteLength))
    s.on(watch?'screenVoice':'voice',()=>window.old++)
    const ctx2=watch?voiceCtx:ctx
    const prev=ctx2.createBufferSource.bind(ctx2)
    ctx2.createBufferSource=()=>{
     const src=prev(),run=src.start.bind(src)
     src.start=(...args)=>{
      if(src.buffer?.sampleRate===48000&&src.buffer.length===960){
       const x=src.buffer.getChannelData(0)
       decoded.push([x.reduce((a,v,i)=>a+(v>=0&&x[i-1]<0?1:0),0),Math.max(...x)])
      }
      return run(...args)
     }
     return src
    }
   },watch)
   await h.click('#mic')
   if(!watch)await h.click('#play')
   await g.waitForFunction(()=>decoded.length>=110)
   const report=await g.evaluate(()=>({bytes:sizes.reduce((a,b)=>a+b,0),n:sizes.length,play:decoded.length,pitch:decoded.slice(-100).reduce((s,f)=>s+f[0],0)/2,peak:Math.max(...decoded.map(f=>f[1])),pcm:window.old}))
   const kbps=report.bytes*8/report.n/20
   console.log(watch?'cinema':'KTV',report,kbps.toFixed(1),'kbps')
   assert(kbps<99&&report.peak>.015&&Math.abs(report.pitch-262)<12&&report.pcm===0)
   if(!watch){
    await h.click('#play');await g.waitForFunction(()=>!playing)
    const n=await g.evaluate(()=>decoded.length)
    await g.waitForTimeout(350);assert.equal(n,await g.evaluate(()=>decoded.length))
    await h.click('#play')
    await g.waitForFunction(n=>decoded.length>n+10,n)
   }
   const legacy=await b.newPage()
   await legacy.addInitScript(()=>Object.defineProperty(window,'AudioDecoder',{value:undefined}))
   await legacy.goto(h.url())
   await h.waitForFunction(()=>a.people.length===3&&!voiceRelay.enabled())
   await g.waitForFunction(()=>!voiceRelay.enabled()&&window.old>6)
   console.log('Legacy listener restored PCM')
   await legacy.close();await h.close();await g.close()
  }
  assert.deepEqual(errors,[])
 }finally{await b.close()}
})().then(()=>process.exit(),e=>{console.error(e);process.exit(1)})
