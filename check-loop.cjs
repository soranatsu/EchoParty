// Browser test using locally synthesized calibration tones. No network media.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'16697',TLS_PORT:'16698'})
;(async()=>{
 await require('./server')
 const browser=await chromium.launch({channel:'chrome',args:['--autoplay-policy=no-user-gesture-required']})
 try{
  const page=await browser.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:16697/')?r.continue():r.abort())
  await page.goto('http://127.0.0.1:16697/band-loop.js')
  const measurements=await page.evaluate(async()=>{
   const {BandLoop}=await import('/band-loop.js')
   const ctx=new AudioContext({latencyHint:'interactive'}),lab=new BandLoop(ctx)
   await ctx.resume()
   const make=hz=>{
    const n=44100,b=new ArrayBuffer(44+4*n),v=new DataView(b)
    const u16=(i,x)=>v.setUint16(i,x,true),u32=(i,x)=>v.setUint32(i,x,true)
    u32(0,0x46464952);u32(4,36+4*n);u32(8,0x45564157);u32(12,0x20746d66);u32(16,16)
    u16(20,1);u16(22,2);u32(24,n);u32(28,4*n);u16(32,4);u16(34,16);u32(36,0x61746164);u32(40,4*n)
    for(let i=0;i<n;i++){
     const x=Math.round(12000*Math.sin(2*Math.PI*hz*i/n))
     u16(44+i*4,x);u16(46+i*4,x)
    }
    return new Blob([b])
   }
   const tracks=['lead','second'].map((key,i)=>({key,media:{muted:!!i,volume:.75}}))
   const assets={lead:make(440),second:make(660)}
   const sink=ctx.createGain(),analyser=ctx.createAnalyser()
   sink.gain.value=0;analyser.connect(sink).connect(ctx.destination)
   analyser.smoothingTimeConstant=0;analyser.fftSize=8192
   const wait=ms=>new Promise(r=>setTimeout(r,ms))
   async function peak(){
    const at=ctx.currentTime+.41
    for(let i=0;i<200&&ctx.currentTime<at;i++)await wait(10)
    if(ctx.currentTime<at)throw Error('Audio renderer stalled')
    const data=new Float32Array(analyser.frequencyBinCount)
    analyser.getFloatFrequencyData(data)
    const db=Math.max(...data)
    const i=data.indexOf(db),adjust=db > -125 ? .5*(data[i-1]-data[i+1])/(data[i-1]+data[i+1]-2*db):0
    return {hz:+(ctx.sampleRate*(i+adjust)/analyser.fftSize).toFixed(2),dB:Math.round(Math.max(-200,db))}
   }
   const out=[]
   for(const rate of [.5,.75,1,1.25]){
    tracks[0].media.muted=false;tracks[1].media.muted=true
    const plan=await lab.prepare(tracks,assets,.25,.75,rate)
    lab.start(plan,.25)
    if(lab.shift){lab.shift.disconnect();lab.shift.connect(analyser)}
    else for(const {gain} of lab.sources){gain.disconnect();gain.connect(analyser)}
    const first=await peak()
    tracks[0].media.muted=true;tracks[1].media.muted=false;lab.volume()
    const second=await peak()
    tracks[1].media.volume=0;lab.volume()
    const silence=await peak()
    for(let k=0;k<20&&!lab.cycle();k++)await wait(25)
    const cycle=lab.cycle()
    tracks[1].media.volume=.75
    out.push({rate,first,second,silence:silence.dB,cycle})
    lab.stop()
   }
   let rejected=0
   for(const [from,to] of [[0,.02],[0,20.01],[0,1.09],[-.1,.5]]){
    try{await lab.prepare(tracks,assets,from,to,1)}catch{rejected++}
   }
   lab.clear()
   await ctx.close()
   return {out,rejected}
  })
  console.table(measurements.out)
  assert.equal(measurements.rejected,4)
  assert.deepEqual(errors,[])
  for(const x of measurements.out){
   assert(Math.abs(x.first.hz-440)<7&&x.first.dB>-44)
   assert(Math.abs(x.second.hz-660)<7&&x.second.dB>-44)
   assert(x.silence< -80)
   assert(x.cycle>=1)
  }
 }finally{await browser.close()}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)})
