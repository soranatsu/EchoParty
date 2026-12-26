import {DurableObject} from 'cloudflare:workers'
const unavailable=()=>new Response(null,{status:503})
export default {
 async fetch(req,env){
  const url=new URL(req.url)
  if(url.pathname==='/agent'){
   if(req.headers.get('upgrade')!=='websocket'||!env.CATALOG_KEY||
      req.headers.get('authorization')!=='Bearer '+env.CATALOG_KEY)return new Response(null,{status:403})
  }else if(url.hostname!=='echoparty.pages.dev'||req.method!=='GET'||!['/search','/info'].includes(url.pathname)){
   return new Response(null,{status:404})
  }else if(!(await env.LIMIT.limit({key:req.headers.get('cf-connecting-ip')||'edge'})).success){
   return new Response(null,{status:429})
  }
  return env.CATALOG.get(env.CATALOG.idFromName('main')).fetch(req)
 }
}
export class Catalog extends DurableObject{
 constructor(ctx,env){
  super(ctx,env)
  this.agent=ctx.getWebSockets('agent').find(w=>w.readyState===1)
 }
 webSocketMessage(socket,data){
  if(socket!==this.agent||typeof data!=='string'||data.length>80000)return
  try{
   const {id,result}=JSON.parse(data)
   const request=this.pending.get(id)
   if(request?.socket===socket)request.finish(result)
  }catch{}
 }
 webSocketClose(socket){
  if(this.agent===socket)this.agent=null
  for(const request of this.pending.values())if(request.socket===socket)request.finish(null)
 }
 webSocketError(socket){this.webSocketClose(socket);try{socket.close(1011,'Connection error')}catch{}}
 pending=new Map()
 cache=new Map()
 async fetch(req){
  const url=new URL(req.url)
  if(url.pathname==='/agent'){
   this.agent?.close(1000,'Reconnected')
   const [client,socket]=Object.values(new WebSocketPair())
   this.ctx.acceptWebSocket(socket,['agent'])
   this.agent=socket
   return new Response(null,{status:101,webSocket:client})
  }
  const op=url.pathname.slice(1)
  const query=(url.searchParams.get('q')||'').trim().slice(0,100)
  const bv=url.searchParams.get('bv')||''
  const page=Number(url.searchParams.get('page')||1)
  if(op==='search'&&(!query||!Number.isInteger(page)||page<1||page>50)||
     op==='info'&&!/^BV[A-Za-z0-9]{10}$/.test(bv))return new Response(null,{status:400})
  const key=JSON.stringify(op==='search'?[op,query,page]:[op,bv])
  const hit=this.cache.get(key)
  if(hit&&hit.until>Date.now())return Response.json(hit.result)
  const socket=this.agent
  if(socket?.readyState!==1||this.pending.size>=12)return unavailable()
  const id=crypto.randomUUID()
  const result=await new Promise(resolve=>{
   const finish=value=>{clearTimeout(timer);this.pending.delete(id);resolve(value)}
   const timer=setTimeout(()=>finish(null),6000)
   this.pending.set(id,{finish,socket})
   try{socket.send(JSON.stringify({id,op,query,bv,page}))}catch{finish(null)}
  })
  if(!result)return unavailable()
  if(this.cache.size>=120)this.cache.delete(this.cache.keys().next().value)
  this.cache.set(key,{result,until:Date.now()+120000})
  return Response.json(result)
 }
}
