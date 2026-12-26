const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15962',TLS_PORT:'15963'})
const ready=require('./server')
;(async()=>{
 await ready
 const b=await chromium.launch({channel:'chrome'})
 try{
  const p=await b.newPage(),errors=[]
  p.setDefaultTimeout(9500);p.on('pageerror',e=>errors.push(e.message))
  await p.goto('http://127.0.0.1:15962')
  await p.waitForFunction(()=>t?.demo)
  assert.deepEqual(await p.evaluate(()=>[
   songTerm({title:"哥伦比娅MV「星降之海」 '超时空月神姬'巡演提瓦特大陆"}),
   songTerm({title:'『4K·Hi-Res』《超时空辉夜姬》「星降之海（星降る海）」'})
  ]),['星降之海','星降之海'])
  assert.deepEqual(await p.evaluate(()=>parse('[00:01:10]A\n[00:13:125]B\n[00:21.50]C')),[[1.1,'A'],[13.125,'B'],[21.5,'C']])
  const asked=[]
  await p.route('**/find?*',r=>{
   const q=new URL(r.request().url()).searchParams.get('q');asked.push(q)
   return r.fulfill({json:q==='Wind'?[
    {id:5,title:'Wind',artist:'Test group',duration:160},{id:5,title:'Wind',artist:'Test group',duration:160}]:[]})
  })
  assert.deepEqual(await p.evaluate(async()=>{
   const video={title:'Uploader - Wind',artist:'Music source',duration:160}
   const rows=await lyricCandidates(video,songTerm(video),false,true,new AbortController().signal)
   return [songTerm({title:'Group - Wind',artist:'Group'}),...rows.map(r=>r.x.id)]
  }),['Wind',5])
  assert.deepEqual(asked,['Uploader - Wind','Wind'])
  assert.deepEqual(await p.evaluate(async()=>{
   const v={title:'Test group - Wind (Live)',artist:'Test group',duration:160}
   const studio={title:'Wind',artist:'Test group',duration:160}
   return [studio,{...studio,title:'Wind (Live)'}].map(x=>recordingEvidence(v,x,'Wind').mismatch)
  }),[true,false])
  await p.unroute('**/find?*')
  await p.route('**/find?*',r=>r.fulfill({json:[
    {id:1,title:'Demo song (Band ver.)',artist:'Band',duration:260},
    {id:2,title:'Demo song (Band ver.)',artist:'Band',duration:259},
    {id:3,title:'Demo song',artist:'Another',duration:260}]}))
  await p.route('**/lyrics/1?*',r=>r.fulfill({json:{lrc:'[00:00]纯音乐，请欣赏'}}))
  await p.route('**/lyrics/2?*',r=>r.fulfill({json:{lrc:'[00:06]second',reading:'[00:06]reading'}}))
  await p.route('**/watch-captions/**',async r=>{
   await new Promise(resolve=>setTimeout(resolve,800))
   await r.fulfill({json:{ai:true,cues:[[3,4,'test words']]}})
  })
  assert.deepEqual(await p.evaluate(async()=>{
   const demo={title:'【Official Music Video】Demo song（Band ver.） / Band【original】',duration:260}
   const v=await autoWords(demo,new AbortController().signal)
   return [songTerm(demo),v.lyricId,v.reading]
  }),['Demo song',2,'[00:06]reading'])
  await p.evaluate(()=>enqueue('Title',async(fb,signal)=>prepareSong({bv:'BVTest000001',title:'Unrelated',duration:260,onlyVideo:true},{},fb,signal)))
  await p.waitForFunction(()=>a.queue[1]?.cc==='ai')
  const id=await p.evaluate(()=>a.queue[1].uid)
  await p.evaluate(id=>s.emit('autoWords',id,{lrc:'[00:02]wrong'}),id)
  await p.waitForTimeout(200)
  assert.equal(await p.evaluate(()=>a.queue[1].lrc),'[0:3.000]test words<0:4.000>')
  assert.deepEqual(errors,[])
  console.log('Normalized title, missing lyric recovery, queued AI subtitle fallback, overwrite protection OK')
 }finally{await b.close()}
})().then(()=>process.exit(),e=>{console.error(e.stack);process.exit(1)})
