// Build the web assets first. Pair an actual desktop guest endpoint with the
// Pages response assembler, keeping all guest names and cookies in test memory.
const fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright-core')
Object.assign(process.env,{BIND:'127.0.0.1',PORT:'16264',TLS_PORT:'16265',TESTING:'1'})
require('./server')
const {guestViews,renderGuest}=require('./remote')
;(async()=>{
 const src=fs.readFileSync('website/site/_worker.js','utf8')
 const mod=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {desktopView,guestTypes}').toString('base64'))
 const views=guestViews(),b=await chromium.launch({channel:'chrome'})
 const env={ASSETS:{fetch:async url=>new Response(fs.readFileSync('website/site'+new URL(url).pathname))}}
 const make=(url,cookie)=>new Request(url,{headers:{accept:'text/html',...(cookie?{cookie}:{})}})
 const sent=[]
 async function upstream(req){
  const r=await fetch(req)
  if(r.headers.get('content-type')?.includes('vnd.echoparty'))sent.push((await r.clone().arrayBuffer()).byteLength)
  return r
 }
 try{
  const h=await b.newPage()
  await h.goto('http://127.0.0.1:16264')
  await h.waitForFunction(()=>typeof a!=='undefined'&&a?.people.length===1)
  await h.click('#online')
  await h.waitForFunction(()=>$('publicURL')?.value)
  const url=await h.inputValue('#publicURL'),{pathname,origin}=new URL(url)
  assert.match(origin,/^http:\/\/127\.0\.0\.1:/)
  const plain=await fetch(url)
  assert.equal(plain.status,200)
  assert.match(plain.headers.get('content-type'),/^text\/html/)
  const original=await plain.text()
  const res=await mod.desktopView(make(url),pathname,env,upstream)
  assert.equal(res.headers.get('x-echo-view'),'pages')
  assert.equal(res.headers.get('x-frame-options'),'DENY')
  assert.match(res.headers.get('cache-control'),/no-store/)
  const cookies=res.headers.getSetCookie()
  assert.equal(cookies.length,2)
  const auth=cookies.map(s=>s.split(';')[0]).join('; ')
  const actual=await res.text(),withoutGuest=s=>s.replace(/Echo·[0-9a-f]{8}/g,'[guest]')
  assert(withoutGuest(original)===withoutGuest(actual))
  assert(actual.includes('window.welcome.guide='))
  assert(!actual.includes(new URL(url).pathname.slice(7)))
  for(const mode of ['watch','ktv']){
   assert.equal(views[mode].mime,mod.guestTypes[mode])
   const route='/hall-'+mode
   assert.notEqual((await mod.desktopView(make(origin+route),route,env,upstream)).status,200)
   const fromHost=await mod.desktopView(make(origin+route,auth),route,env,upstream)
   assert.equal(fromHost.headers.get('x-frame-options'),'SAMEORIGIN')
   assert.equal(fromHost.headers.get('x-echo-view'),'pages')
   assert(await fromHost.text()===renderGuest(views[mode].html,mode))
   assert.throws(()=>renderGuest(views[mode].html,mode,{code:'bad code',uid:'bad uid'}))
  }
  assert.equal(sent.length,3)
  assert(sent.every(n=>n>0&&n<120))
  const stale=await mod.desktopView(make(url),pathname,{ASSETS:{fetch:async()=>new Response('old assets')}},upstream)
  assert.match(stale.headers.get('content-type'),/^text\/html/)
  assert(!stale.headers.has('x-echo-view'))
  assert(withoutGuest(await stale.text())===withoutGuest(original))
  const legacy=await mod.desktopView(make(url),pathname,env,()=>fetch(url))
  assert(!legacy.headers.has('x-echo-view'))
  assert(withoutGuest(await legacy.text())===withoutGuest(original))
  const g=await b.newPage({viewport:{width:390,height:844}})
  await g.context().addCookies(cookies.map(line=>{
   const [name,value]=line.split(';')[0].split('=')
   return {name,value,url:origin,httpOnly:true,sameSite:'Lax'}
  }))
  await g.route(url,r=>r.fulfill({body:actual,contentType:'text/html; charset=utf-8'}))
  await g.goto(url)
  await g.waitForFunction(()=>a?.people.length===2&&Array.isArray(window.welcome.guide))
  await h.keyboard.press('Escape')
  await h.click('#toWatch')
  await g.waitForFunction(()=>hall.shared.latest.mode==='watch')
  await h.evaluate(()=>remoteCall('stop'))
  assert.equal((await mod.desktopView(make(url),pathname,env,upstream)).status,410)
  console.log('Guest entry bytes',Buffer.byteLength(original),'to',sent[0],', view change',sent.slice(1,3),'cookies, lobby, legacy, stale, auth, revocation OK')
 }finally{await b.close()}
})().then(()=>process.exit(0),e=>{console.error(String(e.message).replace(/https?:\S+|[a-f0-9]{32,}/ig,'[route]').slice(0,340),e.stack?.split('\n').find(v=>v.includes('check-guest-view.cjs'))?.slice(-65));process.exit(1)})
