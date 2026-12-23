const fs=require('node:fs')
const path=require('node:path')
const https=require('node:https')
const WebSocket=require('ws')

const configPath=path.join(process.env.LOCALAPPDATA,'EchoParty','catalog-agent.json')
const {origin,key}=JSON.parse(fs.readFileSync(configPath,'utf8'))
if(!/^https:\/\/echoparty-catalog\.[a-z0-9-]+\.workers\.dev$/.test(origin)||!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid catalogue configuration')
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
function connect(){
 const ws=new WebSocket(origin.replace('https:','wss:')+'/agent',{agent,headers:{Authorization:'Bearer '+key},handshakeTimeout:9000,maxPayload:1024})
 let active=0
 ws.on('open',()=>{if(process.env.ECHO_CATALOG_DEBUG)console.log('Catalogue connected')})
 ws.on('error',error=>{if(process.env.ECHO_CATALOG_DEBUG)console.log('Catalogue connection failed',error.code||error.message)})
 ws.on('close',()=>setTimeout(connect,5000))
 ws.on('message',async message=>{
  let job
  try{job=JSON.parse(message)}catch{return}
  if(!/^[a-f0-9-]{36}$/.test(job.id))return
  let result=null
  if(active<4){
   active++
   try{result=await call(job)}catch(error){if(process.env.ECHO_CATALOG_DEBUG)console.log(job.op,error.code||error.message)}finally{active--}
  }
  if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({id:job.id,result}))
 })
}
connect()
