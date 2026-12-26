// Hold outbound commands, then release in order, so stale ACKs arrive during the next seek.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15786',TLS_PORT:'15787'})
const ready=require('./server')
;(async()=>{
 await ready
 const b=await chromium.launch({channel:'chrome'})
 try{
  const pattern=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=96x56:rate=8','-t','48','-an','-pix_fmt','yuv420p','-c:v','libx264','-g','8','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
  for(const cinema of [false,true]){
   const p=await b.newPage(),errors=[]
   p.setDefaultTimeout(7200);p.on('pageerror',e=>errors.push(e.message))
   await p.goto('http://127.0.0.1:15786/'+(cinema?'watch.html':''))
   if(cinema){
    await p.waitForFunction(()=>typeof a!=='undefined'&&a?.mode==='watch')
    await p.setInputFiles('#pick',{name:'pattern.mp4',mimeType:'video/mp4',buffer:pattern})
    await p.waitForFunction(()=>a.film?.size>0&&movie.readyState>=2)
   }else await p.waitForFunction(()=>typeof t!=='undefined'&&t?.demo)
   await p.waitForFunction(()=>Number($('seek').max)>30)
   await p.evaluate(()=>{
    const emit=s.emit.bind(s)
    window.held=[];window.drain=()=>emit(...held.shift())
    s.emit=(op,...args)=>{
     if((op==='screenControl'||op==='control')&&['seek','pause'].includes(args[1])){held.push([op,...args]);return s}
     return emit(op,...args)
    }
   })
   const interval=cinema?10:5,forward=cinema?'next':'forward'
   const scrub=value=>p.evaluate(v=>{
    const bar=$('seek');bar.value=v
    bar.dispatchEvent(new Event('input'));bar.dispatchEvent(new Event('change'))
   },value)
   await scrub(4)
   await p.evaluate(id=>{$(id).click();$(id).click()},forward)
   const last=4+interval*2
   await p.waitForTimeout(810)
   const read=()=>p.evaluate(()=>[+$('seek').value,seekPreview.target,held.map(c=>c[3]),a.offset,$('seek').ariaBusy])
   assert.deepEqual(await read(),[last,last,[4,4+interval,last],0,'true'])
   for(const value of [4,4+interval,last]){
    await p.evaluate(()=>{drain()})
    await p.waitForFunction(v=>a.offset===v,value)
    await p.waitForTimeout(180)
    const [shown,pending]=await read()
    assert.equal(shown,last)
    assert.equal(pending,value===last?undefined:last)
   }
   await p.evaluate(()=>{(typeof movie==='undefined'?music:movie).muted=true;$('play').click()})
   await p.waitForFunction(()=>playing)
   await scrub(8)
   await p.evaluate(()=>{$('play').click()})
   assert.deepEqual((await read())[2],[8,8])
   await p.evaluate(()=>{drain();drain()})
   await p.waitForFunction(()=>!playing&&a.offset===8&&seekPreview.target==null)
   await scrub(17)
   await p.waitForFunction(()=>seekPreview.target==null&&+$('seek').value===8)
   assert.deepEqual(errors,[])
   console.log(cinema?'Cinema':'KTV','800 ms hold, cumulative clicks, stale confirmations, pause during seek, lost response OK')
   await p.close()
  }
 }finally{await b.close()}
})().then(()=>process.exit(),e=>{console.error(e);process.exit(1)})
