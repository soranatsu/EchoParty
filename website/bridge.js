import {DurableObject} from 'cloudflare:workers'
const fail=(status=404)=>new Response(null,{status})
const send=(w,...a)=>{if(w?.readyState===1)w.send(JSON.stringify(a))}
const voice=new Set(['opus','voice','screenVoice'])
const seatMs=65000
const token=()=>crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','')
const proof=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('')
export default {async fetch(req,env){
 const u=new URL(req.url)
 if(req.headers.get('Origin')!=='https://echoparty.pages.dev')return fail(403)
 if(!/^\/[1-9]\d{5}$/.test(u.pathname))return fail()
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return fail(429)
 return env.ROOM.get(env.ROOM.idFromName(u.pathname)).fetch(req)
}}
// Playback state lives in the host tab. An interrupted connection reserves its
// random room alias and a one-way ticket verifier for at most 65 seconds.
// No media, login, playlist or raw reconnect ticket is written to storage.
export class Bridge extends DurableObject{
 limits=new Map()
 constructor(ctx,env){
  super(ctx,env)
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ep:ping','ep:pong'))
 }
 live(){return this.ctx.getWebSockets().filter(w=>w.readyState===1)}
 host(){return this.live().find(w=>w.deserializeAttachment()?.owner)}
 seats(){return this.ctx.storage.kv.get('hold')||[]}
 save(rows){
  const store=this.ctx.storage
  if(rows.length){
   store.kv.put('hold',rows)
   this.ctx.waitUntil(store.setAlarm(Math.min(...rows.map(x=>x.until))))
  }else{
   store.kv.delete('hold')
   this.ctx.waitUntil(store.deleteAlarm())
  }
 }
 finish(){
  this.save([])
  for(const w of this.live()){
   w.serializeAttachment(null)
   w.close(4004,'Closed')
  }
 }
 expire(){
  const now=Date.now(),rows=this.seats()
  if(rows.some(x=>x.owner&&x.until<=now)){this.finish();return []}
  const active=rows.filter(x=>x.until>now)
  if(active.length!==rows.length){
   this.save(active)
   for(const x of rows)if(x.until<=now)send(this.host(),'peerOut',x.name)
  }
  return active
 }
 alarm(){
  const rows=this.expire()
  if(rows.length)this.ctx.waitUntil(this.ctx.storage.setAlarm(Math.min(...rows.map(x=>x.until))))
 }
 async fetch(req){
  const u=new URL(req.url),code=u.pathname.slice(1)
  if(req.method==='POST')return this.host()?new Response('online'):fail(this.seats().some(x=>x.owner&&x.until>Date.now())?409:404)
  if(req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return fail()
  const owner=u.searchParams.get('create')==='1',resume=!owner&&u.searchParams.get('resume')==='1'
  const name=owner?u.searchParams.get('name'):'Echo·'+crypto.randomUUID().slice(0,8)
  if(owner&&!/^Echo·[a-f0-9]{8}$/.test(name))return fail(400)
  const ticket=owner&&u.searchParams.get('v')==='2'?token():null
  const hash=ticket?await proof(ticket):null
  for(const socket of this.live()){
   const m=socket.deserializeAttachment()
   if(m&&!m.ready&&m.since&&Date.now()-m.since>10000){socket.serializeAttachment(null);socket.close(4005,'Expired')}
  }
  const rows=this.expire(),host=this.host(),live=this.live(),held=rows.some(x=>x.owner)
  const pair=new WebSocketPair(),w=pair[1]
  const count=live.filter(s=>!s.deserializeAttachment()?.pending).length+rows.length
  const deny=resume?(live.length>=24?4003:0):owner&&(host||held)?4001:!owner&&!host?(held?4010:4004):count>=12?4003:0
  if(deny){w.accept();w.close(deny,'Unavailable')}
  else this.ctx.acceptWebSocket(w,owner?['owner']:[])
  if(!deny&&resume){
   w.serializeAttachment({pending:true,code,since:Date.now()})
  }else if(!deny){
   w.serializeAttachment({name,owner,code,ready:owner,hash,since:Date.now()})
   if(owner)send(w,'hosted',code,ticket)
  }
  return new Response(null,{status:101,webSocket:pair[0]})
 }
 async restore(w,opening,data){
  const [op,ticket]=JSON.parse(data)
  if(op!=='resume'||!/^([0-9a-f]{64})$/.test(ticket)||Date.now()-opening.since>10000)return w.close(4005,'Expired')
  const hash=await proof(ticket)
  if(w.readyState!==1||!w.deserializeAttachment()?.pending)return
  const rows=this.expire(),stored=rows.find(x=>x.hash===hash)
  const old=this.live().find(s=>s.deserializeAttachment()?.hash===hash)
  const seat=stored||old?.deserializeAttachment()
  if(!seat)return w.close(4005,'Expired')
  const {owner,name}=seat,host=this.host()
  if(!owner&&!host)return w.close(rows.some(x=>x.owner)?4010:4005,'Host offline')
  if(owner&&host&&host!==old)return w.close(4005,'Replaced')
  if(old){
   old.serializeAttachment(null)
   old.close(4006,'Resumed')
  }
  if(stored)this.save(rows.filter(x=>x!==stored))
  const meta={name,owner,code:opening.code,hash,ready:true}
  w.serializeAttachment(meta)
  if(owner){
   const guests=this.live().filter(s=>s!==w&&s.deserializeAttachment()?.ready)
   const active=guests.map(s=>s.deserializeAttachment().name)
   send(w,'restored',opening.code,active,rows.filter(x=>!x.owner).map(x=>x.name))
   for(const s of guests)send(s,'hostBack')
  }else{
   send(host,'peerIn',name)
   send(w,'hello',name,opening.code,false,ticket)
  }
 }
 async webSocketMessage(w,data){
  if(typeof data!=='string')return
  const meta=w.deserializeAttachment()
  if(!meta)return
  let rate=this.limits.get(w)
  if(!rate||Date.now()-rate.at>=1000)this.limits.set(w,rate={at:Date.now(),count:0})
  if(++rate.count>(meta.owner?600:165)||data.length>(meta.owner?3000000:meta.pending?128:120000))return
  try{
   if(meta.pending)return await this.restore(w,meta,data)
   const [op,key,...args]=JSON.parse(data),n=meta.name,host=this.host()
   if(op==='leave'){
    this.detach(w,true);w.close(1000,'Left');return
   }
   if(!host||meta.owner&&host!==w)return
   if(!meta.ready){
    if(op!=='hello'||key!=='join'||meta.busy)return w.close(1008,'Invalid join')
    const ticket=args[0]===2?token():null
    meta.busy=true;w.serializeAttachment(meta)
    if(ticket)meta.hash=await proof(ticket)
    if(w.readyState!==1||this.host()!==host||!w.deserializeAttachment())return
    meta.ready=true;delete meta.busy;w.serializeAttachment(meta)
    send(host,'peerIn',n);send(w,'hello',n,meta.code,false,ticket);return
   }
   const target=name=>typeof name==='string'&&/^Echo·[a-f0-9]{8}$/.test(name)?this.live().find(s=>s.deserializeAttachment()?.name===name&&s.deserializeAttachment()?.ready):null
   const others=(fn)=>{for(const s of this.live()){if(s===w)continue;const a=s.deserializeAttachment();if(a?.ready)fn(s,a.name)}}
   if(op==='signal')return send(target(args[0]),'signal',n,args[1])
   if(op==='linkStats'){
    const stats={mode:args[0]?.mode==='watch'?'watch':'ktv'}
    for(const f of ['rtt','p90','jitter','delta','buffer','timeouts'])stats[f]=Number.isFinite(args[0]?.[f])?Math.round(Math.max(-60000,Math.min(60000,args[0][f]))):null
    return others((s,name)=>{
     const ms=args[0]?.heard?.[name]
     send(s,op,n,{...stats,voice:Number.isFinite(ms)&&ms>0&&ms<4000?Math.round(ms):null})
    })
   }
   if(op==='voiceCodec')return send(w,op,!!args[0])
   if(op==='bridgePing')return send(w,'ack',key,Date.now())
   if(voice.has(op)){
    const [x,y,z,p,q,stamp,mix]=args,screen=op==='screenVoice'
    const skip=screen?y:q,packet=screen?x:y
    if(typeof packet?.bytes!=='string'||packet.bytes.length>6000||!Array.isArray(skip))return
    if(!(host.deserializeAttachment().singers||[]).includes(n))return
    return others((s,name)=>{if(!skip.includes(name))send(s,op,...(screen?[n,x,z]:op==='opus'?[n,x,y,z,p,stamp,mix]:[x,y,z,p,n,stamp,mix]))})
   }
   if(meta.owner){
    if(op==='singers'&&Array.isArray(key)){meta.singers=key.filter(x=>typeof x==='string'&&x.length<=16).slice(0,13);w.serializeAttachment(meta)}
    if(op==='deliver'&&['state','transport','clock','screenClock','ack','done','chat','withdrawn','full'].includes(args[0])){
     if(key==='*')others(s=>send(s,...args))
     else if(key!==n)send(target(key),...args)
    }
   }else if(typeof op==='string'&&op.length<36&&Number.isSafeInteger(key))send(host,'command',n,op,key,args)
  }catch{if(meta.pending)w.close(1008,'Invalid')}
 }
 detach(w,explicit){
  this.limits.delete(w)
  const m=w.deserializeAttachment()
  if(!m)return
  w.serializeAttachment(null)
  if(!m.ready)return
  if(!explicit&&m.hash){
   const rows=this.expire()
   if(!m.owner&&!this.host()&&!rows.some(x=>x.owner))return
   this.save([...rows.filter(x=>x.hash!==m.hash),{name:m.name,owner:m.owner,hash:m.hash,until:Date.now()+seatMs}])
   if(m.owner){
    for(const s of this.live())if(s!==w&&s.deserializeAttachment()?.ready)send(s,'hostWaiting')
   }else send(this.host(),'peerHold',m.name)
  }else if(m.owner)this.finish()
  else send(this.host(),'peerOut',m.name)
 }
 webSocketClose(w,code){
  this.detach(w,code===1000)
  if(w.readyState===2)try{w.close(1000,'Closed')}catch{}
 }
 webSocketError(w){this.detach(w,false);try{w.close(1011,'Error')}catch{}}
}
