// Local rendered controls, including a long latency label. No remote requests.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',PORT:'16686',TLS_PORT:'16687',BIND:'127.0.0.1'})
const base='http://127.0.0.1:16686'
;(async()=>{
 await require('./server')
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const errors=[],issues=[]
  for(const mode of ['ktv','watch']){
   const p=await browser.newPage({hasTouch:true,isMobile:true})
   p.setDefaultTimeout(8000)
   p.on('pageerror',e=>errors.push(e.message))
   await p.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort())
   for(const lang of ['0','2','3']){
    if(p.url()!=='about:blank')await p.evaluate(x=>localStorage.lang=x,lang)
    await p.goto(base+'/'+(mode==='watch'?'watch.html':''))
    if(await p.inputValue('#lang')!==lang){
     await p.evaluate(v=>localStorage.lang=v,lang);await p.reload()
    }
    await p.waitForFunction(mode=>a?.mode===mode&&$('status')?.querySelector('.roomRtt')&&(mode==='watch'||t?.demo&&window.openPractice),mode)
    assert.equal(await p.inputValue('#lang'),lang)
    for(const [width,height] of [[320,568],[360,800],[390,844],[425,844],[500,900],[658,850],[661,850],[680,740],[844,390],[851,530],[876,610],[920,420],[1000,537],[1250,820],[1440,900]]){
     await p.setViewportSize({width,height})
     const result=await p.evaluate(mode=>{
      const errors=[],box=e=>e.getBoundingClientRect()
      const header=document.querySelector('body>header'),h=box(header)
      const room=$('status').querySelector('.roomRtt'),voice=$('status').querySelector('.voiceLag')
      room.lastChild.textContent='1125 ms';voice.lastChild.textContent='1240 ms'
      voice.firstChild.data=voice.firstChild.data.replace(/[↓\s]/g,'')+'↓ '
      for(const el of [room,voice])if(el.scrollWidth>el.clientWidth+1||box(el).right>box($('status')).right+1)errors.push(el.className+' clipped '+el.scrollWidth+'/'+el.clientWidth)
      for(const el of header.querySelectorAll('button,select,#watchTab')){
       const r=box(el)
       if(!r.width||r.height<26||r.top<h.top-.5||r.bottom>h.bottom+.5||r.right>innerWidth||r.left<0)errors.push(el.id+' bounds '+JSON.stringify([r.x,r.y,r.width,r.height]))
       if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))errors.push(el.id+' hit')
      }
      if(mode==='ktv'&&box($('toWatch').querySelector('svg')).width<12)errors.push('missing cinema icon')
      if(document.documentElement.scrollWidth>innerWidth+1)errors.push('overflow')
      return errors
     },mode)
     if(result.length)issues.push({mode,lang,width,result})
    }
   }
   await p.close()
  }
  console.log('90 header layouts, failures:',issues.length,JSON.stringify(issues.slice(0,7)))
  assert.equal(issues.length,0);assert.deepEqual(errors,[])
 }finally{await browser.close()}
})().then(()=>process.exit(0),e=>{console.error(e.stack.slice(0,520));process.exit(1)})
