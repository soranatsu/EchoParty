'use strict'
const http=require('node:http'),https=require('node:https'),{randomBytes}=require('node:crypto')
const {readFileSync}=require('node:fs'),path=require('node:path')
const {WebSocketServer,WebSocket}=require('ws')
const {createSeat}=require('./room-link.cjs')
const relay=require('./relay-host.js')
const site='https://echoparty.pages.dev'
const token=()=>randomBytes(24).toString('hex')
const view=readFileSync(path.join(__dirname,'friend.html'),'utf8')
const track=readFileSync(path.join(__dirname,'../../public','neon.mp3'))
function lookup(number){
 return new Promise(resolve=>{
  const q=https.request(site+'/web-channel/'+number,{method:'POST',headers:{origin:site,'x-echo':'join','content-length':0},signal:AbortSignal.timeout(7800)},r=>{
   let s='';r.on('data',b=>{if(s.length<384)s+=b})
   r.on('end',()=>{
    try{if(r.statusCode===200&&r.headers['x-echo-route']==='desktop')return resolve(JSON.parse(s).go)}catch{}
    resolve(r.statusCode===200||r.statusCode===409?'taken':'')
   });r.on('error',()=>resolve(''))
  })
  q.on('error',()=>resolve(''));q.end()
 })
}
function publish({cfg,invite,connect,allow,notify,done,delegate,verify}){
 let stopped=false,number='',sequence=0,monitor
 const passes=new Map(),seats=new Map(),revoked=new Set()
 const b={secret:token(),fixed:token(),check:token(),setNumber(n){
   if(stopped)return
   const mark=++sequence
   number='';notify('waiting')
   clearTimeout(monitor)
   if(!n)return
   async function confirm(){
     if(stopped||sequence!==mark)return
     const result=await lookup(n)
     if(stopped||sequence!==mark)return
     if(result===b.secret){
       number=n;notify('ready',n,b.secret)
       for(const seat of seats.values())seat.send(['number',n])
     }else if(result==='taken'){stop('collision')}
     else monitor=setTimeout(confirm,4500)
   }
   confirm()
 }}
 const valid=req=>req.headers.cookie?.split(/;\s*/).includes('access='+b.secret)
 const server=http.createServer((req,res)=>{
  const fail=()=>{res.writeHead(404);res.end()}
  if(stopped||req.method!=='GET')return fail()
  if(req.url==='/health/'+b.check)return res.end(b.check)
  if(req.url==='/enter/'+b.secret&&number){
   for(const [key,time] of passes)if(time<Date.now())passes.delete(key)
   if(passes.size>=24||seats.size>=(delegate?8:7)){
    res.writeHead(429,{'content-type':'text/html;charset=utf-8'})
    return res.end('<p>房间暂时已满，请稍后重试。</p><a href="/">返回 EchoParty</a>')
   }
   const nonce=token()
   passes.set(nonce,Date.now()+90000)
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','set-cookie':'access='+b.secret+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=21600','x-frame-options':'DENY','x-content-type-options':'nosniff'})
   return res.end(view.replace('__FRIEND_PASS__',nonce))
  }
  if(req.url==='/neon.mp3'&&valid(req)){
   const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
   const start=Number(range?.[1]||0),end=Math.min(Number(range?.[2]||track.length-1),track.length-1)
   if(start>end)return fail()
   res.writeHead(range?206:200,{'content-type':'audio/mpeg','accept-ranges':'bytes',...(range?{'content-range':'bytes '+start+'-'+end+'/'+track.length}:{})})
   return res.end(track.subarray(start,end+1))
  }
  fail()
 })
 const wss=new WebSocketServer({noServer:true,maxPayload:256,perMessageDeflate:false})
 server.maxConnections=36
 server.on('upgrade',(req,socket,head)=>{
  if(stopped||req.url!=='/socket.io/friend'||!valid(req)||wss.clients.size>=20)return socket.destroy()
  wss.handleUpgrade(req,socket,head,c=>wss.emit('connection',c))
 })
 wss.on('connection',c=>{
  let seat,deadline=setTimeout(()=>c.terminate(),5500),budget=18,at=Date.now()
  c.on('error',()=>c.terminate())
  c.on('close',()=>{
   clearTimeout(deadline)
   if(seat?.c===c){
    seat.c=null
    seat.expire=setTimeout(()=>seat.close(),18000)
   }
  })
  c.on('message',(raw,bin)=>{
   let m
   try{m=JSON.parse(raw.toString())}catch{}
   if(stopped||bin||!Array.isArray(m))return c.terminate()
   const now=Date.now();budget=Math.min(18,budget+(now-at)/260)-1;at=now
   if(budget<0)return c.terminate()
   if(!seat){
    if(![3,4].includes(m.length)||m[0]!=='hello'||typeof m[1]!=='string')return c.terminate()
    clearTimeout(deadline)
    const key=m[1]
    const user=verify(key,m[2])
    if(!user||revoked.has(user.id))return c.terminate()
    seat=seats.get(key)
    if(seat){
     if(seat.user.id!==user.id){seat=null;return c.terminate()}
     seat.user=user
     clearTimeout(seat.expire)
     const previous=seat.c;seat.c=c;previous?.terminate()
     if(seat.joined){seat.send(['connected',number,seat.owner,true]);seat.conn.send(['state'])}
     return
    }
    if(!number||!(passes.get(key)>now)||seats.size>=(delegate?8:7))return c.terminate()
    const owner=!!(delegate&&user.id===delegate.id&&m.length===4&&typeof m[3]==='string'&&delegate.claim&&m[3]===delegate.claim&&Date.now()<delegate.until)
    if(m.length===4&&!owner||delegate&&!owner&&!invite)return c.terminate()
    passes.delete(key)
    if(owner){delegate.claim=null;delegate.started()}
    seat={c,owner,user,nonce:key,send(packet){if(this.c?.readyState===WebSocket.OPEN)this.c.send(JSON.stringify(packet))},
     close(){clearTimeout(this.expire);seats.delete(key);this.conn.stop('left');this.c?.close()}}
    seats.set(key,seat)
    seat.send(['ready',owner,0,false])
    seat.conn=createSeat({owner,device:cfg,invite,connect,attempted(){},opened(value){if(owner)invite=value},
     emit(packet){
      if(packet[0]==='state')seat.anchor=packet[6]?[packet[1],packet[5]+(packet[9]||0),performance.now()]:null
      if(packet[0]==='clock'&&packet[5]!=null&&seat.anchor?.[0]===packet[4])seat.anchor=[packet[4],packet[5],performance.now()]
      if(packet[0]==='connected'){seat.joined=true;seat.send(['connected',number,owner,packet[3]])}
      else if(['state','clock','denied','stale','blocked','recover'].includes(packet[0]))seat.send(packet)
     },
     ended(reason){if(owner)setImmediate(()=>stop(reason));clearTimeout(seat.expire);seats.delete(key);seat.send(['offline',reason]);seat.c?.close()}
    })
    seat.conn.start();return
   }
   if(c!==seat.c)return
   if(m[0]==='renew'&&m.length===2){
    const fresh=verify(seat.nonce,m[1])
    if(!fresh||fresh.id!==seat.user.id||revoked.has(fresh.id))return seat.close()
    seat.user=fresh;return
   }
   if(m[0]==='leave')return seat.close()
   if(m[0]==='echo'&&m.length===2&&Number.isSafeInteger(m[1])){
     const a=seat.anchor,t=performance.now()
     return seat.send(['echo',m[1],t,a?.[0],a?Math.round(a[1]+t-a[2]):null])
   }
   if(allow(m,seat.owner))seat.conn.send(m)
   else seat.send(['denied'])
  })
 })
 const timer=setInterval(()=>{for(const seat of seats.values())if(seat.user.until<=Date.now())seat.close()},1500)
 timer.unref()
 function revoke(id){
  revoked.add(id)
  for(const seat of seats.values())if(seat.user.id===id)seat.close()
 }
 function stop(reason='off'){
   clearInterval(timer)
   if(stopped)return
   stopped=true;clearTimeout(monitor);passes.clear()
   for(const seat of [...seats.values()]){seat.send(['offline','ended']);seat.close()}
   for(const c of wss.clients)c.close()
   // Block new joins immediately but let the existing local socket deliver 'ended' before relay teardown.
   server.close();server.closeAllConnections()
   setTimeout(()=>b.stopRelay?.(),340)
   done(reason)
 }
 server.once('error',()=>stop('failed'))
 notify('waiting')
 server.listen(0,'127.0.0.1',async()=>{
   if(stopped)return
   try{if(!await relay(b,server.address().port,()=>stop('failed')))stop('failed')}
   catch{stop('failed')}
   if(stopped)b.stopRelay?.()
 })
 return {stop,revoke,reinstate:id=>revoked.delete(id)}
}
module.exports={publish,lookup}

