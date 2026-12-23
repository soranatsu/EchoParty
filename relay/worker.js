// One outbound host connection per private room. No persistent storage.
import {Directory} from './lobby.js'
import {landing} from './landing.js'
import {DurableObject} from 'cloudflare:workers'
const error=(status=404)=>new Response('Room unavailable',{status,headers:{'cache-control':'no-store'}})
const token=/^[\da-f]{48}$/
const cookie=(req,key)=>req.headers.get('cookie')?.split(/;\s*/).find(x=>x.startsWith(key+'='))?.slice(key.length+1)
export default {
 async fetch(req,env){
  const u=new URL(req.url),host=u.pathname.startsWith('/host/')
  if(host&&(!env.HOST_KEY||req.headers.get('authorization')!=='Bearer '+env.HOST_KEY))return error()
  if(!['GET','POST','HEAD'].includes(req.method)||u.search.length>4000||u.pathname.length>500)return error()
  if(req.method==='GET'&&(u.pathname==='/'||u.pathname==='/join'||u.pathname==='/join/')){
   return new Response(landing,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}})
  }
  if(u.pathname==='/host/lobby'||u.pathname==='/lookup'){
   return env.ROOM.get(env.ROOM.idFromName('lobby-v1')).fetch(req)
  }
  const id=/^\/(?:enter|host|probe)\/([\da-f]{48})$/.exec(u.pathname)?.[1]||cookie(req,'access')
  if(!token.test(id)||u.pathname.startsWith('/remote/')||u.pathname.startsWith('/lan/'))return error()
  if(!host&&req.headers.get('origin')&&req.headers.get('origin')!==u.origin)return error(403)
  return env.ROOM.get(env.ROOM.idFromName(id)).fetch(req)
 }
}
function frame(id,data){
 const buf=new Uint8Array(data.byteLength+4)
 new DataView(buf.buffer).setUint32(0,id)
 buf.set(data,4)
 return buf
}
export class Room extends DurableObject{
 constructor(ctx,env){super(ctx,env);this.channels=new Map();this.counter=0}
 send(obj){this.host?.send(JSON.stringify(obj))}
 end(id){
  const c=this.channels.get(id)
  if(!c)return
  this.channels.delete(id)
  clearTimeout(c.timer)
  try{c.ws?.close(1000,'Closed')}catch{}
  if(c.reply)c.reply(error(503))
  try{c.body?.close()}catch{}
 }
 receive(raw){
  if(typeof raw!=='string'){
   if(ArrayBuffer.isView(raw))raw=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)
   const id=new DataView(raw).getUint32(0),c=this.channels.get(id)
   if(!c)return
   if(c.ws)c.ws.send(raw.slice(4))
   else if(c.body){
    c.body.enqueue(new Uint8Array(raw,4))
    if(c.body.desiredSize<=0&&!c.paused){c.paused=true;this.send({id,op:'pause'})}
   }
   return
  }
  const m=JSON.parse(raw),c=this.channels.get(m.id)
  if(m.op==='shutdown'){
   const old=this.host;this.host=null
   for(const id of this.channels.keys())this.end(id)
   old?.close(1000,'Room closed')
   return
  }
  if(!c)return
  if(m.op==='text')c.ws?.send(m.data)
  if(m.op==='end')this.end(m.id)
  if(m.op==='reply'&&c.reply){
   const headers=new Headers(m.headers)
   headers.set('Cache-Control','no-store, no-transform')
   headers.set('Referrer-Policy','no-referrer')
   const empty=c.head||[204,205,304].includes(m.status)
   const body=empty?null:new ReadableStream({
    start:controller=>{c.body=controller},
    pull:()=>{if(c.paused){c.paused=false;this.send({id:m.id,op:'resume'})}},
    cancel:()=>{this.send({id:m.id,op:'end'});this.end(m.id)}
   },{highWaterMark:12})
   clearTimeout(c.timer)
   c.reply(new Response(body,{status:m.status,headers}));c.reply=null
  }
 }
 async fetch(req){
  if(new URL(req.url).pathname==='/host/lobby')return (this.directory??=new Directory()).attach(req)
  if(new URL(req.url).pathname==='/lookup')return (this.directory??=new Directory()).lookup(req)
  const u=new URL(req.url),upgrade=req.headers.get('upgrade')?.toLowerCase()==='websocket'
  if(u.pathname.startsWith('/host/')){
   if(!upgrade)return error()
   if(this.host)this.host.close(1000,'Replaced')
   const [client,socket]=Object.values(new WebSocketPair())
   socket.binaryType='arraybuffer';socket.accept();this.host=socket
   socket.addEventListener('message',e=>{if(socket===this.host)this.receive(e.data)})
   const lost=()=>{
    if(socket!==this.host)return
    this.host=null
    for(const id of this.channels.keys())this.end(id)
    try{socket.close()}catch{}
   }
   socket.addEventListener('close',lost);socket.addEventListener('error',lost)
   return new Response(null,{status:101,webSocket:client})
  }
  if(!this.host)return error(410)
  if(this.channels.size>=96)return error(429)
  if(upgrade&&!u.pathname.startsWith('/socket.io/'))return error()
  const id=++this.counter,headers={}
  for(const name of ['origin','range','content-type','accept','content-length'])if(req.headers.has(name))headers[name]=req.headers.get(name)
  headers.cookie=['access','ep'].map(k=>k+'='+(cookie(req,k)||'').slice(0,64)).join('; ')
  const msg={id,path:u.pathname+u.search,method:req.method,headers}
  if(upgrade){
   const [client,socket]=Object.values(new WebSocketPair())
   socket.binaryType='arraybuffer';socket.accept()
   this.channels.set(id,{ws:socket})
   this.send({...msg,op:'ws'})
   socket.addEventListener('message',e=>{
    if(!this.channels.has(id))return
    if(typeof e.data==='string')this.send({id,op:'text',data:e.data})
    else this.host?.send(frame(id,new Uint8Array(e.data)))
   })
   const close=()=>{if(this.channels.has(id)){this.send({id,op:'end'});this.end(id)}}
   socket.addEventListener('close',close);socket.addEventListener('error',close)
   return new Response(null,{status:101,webSocket:client})
  }
  const c={head:req.method==='HEAD'}
  const result=new Promise(resolve=>c.reply=resolve)
  this.channels.set(id,c)
  c.timer=setTimeout(()=>{this.send({id,op:'end'});this.end(id)},90000)
  this.send({...msg,op:'http'})
  try{
   if(req.body)for await(const data of req.body){
    if(!this.channels.has(id))break
    this.host.send(frame(id,data))
   }
   this.send({id,op:'finish'})
  }catch{this.send({id,op:'end'});this.end(id)}
  return result
 }
}
