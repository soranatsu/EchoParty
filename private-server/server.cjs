'use strict'
// Standalone, loopback by default. A TLS reverse proxy can expose just /party.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {WebSocketServer}=require('ws')
const hash=x=>crypto.createHash('sha256').update(x).digest('hex')
const root=path.resolve(process.env.ECHO_KEYS||'./keys')
function issue(role,dir=root){
 if(!['host','member'].includes(role))throw Error('Use host or member')
 fs.mkdirSync(dir,{mode:0o700,recursive:true})
 const key=crypto.randomBytes(32).toString('hex')
 fs.writeFileSync(path.join(dir,hash(key)+'.role'),role,{flag:'wx',mode:0o600})
 return key
}
function roleFor(key,dir){
 if(!/^[a-f0-9]{64}$/.test(key))return
 try{
  const role=fs.readFileSync(path.join(dir,hash(key)+'.role'),'utf8')
  if(['host','member'].includes(role))return role
 }catch{}
}
const {clean}=require(fs.existsSync(path.join(__dirname,'protocol.cjs'))?'./protocol.cjs':'../desktop/sync/protocol.cjs')
function serve({port=3789,dir=root}={}){
 const wss=new WebSocketServer({port,host:'127.0.0.1',path:'/party',maxPayload:2048,perMessageDeflate:false,
  verifyClient:({req})=>!req.headers.origin&&req.headers.authorization?.startsWith('Bearer ')===true&&!!roleFor(req.headers.authorization?.slice(7)||'',dir)})
 const rooms=new Map()
 function send(ws,data){if(ws.readyState===1&&ws.bufferedAmount<32768)ws.send(JSON.stringify(data))}
 function cast(r,msg){for(const p of r.members)send(p,msg)}
 function sync(r){
  if(r.value){
   const v={...r.value}
   if(v.play)v.ms=Math.min(v.length,v.ms+Math.round(performance.now()-r.at))
   cast(r,['state',v,r.members.size])
  }else cast(r,['count',r.members.size])
 }
 wss.on('connection',(c,req)=>{
  const key=req.headers.authorization.slice(7),role=roleFor(key,dir)
  delete req.headers.authorization
  if(!role)return c.terminate()
  let room,budget=18,last=Date.now()
  c.alive=true;c.on('pong',()=>c.alive=true)
  c.valid=()=>roleFor(key,dir)===role
  c.on('error',()=>c.terminate())
  c.on('message',(buf,bin)=>{
   const now=Date.now()
   budget=Math.min(18,budget+(now-last)/165)-1;last=now
   if(bin||budget<0||!c.valid())return c.close(4003)
   let m;try{m=JSON.parse(buf)}catch{}
   if(!Array.isArray(m))return c.close(4000)
   const [op,v]=m
   if(!room){
    if(op==='test'){send(c,['verified',role]);return c.close()}
    if(op==='open'&&role==='host'&&rooms.size<64){
     let code
     do code=String(crypto.randomInt(100000,1000000));while(rooms.has(code))
     room={code,host:c,members:new Set()}
     rooms.set(code,room)
    }else if(op==='join'&&rooms.has(v)&&rooms.get(v).members.size<8)room=rooms.get(v)
    else return c.close(4003)
    room.members.add(c)
    send(c,['ready',room.code,room.host===c]);sync(room);return
   }
   if(op==='ping'){send(c,['pong']);return}
   if(op==='state'&&c===room.host){
    const value=clean(v)
    if(value){room.value=value;room.at=performance.now();sync(room)}
   }else if(op==='control'&&c!==room.host&&room.value&&!room.value.locked&&v?.uid===room.value.uid&&room.value.uid&&Number.isSafeInteger(v.ms)&&v.ms>=0&&v.ms<=room.value.length){
    send(room.host,['control',{uid:v.uid,ms:v.ms,play:v.play===true}])
   }else if(op==='pick'&&c!==room.host&&!room.value?.locked){
    const p=clean(v)
    if(p&&p.mode===room.value?.mode&&['net','bv','demo'].includes(p.kind))send(room.host,['pick',p])
   }
  })
  c.once('close',()=>{
   if(!room)return
   room.members.delete(c)
   if(room.host===c){rooms.delete(room.code);for(const p of room.members)p.close(4004)}
   else sync(room)
  })
 })
 const timer=setInterval(()=>{for(const c of wss.clients){
  if(!c.alive||!c.valid())c.terminate()
  else{c.alive=false;c.ping()}
 }},12000)
 timer.unref();wss.once('close',()=>clearInterval(timer))
 return wss
}
if(require.main===module){
 const [, ,op,role]=process.argv
 if(op==='issue'){
  const key=issue(role)
  console.log('ID',hash(key),'\nKey (shown once)',key)
 }else if(op==='revoke'&&/^[a-f0-9]{64}$/.test(role)){
  fs.renameSync(path.join(root,role+'.role'),path.join(root,role+'.revoked'))
 }else if(op==='start'){
  const server=serve({port:Number(process.env.PORT||3789)})
  server.on('listening',()=>console.log('EchoParty listening at ws://127.0.0.1:'+server.address().port+'/party'))
 }else console.log('node server.cjs issue host|member  /  revoke ID  /  start')
}
module.exports={serve,issue,clean}

