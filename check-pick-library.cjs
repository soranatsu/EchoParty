// Everything here uses local fixtures. Never contact a music provider.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',PORT:'16692',TLS_PORT:'16693',BIND:'127.0.0.1'})
;(async()=>{
 await require('./server')
 const b=await chromium.launch({channel:'chrome'})
 try{
  const p=await b.newPage({viewport:{width:1140,height:810}}),errors=[],events=[]
  p.setDefaultTimeout(9000)
  p.on('pageerror',e=>errors.push(e.message))
  const root='http://127.0.0.1:16692'
  const song={id:17001,title:'Winter test',artist:'Fixture',duration:40}
  let fail=true
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url()),path=u.pathname
   if(u.origin!==root)return r.abort()
   if(path==='/find'){
    const q=u.searchParams.get('q')
    if(q==='stale')await new Promise(done=>setTimeout(done,500))
    if(fail&&q==='Winter'){fail=false;return r.fulfill({status:503})}
    return r.fulfill({json:[{...song,title:q==='stale'?'Old result':song.title}]})
   }
   if(path==='/watch-search')return r.fulfill({json:{items:[{title:'Other source',author:'Fixture',bv:'BV1000000000',duration:60}]}})
   if(path==='/band/status')return r.fulfill({json:{available:true}})
   if(path==='/band/start'){events.push(path);return r.fulfill({json:{id:'fixture'}})}
   if(path==='/band/fixture')return r.fulfill({json:{progress:10}})
   if(path==='/band/fixture/close')return r.fulfill({json:{ok:true}})
   if(/^\/(music|audio|bili-audio|lyrics)\//.test(path)){events.push(path);return r.abort()}
   return r.continue()
  })
  const wait=()=>p.waitForFunction(()=>typeof t!=='undefined'&&t?.demo&&window.openPractice!==undefined)
  await p.goto(root);await wait()
  await p.evaluate(async x=>{
   const blob=await (await fetch('/neon.wav')).blob(),file=new File([blob],'single.wav',{type:blob.type})
   await saveSong({...x,id:18999},file)
   await library('put',prefix()+'broken-index',{})
   for(let i=0;i<14;i++)await saveSong({title:'Placeholder '+i,artist:'Archive',duration:120,bv:'BV'+String(i).padStart(10,'0')})
  },song)
  const picker=async()=>{
   await p.click('#bandRoom');await p.waitForSelector('#bandChoose:enabled');await p.click('#bandFind')
  }
  const exit=async()=>{await p.click('#bandExit');await p.waitForSelector('#bandLab',{state:'detached'})}
  await picker()
  await p.waitForFunction(()=>document.querySelectorAll('#saved .row').length===12)
  await p.click('#saved > button')
  assert.equal(await p.locator('#saved .row').count(),15)
  await p.fill('#q','18999 Fixture')
  assert.equal(await p.locator('#saved .row').count(),1)
  await p.fill('#q','stale');await p.click('#netSearch')
  await p.fill('#q','new');await p.click('#bsearch')
  await p.waitForSelector('.songVideo')
  await p.waitForTimeout(580)
  assert.equal(await p.locator('.songVideo').count(),1)
  await p.fill('#q','Winter');await p.click('#netSearch')
  await p.waitForSelector('#results > button')
  await p.click('#results > button')
  await p.click('#results .bandAction')
  await p.waitForFunction(()=>$('bandHint').textContent.includes('没有找到'))
  assert.deepEqual(events,[],'an exact title never overrides a conflicting recording id')
  await exit()
  await p.evaluate(async ({title,artist,duration})=>{
   const blob=await (await fetch('/neon.wav')).blob()
   await saveSong({title,artist,duration},new File([blob],'import.wav',{type:blob.type}))
  },song)
  await p.reload();await wait()
  await picker()
  await p.fill('#q','Winter');await p.click('#netSearch');await p.click('#results .bandAction')
  await p.waitForFunction(()=>$('bandProgress').value===10)
  assert.equal(await p.evaluate(()=>a.queue.length),1)
  await exit()
  assert.deepEqual(events,['/band/start'])
  assert.deepEqual(errors,[])
  console.log('Offline filter and pagination, stale results, retry, conflicting IDs, post-reload saved file → analyze without queuing OK')
 }finally{await b.close()}
})().then(()=>process.exit(),e=>{console.error(e);process.exit(1)})
