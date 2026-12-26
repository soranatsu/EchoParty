// No network except the loopback fixture. Fake data is never executed.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createHash,randomUUID}=require('node:crypto'),{setTimeout:sleep}=require('node:timers/promises')
const update=require('./desktop/updates')
const site='https://github.com/soranatsu/EchoParty/releases/',cdn='https://release-assets.githubusercontent.com/'
const redirect=location=>new Response(null,{status:302,headers:{location}})
const block=4*1024*1024
const version='5.0.0',name='EchoParty-v5.0.0-win-x64.exe'
const file={version,name,size:2*block+314}
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
async function download(request,signal=AbortSignal.timeout(15000)){
 const parts=[]
 for await(const part of update.assetStream(file,signal,request))parts.push(part)
 return Buffer.concat(parts)
}
function range(start,end){
 return new Response(Buffer.alloc(end-start+1,1+start/block),{status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+file.size}})
}
async function transfers(){
 let heads=0
 const attempts=[0,0,0]
 const result=await download(async (url,opt)=>{
  if(opt.method==='HEAD'){
   assert.equal(String(url),site+'download/v'+version+'/'+name)
   return redirect(cdn+'v'+(++heads))
  }
  const [start,end]=opt.headers.Range.match(/\d+/g).map(Number)
  if(url.href===cdn+'v1'){await sleep(8);return new Response(null,{status:403})}
  const slot=start/block
  attempts[slot]++
  if(slot===0&&attempts[slot]===1)throw new DOMException('connection dropped','TimeoutError')
  if(slot===1&&attempts[slot]===1)return new Response(null,{status:503})
  if(slot===2&&attempts[slot]===1)return new Response(Buffer.alloc(32),{status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+file.size}})
  return range(start,end)
 })
 assert.equal(heads,2)
 assert.deepEqual(attempts,[2,2,2])
 assert.equal(hash(result),hash(Buffer.concat([Buffer.alloc(block,1),Buffer.alloc(block,2),Buffer.alloc(314,3)])))
 const simple=reply=>async(url,opt)=>opt.method==='HEAD'?redirect(cdn+'file'):reply(opt)
 await assert.rejects(download(simple(()=>new Response(null,{status:206,headers:{'content-range':'bytes 0-1/1'}}))),{status:422})
 await assert.rejects(download(simple(()=>new Response(null,{status:429,headers:{'retry-after':'40'}}))),{status:429,wait:40})
 await assert.rejects(download(simple(()=>new Response(null,{status:403,headers:{'x-ratelimit-remaining':'0'}}))),{status:429})
 await assert.rejects(download(async()=>redirect('https://example.test/file')),{status:422})
 const cancel=new AbortController()
 let opened=0,closed=0
 await assert.rejects(download(simple(opt=>new Promise((res,rej)=>{
  opt.signal.addEventListener('abort',()=>{closed++;rej(opt.signal.reason)})
  if(++opened===3)cancel.abort()
 })),cancel.signal),{name:'AbortError'})
 assert.equal(opened,3);assert.equal(closed,3)
 let latest=0
 const info=await update.discover(async url=>{
  if(++latest===1)throw Error('timeout')
  if(latest===2)return new Response(null,{status:504})
  return redirect(site+'tag/v1.0.0')
 },'1.2.0','win32','x64')
 assert.equal(latest,3);assert.equal(info.newer,false)
 const large=async(url,{method})=>{
  if(url===site+'latest')return redirect(site+'tag/v5.0.0')
  if(typeof url==='string')return redirect(cdn+'f')
  if(method==='HEAD')return new Response(null,{headers:{'content-length':'42'}})
  return new Response('x'.repeat(65537))
 }
 await assert.rejects(update.discover(large,'1.0.0','win32','x64'),{status:422})
 console.log('Expired asset renewed once, timeout/503/truncation retried in order, metadata retry, bounds, redirects, rate limit and abort OK')
}
async function windows(){
 const {chromium}=require('playwright-core'),express=require('express'),app=express()
 const temp=path.join(os.tmpdir(),'ep-test-'+randomUUID()+'.part')
 const bytes=Buffer.alloc(160000,17)
 const info={version,current:'1.2.0',name,size:bytes.length,digest:hash(bytes),newer:true}
 let checks=0,n=0
 const lookup=async()=>{if(!checks++)throw Object.assign(Error('busy'),{status:429,wait:1});return info}
 async function* transfer(f,signal){
  n++
  for(let i=0;i<16;i++){
   await sleep(35,null,{signal})
   yield n===2&&i===15?Buffer.alloc(10000):bytes.subarray(i*10000,(i+1)*10000)
  }
 }
 process.env.ECHO_VIDEO_KEY='fixture'
 process.env.ECHO_STAGE_EXE=temp
 app.use(express.json())
 update(app,{local:()=>true,external:()=>false},{lookup,transfer})
 app.get('/',(q,r)=>r.type('html').send('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/network.css"><main></main><script>const hall={shared:{}};const L=s=>s</script><script src="/account.js"></script><script>updateMenu(document.querySelector("main"))</script>'))
 app.use(express.static('public'))
 const server=app.listen(0,'127.0.0.1')
 await require('node:events').once(server,'listening')
 const b=await chromium.launch({channel:'chrome'})
 try{
  const p=await b.newPage({viewport:{width:410,height:720}}),errors=[]
  p.on('pageerror',e=>errors.push(e.name))
  p.setDefaultTimeout(7000)
  await p.goto('http://127.0.0.1:'+server.address().port)
  const status=p.locator('[role=status]')
  const action=op=>p.evaluate(async({op,name})=>(await fetch('/desktop-update/'+op,{method:'POST',headers:{'x-echo':'update','Content-Type':'application/json'},body:JSON.stringify({name})})).status,{op,name})
  assert.equal(await action('install'),409)
  assert.equal(await p.evaluate(async()=>(await fetch('/desktop-update/check',{method:'POST'})).status),403)
  await p.click('#checkUpdate')
  await p.waitForFunction(()=>document.querySelector('small').textContent.includes('限流'))
  assert(await p.isDisabled('#checkUpdate'))
  await p.click('#checkUpdate')
  const activity=()=>p.waitForFunction(()=>document.querySelector('progress').value>0&&!document.querySelector('progress').hidden)
  await activity()
  await p.evaluate(()=>{const main=document.querySelector('main');main.replaceChildren();updateMenu(main)})
  assert.match(await p.textContent('#downloadUpdate'),/取消/)
  assert.equal(await action('install'),409)
  await p.click('#downloadUpdate')
  await p.waitForFunction(()=>document.querySelector('small').textContent.includes('已取消'))
  for(let i=0;i<30&&fs.existsSync(temp);i++)await sleep(40)
  assert.equal(fs.existsSync(temp),false)
  assert.equal(await action('install'),409)
  await p.click('#downloadUpdate')
  await p.waitForFunction(()=>document.querySelector('small').textContent.includes('校验失败'))
  assert.equal(fs.existsSync(temp),false)
  assert.equal(await action('install'),409)
  await p.click('#downloadUpdate')
  await activity()
  await p.waitForFunction(()=>document.querySelector('#downloadUpdate').textContent.includes('重启'))
  assert.match(await status.textContent(),/已校验/)
  assert.equal(hash(fs.readFileSync(temp)),info.digest)
  assert.equal(checks,2);assert.equal(n,3)
  assert.deepEqual(errors,[])
  console.log('Local Windows UI cooldown, automatic stage, close/reopen, cancel, failed digest, retry, guarded restart OK')
 }finally{
  await b.close()
  server.close();server.closeAllConnections()
  if(fs.existsSync(temp))fs.unlinkSync(temp)
 }
}
transfers().then(windows).catch(e=>{console.error(e.stack);process.exitCode=1})
