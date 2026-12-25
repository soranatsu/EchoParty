const assert=require('node:assert/strict')
const {discover,cachedCheck,assetStream}=require('./desktop/updates')
const sum='a'.repeat(64),name='EchoParty-v2.0.0-win-x64.exe'
const redirect=location=>new Response(null,{status:302,headers:{location}})
let calls=0,now=0
const request=async url=>{
 calls++
 const u=new URL(url)
 assert.notEqual(u.hostname,'api.github.com')
 if(u.pathname.endsWith('/latest'))return redirect('https://github.com/soranatsu/EchoParty/releases/tag/v2.0.0')
 if(u.hostname==='github.com')return redirect('https://release-assets.githubusercontent.com/'+u.pathname.split('/').pop())
 if(u.pathname.endsWith('.txt'))return new Response(sum+'  '+name)
 return new Response(null,{headers:{'content-length':'12345'}})
}
;(async()=>{
 const check=cachedCheck(()=>discover(request,'1.1.5','win32','x64'),()=>now)
 const all=await Promise.all(Array.from({length:60},()=>check()))
 assert(all.every(x=>x.digest===sum&&x.size===12345))
 await check();assert.equal(calls,5)
 now+=300001;await check();assert.equal(calls,10)
 calls=0
 const throttled=cachedCheck(()=>discover(async()=>{calls++;return new Response(null,{status:429,headers:{'retry-after':'120'}})}),()=>now)
 await assert.rejects(throttled,{status:429});now+=119999;await assert.rejects(throttled,{status:429});assert.equal(calls,1)
 now++;await assert.rejects(throttled,{status:429});assert.equal(calls,2)
 await assert.rejects(discover(async()=>redirect('https://example.org/tag/v2.0.0')))
 await assert.rejects(discover(async url=>String(url).endsWith('.txt')&&new URL(url).hostname!=='github.com'?new Response('bad'):request(url),'1.1.5','win32','x64'),{status:422})
 await assert.rejects(discover(async()=>new Response(null,{status:403})),{status:502})
 console.log('coalescing, cache expiry, cooldown, redirects, bad digest, non-rate 403 OK')
 if(process.env.LIVE_CHECK){
  const f=await discover(undefined,'1.1.5','win32','x64')
  const h=require('node:crypto').createHash('sha256')
  let size=0
  for await(const chunk of assetStream(f,AbortSignal.timeout(360000))){size+=chunk.length;h.update(chunk)}
  assert.equal(size,f.size);assert.equal(h.digest('hex'),f.digest)
  console.log('full download hash OK',f.name,size)
  console.log('Mac metadata',await discover(undefined,'1.1.5','darwin','arm64'))
 }
})().catch(e=>{console.error(e.message,e.status);process.exitCode=1})
