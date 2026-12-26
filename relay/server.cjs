'use strict'
// One dedicated HTTPS origin, terminated by the operator's reverse proxy.
// Shares the desktop tunnel protocol with worker.js. No disk or access logs.
const {createServer}=require('node:http')
const WS=require('ws')
const {timingSafeEqual}=require('node:crypto')
const LIMIT=8*1024*1024
function install(server,key,origin){
 if(!/^[\da-f]{80}$/.test(key)||/^([\da-f])\1+$/.test(key))throw Error('Set a random ECHO_RELAY_KEY (40 bytes in lower-case hex)')
 const url=new URL(origin)
 if(url.protocol!=='https:'||url.origin!==origin)throw Error('Set ECHO_RELAY_URL to an HTTPS origin without trailing slash')
 const rooms=new Map()
 const sockets=new WS.WebSocketServer({noServer:true,maxPayload:LIMIT,perMessageDeflate:false})
 function send(socket,value){
  if(socket?.readyState!==WS.OPEN)return false
  const data=Buffer.isBuffer(value)||typeof value==='string'?value:JSON.stringify(value)
  if(socket.bufferedAmount+Buffer.byteLength(data)>LIMIT*2){
   socket.terminate()
   return false
  }
  try{socket.send(data);return true}catch{socket.terminate();return false}
 }
 function frame(id,data){
  const packet=Buffer.allocUnsafe(4+data.length)
  packet.writeUInt32BE(id);data.copy(packet,4);return packet
 }
 function register(token,host){
  rooms.get(token)?.drop()
  const channels=new Map(),room={host,channels,drop,end,counter:0}
  rooms.set(token,room)
  function end(id,notify=false){
   const c=channels.get(id)
   if(!c)return
   clearTimeout(c.timer);channels.delete(id)
   if(c.drain)c.res.removeListener('drain',c.drain)
   if(notify)send(host,{op:'end',id})
   c.ws?.close()
   if(c.res&&!c.res.destroyed){
    if(!c.res.headersSent)c.res.writeHead(503)
    c.res.end()
   }
  }
  function drop(){
   if(rooms.get(token)!==room)return
   clearInterval(check);rooms.delete(token)
   for(const id of channels.keys())end(id)
   host.close()
  }
  let last=Date.now()
  const check=setInterval(()=>{if(Date.now()-last>50000)host.terminate()},16000)
  host.on('ping',()=>last=Date.now())
  host.on('close',drop)
  host.on('error',drop)
  host.on('message',(data,binary)=>{
   if(rooms.get(token)!==room)return
   try{
    if(binary){
     const id=data.readUInt32BE(),c=channels.get(id)
     if(c?.ws){
      if(!send(c.ws,data.subarray(4)))end(id,true)
     }else if(c?.res?.headersSent){
      if(c.res.destroyed||c.res.writableLength+data.length-4>LIMIT*2){
       c.res.destroy();end(id,true);return
      }
      c.timer.refresh()
      if(!c.res.write(data.subarray(4))&&!c.drain){
       c.drain=()=>{
        c.drain=null
        if(channels.get(id)===c)send(host,{op:'resume',id})
       }
       c.res.once('drain',c.drain)
       send(host,{op:'pause',id})
      }
     }
     return
    }
    const {op,id,status,headers,data:text}=JSON.parse(data)
    if(op==='shutdown')return drop()
    const c=channels.get(id)
    if(!c)return
    if(op==='end')return end(id)
    if(op==='text'&&c.ws&&(typeof text!=='string'||!send(c.ws,text)))return end(id,true)
    if(op==='reply'&&c.res&&!c.res.headersSent){
     c.timer.refresh()
     for(const [k,v] of headers)if(['content-type','content-range','accept-ranges','set-cookie','x-frame-options','x-content-type-options','cross-origin-resource-policy'].includes(k))c.res.appendHeader(k,v)
     c.res.writeHead(status)
    }
   }catch{drop()}
  })
 }
 function route(req,res,socket,head){
  const fail=(code=404)=>{
   if(socket)return socket.end('HTTP/1.1 '+code+' Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
   res.writeHead(code);res.end()
  }
  if(res){res.setHeader('Cache-Control','no-store, no-transform');res.setHeader('Referrer-Policy','no-referrer')}
  if(!['GET','HEAD','POST'].includes(req.method)||req.headers.host!==url.host||req.url.length>4500||!/^\/(?!\/)/.test(req.url))return fail()
  let u
  try{u=new URL(req.url,origin)}catch{return fail()}
  if(u.origin!==origin||u.pathname.startsWith('//')||/^\/(?:remote|lan)/i.test(u.pathname))return fail()
  if(req.headers.origin&&req.headers.origin!==origin)return fail(403)
  const access=/^\/(host|enter|probe)\/([a-f0-9]{48})$/.exec(u.pathname)
  const cookie=name=>req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||''
  const token=access?.[2]||cookie('access')
  if(!/^[\da-f]{48}$/.test(token))return fail()
  if(u.pathname.startsWith('/host')){
   const auth=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+key)
   if(!socket||access?.[1]!=='host'||auth.length!==expected.length||!timingSafeEqual(auth,expected))return fail()
   return sockets.handleUpgrade(req,socket,head,ws=>register(token,ws))
  }
  const room=rooms.get(token)
  if(!room)return fail(410)
  if(room.channels.size>=96)return fail(429)
  if(socket&&!u.pathname.startsWith('/socket.io/'))return fail()
  if(!access&&cookie('access')!==token)return fail(403)
  const id=++room.counter,headers={cookie:['access','ep'].map(k=>k+'='+cookie(k).slice(0,64)).join('; ')}
  for(const k of ['origin','range','content-type','accept','content-length'])if(req.headers[k])headers[k]=req.headers[k]
  const msg={id,path:u.pathname+u.search,method:req.method,headers}
  const cancel=()=>room.end(id,true)
  if(socket)return sockets.handleUpgrade(req,socket,head,ws=>{
   room.channels.set(id,{ws});send(room.host,{...msg,op:'ws'})
   ws.on('message',(data,bin)=>{
    if(room.channels.get(id)?.ws!==ws)return
    // Leave space for the channel id / text envelope at the receiving host.
    const body=bin?frame(id,data):JSON.stringify({op:'text',id,data:data.toString()})
    if(Buffer.byteLength(body)>LIMIT||!send(room.host,body))cancel()
   })
   ws.on('close',cancel);ws.on('error',cancel)
  })
  const timer=setTimeout(()=>{
   if(res.headersSent)res.destroy()
   cancel()
  },90000)
  room.channels.set(id,{res,timer})
  send(room.host,{...msg,op:'http'})
  req.on('data',data=>{if(room.channels.has(id))send(room.host,frame(id,data))})
  req.on('end',()=>{if(room.channels.has(id))send(room.host,{op:'finish',id})})
  req.on('error',cancel);res.on('close',cancel)
 }
 server.on('request',(req,res)=>route(req,res))
 server.on('upgrade',(req,socket,head)=>{socket.on('error',()=>socket.destroy());route(req,null,socket,head)})
 return rooms
}
module.exports=install
if(require.main===module){
 const server=createServer()
 install(server,process.env.ECHO_RELAY_KEY,process.env.ECHO_RELAY_URL)
 server.listen(Number(process.env.PORT||8788),'127.0.0.1',()=>console.log('EchoParty relay ready on loopback'))
}
