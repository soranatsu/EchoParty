// Exercise the Pages worker through workerd, with no outbound network or live users.
// Run with Miniflare 4 or 5. A Node fetch mock alone can accept unsupported options.
const fs=require('node:fs'),assert=require('node:assert/strict')
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const site='https://echoparty.pages.dev',directory='https://echoparty-room-v1.example.workers.dev'
const token='a'.repeat(48),video='BV1234567890'
async function test(){
 const observed=[]
 let directoryStatus=200,bridgeStatus=404,subtitleStatus=200
 const subtitle='https://i0.hdslb.com/bfs/subtitle/lesson.json'
 const settings={host:'127.0.0.1',port:0,workers:[{
  name:'entry',modules:true,compatibilityDate:'2026-04-01',
  script:fs.readFileSync('website/site/_worker.js','utf8'),bindings:{ROOM_ORIGIN:directory},
  serviceBindings:{
   WEB:async()=>new Response(null,{status:404}),
   BRIDGE:async()=>new Response(null,{status:bridgeStatus})
  },
  outboundService:async req=>{
   const url=new URL(req.url)
   observed.push({url:req.url,method:req.method,origin:req.headers.get('origin'),header:req.headers.get('x-echo'),
    cookie:req.headers.get('cookie'),auth:req.headers.get('authorization'),body:await req.text()})
   if(req.url===directory+'/lookup')return Response.json({go:token,private:'never return'},{status:directoryStatus})
   if(url.origin==='https://api.bilibili.com'){
    if(url.pathname==='/x/web-interface/view')return Response.json({data:{bvid:video,aid:10,pages:[{cid:20,duration:120}]}})
    if(url.pathname==='/x/v2/dm/view')return Response.json({code:0,data:{subtitle:{subtitles:[{lan:'fr-FR',subtitle_url:subtitle}]}}})
   }
   if(req.url===subtitle)return subtitleStatus===302?Response.redirect('https://example.invalid/'):
    Response.json({body:[{from:0,to:2,content:'Bonjour !'},{from:-2,to:0,content:'before start'}]})
   return new Response(null,{status:403})
  }
 }]}
 const mf=new Miniflare(convertV4MiniflareOptions?.(settings)??settings)
 try{
  const lookup=()=>mf.dispatchFetch(site+'/web-channel/123456',{method:'POST',headers:{
   origin:site,'x-echo':'join',cookie:'example=secret',authorization:'test'}})
  const first=await lookup()
  assert.equal(first.status,200)
  assert.equal(first.headers.get('x-echo-route'),'desktop')
  assert.equal(first.headers.get('cache-control'),'no-store')
  assert.deepEqual(await first.json(),{go:token})
  assert.deepEqual(observed,[{url:directory+'/lookup',origin:directory,header:'join',method:'POST',auth:null,cookie:null,body:'123456'}])
  for(directoryStatus of [404,429,503,302]){
   const response=await lookup()
   assert.equal(response.status,directoryStatus===302?503:directoryStatus)
   assert.equal(response.headers.get('x-echo-route'),response.status===503?null:'desktop')
   assert.equal(await response.text(),'')
  }
  for(bridgeStatus of [200,409])assert.equal((await lookup()).status,bridgeStatus)
  assert.equal(observed.length,5)
  console.log('Pages to room directory, seat reservation, retry on failure, private headers OK')
  const captions=async()=>await (await mf.dispatchFetch(site+'/web-api/watch-captions/'+video+'?lang=fr')).json()
  assert.deepEqual((await captions()).cues,[[0,2,'Bonjour !']])
  subtitleStatus=302
  assert.equal((await captions()).cues,undefined)
  assert.equal(observed.filter(x=>x.url===subtitle).length,2)
  assert.equal(observed.length,11)
  console.log('Public caption fixture, range checks and blocked redirects OK')
 }finally{await mf.dispose()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
