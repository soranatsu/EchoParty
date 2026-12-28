'use strict'
const WS=require('ws'),crypto=require('node:crypto'),fs=require('node:fs')
const {address,profiles}=require('./profile.cjs')
const {clean}=require('./protocol.cjs')
const {createSeat}=require('./room-link.cjs')
const {link}=require('./link.cjs')
const {publish}=require('./friends.cjs')
const {allow,cachedBudget}=require('./local.cjs')
const digest=s=>crypto.createHash('sha256').update(s).digest('hex')
const now=a=>Math.round((a.offset+(a.start?(Date.now()-a.start)/1000:0))*1000)
const current=a=>a.mode==='ktv'?a.queue[0]:a.film
const fail=n=>{throw Object.assign(Error('Unavailable'),{status:n})}
function describe(a,tracks){
 const t=current(a),mode=a.mode,empty={mode,kind:'empty',ms:0,play:false,locked:!!a.locked}
 if(!t||t.loading)return empty
 const length=Math.min(86400000,Math.max(1,Math.round((t.duration||14400)*1000)))
 const v={mode,locked:!!a.locked,uid:t.uid,length,ms:Math.min(length,Math.max(0,now(a))),play:!!a.start,title:String(t.title||'').slice(0,120)}
 if(t.demo)return clean({...v,ms:Math.min(v.ms,40000),kind:'demo',length:40000})||empty
 const bv=t.bv||t.biliAudio
 if(bv)return clean({...v,kind:'bv',ref:bv,part:t.part||1})||empty
 if(t.id||t.catalogId)return clean({...v,kind:'net',ref:t.id||t.catalogId})||empty
 const f=tracks.get(t.file)
 if(f&&!f.fingerprint){
  let fd
  try{fd=fs.openSync(f.path,'r')}catch{return empty}
  const w=Math.min(f.size,131072),b=Buffer.alloc(8+3*w)
  try{
   b.writeBigUInt64BE(BigInt(f.size))
   for(const [i,p] of [0,Math.floor((f.size-w)/2),f.size-w].entries())fs.readSync(fd,b,8+w*i,w,p)
   f.fingerprint=digest(b)
  }catch{return empty}finally{fs.closeSync(fd)}
 }
 return {...v,kind:'file',ref:f?.fingerprint||t.fingerprint||digest(t.uid),title:undefined}
}
function connect(p){
 return new WS(p.url,{headers:{Authorization:'Bearer '+p.key},handshakeTimeout:8500,perMessageDeflate:false,maxPayload:4096,followRedirects:false})
}
function verify(p){
 return new Promise((ok,no)=>{
  const w=connect(p),timer=setTimeout(()=>w.terminate(),10500)
  w.on('error',()=>{});w.on('close',()=>{clearTimeout(timer);no(Error())})
  w.once('open',()=>w.send('["test"]'))
  w.once('message',d=>{
   try{const [k,role]=JSON.parse(d);if(k==='verified'&&['member','host'].includes(role))ok(role)}catch{}
   w.close()
  })
 })
}
function install({app,db,guard,remote,rooms,user,tracks,io,sync,members}){
 const store=profiles(db),active=new Map()
 function room(q){
  const a=rooms.get(q.body.code)
  if(!a||a.owner!==user(q)||a.people.length!==1||a.people[0]!==a.owner||remote.sharing(a.code)||!members.get(a.code+a.owner)?.s)fail(409)
  return a
 }
 function begin(q,kind,owner,closed){
  const a=room(q),who=user(q)
  if(active.has(a)||a.start)fail(409)
  const l={a,meta:{kind,owner,phase:'connecting',count:1},valid:()=>user(q)===who&&active.get(a)===l}
  active.set(a,l)
  l.paint=patch=>{
   if(!l.valid())return
   Object.assign(l.meta,patch);a.privateLine={...l.meta}
   io.to(a.code).emit('privateLine',a.privateLine)
  }
  l.stop=reason=>{
   if(active.get(a)!==l||!active.delete(a))return
   clearInterval(l.timer);clearTimeout(l.grace)
   l.close?.()
   if(a.start){a.offset=now(a)/1000;a.start=0}
   delete a.privateLine
   io.to(a.code).emit('privateLine',null,reason)
   sync(a);closed?.()
  }
  l.timer=setInterval(()=>{if(!l.valid())l.stop()},1400)
  l.paint({})
  return l
 }
 function apply(l,v){
  const a=l.a
  if(!l.valid()||!current(a)||!Number.isSafeInteger(v.ms)||v.ms<0||v.ms>86400000)return
  a.start=v.play===true?Date.now():0;a.offset=v.ms/1000
  a.revision++;a.mixEpoch=(a.mixEpoch||0)+1;a.cue=a.offset;a.autoStart=false
  if(a.mode==='ktv')current(a).revision=(current(a).revision||0)+1
  sync(a)
 }
 function custom(q,p,code){
  const l=begin(q,'custom',!code),a=l.a
  let w,beat,ping,attempt=0,retry,connected=false,mirroring=false,latest
  function send(m){if(w.readyState===1)w.send(JSON.stringify(m))}
  function push(){
   if(!connected||mirroring)return
   if(!l.meta.owner&&latest?.kind==='file'&&l.meta.match){
    if(describe(a,tracks)?.ref===latest.ref)queueMicrotask(()=>{if(l.valid()&&latest?.kind==='file')follow(latest)})
    return
   }
   const v=describe(a,tracks)
   const signature=JSON.stringify({...v,ms:a.offset,start:a.start})
   if(signature===l.last)return
   l.last=signature
   if(l.meta.owner)send(['state',v])
   else if(latest&&!latest.locked&&(v.uid===latest.uid||v.kind==='file'&&v.ref===latest.ref))send(['control',{uid:latest.uid,ms:v.ms,play:v.play}])
  }
  function follow(v){
   const t=current(a)
   mirroring=true
   try{
    if(v.mode!==a.mode){a.mode=v.mode;a.choir=[];a.mics=[];a.start=a.offset=0}
    a.locked=v.locked
    latest=v
    let item=current(a)
    if(v.kind==='empty'){
     a.start=0;a.offset=0
     if(a.mode==='watch')a.film=null
     else a.queue=a.queue.filter(t=>!t.following)
     sync(a);return
    }
    if(v.kind==='file'){
     if(describe(a,tracks)?.ref!==v.ref){
      a.start=0;l.paint({match:true});sync(a);return
     }
     l.paint({match:false})
    }else if(item?.uid!==v.uid||!item||t!==item){
     const currentItem={following:true,by:a.owner,uid:v.uid,duration:v.length/1000,title:v.title||'霓虹之夜',artist:v.kind==='demo'?'EchoParty Originals':''}
     if(v.kind==='demo')currentItem.demo=true
     else if(v.kind==='net')currentItem.id=v.ref
     else Object.assign(currentItem,{bv:v.ref,part:v.part})
     if(a.mode==='watch'){a.film=currentItem;a.available=true}
     else{
      a.queue=a.queue.filter(t=>t.uid===v.uid||!t.following&&!(t.demo&&v.kind==='demo'))
      const old=a.queue.findIndex(x=>x.uid===v.uid)
      if(old>=0)a.queue.unshift(...a.queue.splice(old,1))
      else a.queue.unshift(currentItem)
     }
    }
    l.paint({match:false})
    apply(l,{...v,ms:Math.min(v.length,v.ms+(v.play?Math.round((l.meta.rtt||0)/2):0))})
    l.last=JSON.stringify({...describe(a,tracks),ms:a.offset,start:a.start})
   }finally{mirroring=false}
  }
  function dial(){
   w=connect(p)
   const socket=w
   w.on('error',()=>{})
   w.on('open',()=>{
    send(code?['join',code]:['open'])
    function probe(){ping=Date.now();send(['ping'])}
    probe();beat=setInterval(probe,5500)
   })
   w.on('message',d=>{
    if(!l.valid()||socket!==w)return
    try{
     const [op,x,n]=JSON.parse(d)
     if(op==='ready'&&typeof x==='string'&&/^\d{6}$/.test(x)&&n===!code){
      connected=true;attempt=0;l.paint({phase:'online',number:x})
      if(!code)push()
     }
     if(!connected)return
     if(op==='pong')l.paint({rtt:Date.now()-ping})
     if(op==='state'||op==='count'){
      const count=op==='state'?n:x
      if(Number.isInteger(count)&&count>0&&count<=8)l.paint({count})
      if(code&&op==='state'){const v=clean(x);if(v)follow(v)}
     }
     if(!code&&!a.locked&&op==='control'&&x.uid===current(a)?.uid)apply(l,x)
     if(!code&&!a.locked&&op==='pick'){
      const v=clean(x)
      if(v&&v.mode===a.mode&&['demo','bv','net'].includes(v.kind))io.to(a.code).emit('privatePick',v)
     }
    }catch{w.close(4000)}
   })
   w.on('close',status=>{
    clearInterval(beat);connected=false
    if(!l.valid())return
    if(status===4003||status===4004||attempt>=3||!code)return l.stop(status===4003?'denied':'ended')
    l.paint({phase:'retry'});retry=setTimeout(dial,700*++attempt)
   })
  }
  l.push=push;l.pick=v=>{if(!l.meta.owner&&connected&&!latest?.locked)send(['pick',v])}
  l.close=()=>{clearInterval(beat);clearTimeout(retry);w?.close()}
  try{dial()}catch{l.stop();fail(502)}
 }
 function managed(q,cfg,check,closed){
  const l=begin(q,'managed',true,closed),a=l.a
  let pub,invite,seat,remoteState,pending=false,busy=false,retry
  function share(on){
   if(!on){pub?.stop();return}
   if(pub||!invite||!l.valid())return
   pub=publish({cfg,invite,connect:link,allow,verify:check,
    notify:(state,number)=>l.paint({sharing:state,number:number||''}),
    done:state=>{pub=null;l.paint({sharing:state,number:''})}})
  }
  const id=v=>v.kind==='demo'?'demo':v.kind==='empty'?'none':v.kind==='file'?v.ref:digest([v.kind,v.ref,v.part].join('/'))
  function reconcile(){
   clearTimeout(retry)
   if(!l.valid()||!pending||busy||!remoteState||!seat.isOnline())return
   const [,rev,mode,key,len,at,play,locked]=remoteState,v=describe(a,tracks)
   let command
   if(mode!==a.mode)command=['hall',rev,a.mode]
   else if(locked!==!!a.locked)command=['lock',rev,!!a.locked]
   else if(v.kind!=='empty'&&(id(v)!==key||len!==v.length))command=['item',rev,id(v),v.length]
   else if(play&&!v.play)command=['pause',rev]
   else if(v.kind!=='empty'&&Math.abs(at-v.ms)>(play?480:90))command=['seek',rev,v.ms]
   else if(!play&&v.play)command=['play',rev]
   if(command){busy=true;seat.send(command)}
   else pending=false
  }
  let sending=false
  l.push=()=>{
   const sig=JSON.stringify([current(a)?.uid,a.mode,a.offset,a.start,a.locked,current(a)?.duration])
   if(sig===l.last)return
   l.last=sig
   if(!sending){pending=true;reconcile()}
  }
  l.share=share
  l.close=()=>{clearTimeout(retry);pub?.stop();seat?.stop('left')}
  seat=createSeat({owner:true,device:cfg,connect:link,attempted(){},opened:key=>{invite=key},
   ended:why=>l.stop(why),emit:m=>{
    if(!l.valid())return
    if(m[0]==='connected'){
     remoteState=null
     l.paint({phase:'online',budget:cachedBudget()})
     if(!m[3])share(true)
     busy=false;pending=true
    }
    if(m[0]==='clock')l.paint({rtt:m[1],jitter:m[3]})
    if(m[0]==='recover'){l.paint({phase:'retry'});busy=false}
    if(['stale','denied','blocked'].includes(m[0])){busy=false;retry=setTimeout(reconcile,450)}
    if(m[0]==='state'){
     const changed=remoteState?.[1]!==m[1]
     remoteState=m;busy=false;l.paint({count:m[8]})
     if(pending)reconcile()
     else if(changed&&m[2]===a.mode&&m[3]===id(describe(a,tracks))){
      sending=true
      try{apply(l,{ms:m[5]+(m[6]?Math.round(m[9]||0):0),play:m[6]})}finally{sending=false}
     }
    }
   }})
  try{seat.start()}catch{l.stop();fail(502)}
  return {stop:()=>l.stop(),revoke:id=>pub?.revoke(id),reinstate:id=>pub?.reinstate(id)}
 }
 app.post('/host-access',async(q,r,next)=>{
  const {action,url,token,number,code}=q.body||{}
  if(!['profile','configure','forget','connect','exitLine','sharing'].includes(action))return next()
  r.set('Cache-Control','private, no-store')
  const who=user(q)
  if(!guard||!remote.local(q)||remote.external(q)||q.socket.remoteAddress!=='127.0.0.1'||q.headers.origin!=='http://'+q.headers.host||q.headers['x-echo-host']!==guard||!q.is('application/json')||!who||who.includes('·'))return r.sendStatus(403)
  try{
   if(action==='exitLine'||action==='sharing'){
    const l=active.get(room(q))
    if(l?.valid()){if(action==='exitLine')l.stop();else l.share?.(q.body.on===true)}
    return r.json({})
   }
   if(action==='forget'){store.forget(who);return r.json({})}
   if(action==='configure'){
    if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||typeof url!=='string'||url.length>260)fail(400)
    let endpoint;try{endpoint=address(url)}catch{fail(400)}
    const p={url:endpoint,key:token}
    p.role=await verify(p).catch(()=>fail(502))
    if(user(q)!==who)fail(403)
    await store.save(who,p);return r.json({role:p.role})
   }
   const p=await store.load(who)
   if(user(q)!==who)fail(403)
   if(action==='profile')return r.json(p?{url:p.url,role:p.role}:{})
   if(!p||number&&!(typeof number==='string'&&/^\d{6}$/.test(number))||!number&&p.role!=='host')fail(403)
   custom(q,p,number);return r.json({})
  }catch(e){r.sendStatus(e.status||503)}
 })
 return {managed,changed:a=>active.get(a)?.push(),left:a=>{
  const l=active.get(a)
  if(l){clearTimeout(l.grace);l.grace=setTimeout(()=>{if(!members.has(a.code+a.owner))l.stop()},8500)}
 },pick:(a,t)=>active.get(a)?.pick?.(describe({...a,queue:[t],film:t,start:0,offset:0},tracks))}
}
module.exports={install,describe}

