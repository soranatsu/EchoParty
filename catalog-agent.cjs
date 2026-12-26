const fs=require('node:fs')
const path=require('node:path')
const https=require('node:https')
const WebSocket=require('ws')

const agent=new https.Agent({keepAlive:true,proxyEnv:process.env,maxSockets:5})
const validBv=bv=>/^BV[A-Za-z0-9]{10}$/.test(bv||'')
const api='https://api.bilibili.com/x/web-interface/'
const read=route=>new Promise((resolve,reject)=>{
 const request=https.get(api+route,{agent,headers:{Referer:'https://www.bilibili.com/',Accept:'application/json'},signal:AbortSignal.timeout(4600)},response=>{
  if(response.statusCode!==200){response.resume();return reject(Error('Upstream unavailable'))}
  let text=''
  response.setEncoding('utf8')
  response.on('data',chunk=>{text+=chunk;if(text.length>1500000)request.destroy(Error('Response too large'))})
  response.on('error',reject)
  response.on('end',()=>{try{
   const {code,data}=JSON.parse(text)
   if(code!==0||!data)return reject(Error('Upstream unavailable'))
   resolve(data)
  }catch(error){reject(error)}})
 })
 request.on('error',reject)
})
const clip=(value,max=160)=>String(value||'').slice(0,max)
function item(x){
 return {bvid:clip(x.bvid,12),title:clip(x.title),author:clip(x.author,75),pic:clip(x.pic,340),duration:x.duration,play:x.play,like:x.like,pubdate:x.pubdate,video_review:x.video_review}
}
async function call({op,query,page,bv}){
 if(op==='search'&&typeof query==='string'&&query.length<=100&&Number.isInteger(page)&&page>=1&&page<=50){
  const data=await read('search/all/v2?'+new URLSearchParams({keyword:query,page}))
  const results=data.result?.find(row=>row.result_type==='video')?.data||[]
  return {items:results.filter(x=>validBv(x.bvid)).slice(0,30).map(item),more:page<Number(data.pageinfo?.video?.pages||data.numPages||1)}
 }
 if(op==='info'&&validBv(bv)){
  const data=await read('view?'+new URLSearchParams({bvid:bv}))
  return {...item({...data,author:data.owner?.name,play:data.stat?.view,like:data.stat?.like}),
   pages:(data.pages||[]).slice(0,150).map(p=>({part:clip(p.part,90),duration:p.duration,dimension:{width:p.dimension?.width,height:p.dimension?.height}}))}
 }
 return null
}
// The edge cache may be evicted while the worker hibernates. Share concurrent
// lookups and keep only successful public metadata in a small, short-lived cache.
function createDispatcher(fetchJob=call,now=Date.now){
 const work=new Map(),cache=new Map(),waiting=[]
 let active=0
 function evict(key){
  clearTimeout(cache.get(key)?.timer)
  cache.delete(key)
 }
 function pump(){
  while(active<4&&waiting.length){
   const {key,job,expires,done}=waiting.shift()
   if(now()>=expires){work.delete(key);done(null);continue}
   active++
   Promise.resolve().then(()=>fetchJob(job)).catch(error=>{
    if(process.env.ECHO_CATALOG_DEBUG)console.log(job.op,error.code||'unavailable')
    return null
   }).then(value=>{
    if(value){
     if(cache.size>=64)evict(cache.keys().next().value)
     const timer=setTimeout(()=>cache.delete(key),90000).unref()
     cache.set(key,{value,expires:now()+90000,timer})
    }
    work.delete(key);active--
    done(value);pump()
   })
  }
 }
 return function dispatch({op,query,page,bv}){
  const job=op==='search'?{op,query,page}:{op,bv}
  if(op==='search'){
   if(typeof query!=='string'||!query.trim()||query.length>100||!Number.isInteger(page)||page<1||page>50)return Promise.resolve(null)
  }else if(op!=='info'||typeof bv!=='string'||!validBv(bv))return Promise.resolve(null)
  const key=JSON.stringify(job),hit=cache.get(key)
  if(hit?.expires>now())return Promise.resolve(hit.value)
  if(hit)evict(key)
  if(work.has(key))return work.get(key)
  if(work.size>=12)return Promise.resolve(null)
  // The edge gives the connector 6 s, with 4.6 s reserved for the upstream.
  const promise=new Promise(done=>waiting.push({key,job,expires:now()+900,done}))
  work.set(key,promise)
  pump()
  return promise
 }
}
function maintain(open,dispatch,{idle=10000,grace=5000,retry=700}={}){
 let delay=retry,stopped=false,next,ws
 function connect(){
  const socket=ws=open()
  let timer
  // Protocol pings are answered by the edge, even during DO hibernation.
  function alive(){
   clearTimeout(timer)
   if(stopped||socket!==ws||socket.readyState!==WebSocket.OPEN)return
   delay=retry
   timer=setTimeout(()=>{
    if(socket.readyState!==WebSocket.OPEN)return
    timer=setTimeout(()=>socket.terminate(),grace)
    try{socket.ping()}catch{socket.terminate()}
   },idle)
  }
  socket.on('open',()=>{alive();if(process.env.ECHO_CATALOG_DEBUG)console.log('Catalogue connected')})
  socket.on('pong',alive)
  socket.on('error',error=>{if(process.env.ECHO_CATALOG_DEBUG)console.log('Catalogue connection failed',error.code||'socket')})
  socket.on('close',(code,reason)=>{
   clearTimeout(timer)
   // The agent that was deliberately replaced must not evict the new one.
   if(stopped||socket!==ws||code===1000&&String(reason)==='Reconnected')return
   next=setTimeout(connect,delay+Math.floor(Math.random()*delay*.25))
   delay=Math.min(delay*2,20000)
  })
  socket.on('message',async message=>{
   alive()
   let job
   try{job=JSON.parse(message)}catch{return}
   if(!job||typeof job.id!=='string'||!/^[a-f0-9-]{36}$/.test(job.id))return
   const result=await dispatch(job).catch(()=>null)
   if(!stopped&&socket===ws&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({id:job.id,result}))
  })
 }
 connect()
 return ()=>{stopped=true;clearTimeout(next);ws?.terminate()}
}
if(require.main===module){
 const configPath=path.join(process.env.LOCALAPPDATA,'EchoParty','catalog-agent.json')
 const {origin,key}=JSON.parse(fs.readFileSync(configPath,'utf8'))
 if(!/^https:\/\/echoparty-catalog\.[a-z0-9-]+\.workers\.dev$/.test(origin)||!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid catalogue configuration')
 maintain(()=>new WebSocket(origin.replace('https:','wss:')+'/agent',{agent,headers:{Authorization:'Bearer '+key},handshakeTimeout:9000,maxPayload:1024}),createDispatcher())
}
module.exports={createDispatcher,maintain}
