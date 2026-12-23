const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs')
const tracker=vm.runInNewContext(fs.readFileSync('public/voice-time.js','utf8')+';voiceTracker()')
const frame=new Float32Array(2048).fill(.01)
assert.equal(tracker(220,.9,frame,0)[0],57)
assert.equal(tracker(220,.68,frame,.02)[0],57)
assert.equal(tracker(440,.99,frame,.04)[0],0)
assert.equal(tracker(220,.9,frame,.06)[0],57)
assert.equal(tracker(440,.96,frame,.08)[0],0)
assert.equal(tracker(440,.96,frame,.10)[0],69)
assert.equal(tracker(440,.99,frame.fill(0),.12)[0],0)
for(const rate of [44100,48000,96000]){
 let instance,records=[]
 const sandbox={sampleRate:rate,AudioWorkletProcessor:class{port={postMessage:msg=>records.push(msg.at)}},registerProcessor:(_,K)=>instance=new K}
 vm.createContext(sandbox)
 vm.runInContext(fs.readFileSync('public/capture.js','utf8'),sandbox)
 for(let i=0;i<48;i++){
  sandbox.currentFrame=i*128
  instance.process([[new Float32Array(128)]])
 }
 const hop=rate/50,count=Math.floor(6144/hop)
 assert.deepEqual(records,Array.from({length:count},(_,i)=>(i+.5)*hop/rate))
}
Object.assign(process.env,{TESTING:'1',PORT:'15562',TLS_PORT:'15563',BIND:'127.0.0.1'})
const server=require('./server')
;(async()=>{
 await server
 const b=await chromium.launch({channel:'chrome'})
 try{
 const p=await b.newPage({viewport:{width:1380,height:950}})
 const errors=[]
 p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message))
 await p.goto('http://127.0.0.1:15562');await p.waitForFunction(()=>t?.demo)
 await p.evaluate(()=>{
  navigator.mediaDevices.getUserMedia=async()=>{
   const dest=ctx.createMediaStreamDestination()
   window.mockMic=dest
   window.fakePitch=ctx.createOscillator()
   window.level=ctx.createGain();level.gain.value=0
   fakePitch.connect(level).connect(mockMic);fakePitch.start()
   return dest.stream
  }
 })
 await p.click('#mic');await p.waitForFunction(()=>!!processor)
 await p.click('#device')
 assert.equal(await p.inputValue('#voiceDelay'),'250')
 await p.click('#voiceDelayAuto')
 await p.keyboard.press('Escape');await p.click('#device')
 assert(await p.evaluate(()=>$('voiceDelayAuto').classList.contains('primary')))
 await p.click('#delayHeadphones')
 assert(await p.evaluate(()=>voiceTiming.amount()===250&&Math.abs(alignedSecond(5,2,2,voiceTiming.amount())-4.75)<1e-8))
 // Simulate a known delayed return directly at the worklet input.
 // A MediaStreamDestination loopback would introduce its own unknown buffering.
 await p.evaluate(()=>{
  const make=ctx.createOscillator.bind(ctx)
  ctx.createOscillator=()=>{
   const osc=make(),start=osc.start.bind(osc)
   osc.start=when=>{
    const tap=make(),amp=ctx.createGain()
    amp.gain.value=.4;tap.connect(amp).connect(processor)
    tap.start(when+.16);tap.stop(when+.18)
    start(when)
   }
   return osc
  }
  $('tapDelay').click()
  ctx.createOscillator=make
 })
 await p.waitForSelector('#voiceDelayResult button')
 await p.click('#voiceDelayResult button')
 const tap=await p.evaluate(()=>voiceTiming.amount())
 console.log('Synthetic 160 ms delayed taps estimated at',tap,'ms')
 assert(Math.abs(tap-160)<=5)
 await p.evaluate(()=>{const el=$('voiceDelay');el.value=180;el.dispatchEvent(new Event('input'))})

 await p.keyboard.press('Escape');await p.click('#device')
 assert.equal(await p.inputValue('#voiceDelay'),'180')
 await p.click('#delayHeadphones');await p.locator('#voiceDelayPanel').screenshot({path:'voice-delay-250.png'})
 await p.keyboard.press('Escape')
 await p.evaluate(()=>{
  level.gain.value=.15
  const send=transmit
  window.offsets=[]
  transmit=(uid,buf,pitch,sec)=>{if(sec>1)offsets.push(mediaClock()-sec);send(uid,buf,pitch,sec)}
 })
 await p.evaluate(()=>seekTo(4.25));await p.waitForFunction(()=>mediaClock()>4)
 await p.click('#stagePlay');await p.waitForFunction(()=>offsets.length>=28)
 const measured=await p.evaluate(()=>({
  lag:quant(offsets),common:trace.at(-1)[0]===features.at(-1).second,
  scores:stats.filter(Number.isFinite).length,
  ref:features.filter(f=>f.ref!=null).every(f=>f.ref===t.notes[noteIndex(t.notes,f.second)][2]),
  at:alignedSecond(5.1,2,1.97,180),
  unstable:tapOffset([0,1,2,3,4,5,6,7,8],[2,3.5,4,5.4,6.1,7.4,8.23])
 }))
 console.log('Timing, capture and guide',measured)
 assert(measured.lag>=.25&&measured.lag<.36&&measured.common&&measured.scores>15&&measured.ref&&Math.abs(measured.at-4.89)<1e-6&&measured.unstable===null)
 await p.click('#device');await p.click('#tapDelay')
 assert(await p.evaluate(()=>playing&&!music.paused&&!!$('voiceDelayResult').innerText))
 await p.click('#voiceDelayAuto')
 assert(await p.evaluate(()=>$('voiceDelayAuto').classList.contains('primary')))
 await p.keyboard.press('Escape');await p.evaluate(()=>seekTo(16))
 await p.waitForFunction(()=>trace.length>2&&trace.every(([at])=>at>15))
 assert.deepEqual(errors,[])
 console.log('Guard during playback, seek, automatic reset and frame clock OK')
 }finally{await b.close()}
})().then(()=>process.exit(),e=>{console.log(e);process.exit(1)})
