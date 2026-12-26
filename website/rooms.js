import {DurableObject} from 'cloudflare:workers'
const id=()=>crypto.randomUUID().replaceAll('-','')
const fail=(n=404)=>new Response(null,{status:n})
export default {async fetch(req,env){
 const u=new URL(req.url)
 if(req.headers.get('Origin')!=='https://echoparty.pages.dev')return fail(403)
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return fail(429)
 if(!/^\/[1-9]\d{5}$/.test(u.pathname))return fail()
 return env.ROOM.get(env.ROOM.idFromName(u.pathname)).fetch(req)
}}
export class Stage extends DurableObject{
 clients=new Map()
 fetch(req){
  const u=new URL(req.url),code=u.pathname.slice(1)
  if(req.method==='POST')return this.clients.size?new Response('online'):fail()
  if(req.headers.get('Upgrade')!=='websocket')return fail()
  const [client,w]=Object.values(new WebSocketPair())
  w.binaryType='arraybuffer';w.accept()
  const name='Echo·'+id().slice(0,8)
  const send=(...data)=>{if(w.readyState===1)w.send(JSON.stringify(data))}
  let count=0,time=Date.now()
  const timer=setTimeout(()=>{if(!this.clients.has(name))w.close(1008,'timeout')},10000)
  w.addEventListener('message',e=>{
   const msg=e.data
   if(Date.now()-time>=1000){time=Date.now();count=0}
   if(++count>165||typeof msg!=='string'||msg.length>120000)return
   try{
    const [op,k,...args]=JSON.parse(msg)
    if(!this.clients.has(name)){
     if(op!=='hello')return
     if(k==='new'&&this.clients.size)return w.close(4001,'busy')
     if(k!=='new'&&!this.clients.size)return w.close(4004,'offline')
     if(this.clients.size>=12)return w.close(4003,'full')
     clearTimeout(timer)
     if(!this.clients.size){
      this.a={code,number:code,owner:name,mode:'ktv',start:0,offset:0,revision:0,mixEpoch:0,choir:[],mics:[],queue:[],recent:[],upNext:[],available:true,queueVersion:2}
      this.saved={}
     }
     this.clients.set(name,{send,w})
     send('hello',name,code,k==='new');return
    }
    this.event(name,op,args,(...v)=>k&&send('ack',k,...v))
   }catch{}
  })
  const leave=()=>{
   clearTimeout(timer)
   if(!this.clients.delete(name))return
   const a=this.a
   a.choir=a.choir.filter(n=>n!==name);a.mics=a.mics.filter(m=>m[0]!==name)
   a.queue=a.queue.filter(x=>x.by!==name||!x.loading&&!x.file)
   if(a.owner===name){
    for(const c of this.clients.values())c.w.close(4004,'closed')
    this.clients.clear();this.a=null
   }else this.sync()
  }
  w.addEventListener('close',leave);w.addEventListener('error',leave)
  return new Response(null,{status:101,webSocket:client})
 }
 all(...args){for(const c of this.clients.values())c.send(...args)}
 sync(){
  const a=this.a,people=[...this.clients.keys()]
  this.all('state',{...a,people,remote:people,now:Date.now(),queue:a.mode==='ktv'?a.queue:[]})
 }
 transport(){
  const a=this.a,t=a.queue[0]
  if(!this.compact?.()||a.mode!=='ktv'||!t||t.loading)return this.sync()
  // The same transport patch as the desktop server; omit lyrics and the queue.
  this.all('transport',{uid:t.uid,revision:t.revision||0,start:a.start,offset:a.offset,
    now:Date.now(),autoStart:!!a.autoStart,choir:a.choir,mics:a.mics,mixEpoch:a.mixEpoch,cue:a.cue||0})
 }
 event(n,op,args,ack){
  const [x,y,z,p,q,stamp,mix]=args,a=this.a,host=a.owner===n,t=a.queue[0],watch=a.mode==='watch'
  const pos=()=>a.offset+(a.start?(Date.now()-a.start)/1000:0)
  const cut=(s,l=100)=>String(s||'').slice(0,l)
  const dur=v=>Math.min(86400,Math.max(0,Number(v)||0))
  const bv=v=>/^BV[a-z0-9]{10}$/i.test(String(v))?String(v):''
  const film=v=>({uid:id(),bv:bv(v.bv),title:cut(v.title),duration:dur(v.duration),part:Math.min(10000,Math.max(1,+v.part||1)),by:n,kind:'bili'})
  const jump=(v=0,run=false)=>{a.offset=dur(v);a.start=run?Date.now():0;a.revision++;a.mixEpoch++;a.cue=a.offset}
  const info=()=>{this.sync();ack(true)}
  if(op==='join'){ack(a.code);return this.sync()}
  if(op==='syncPing')return ack(Date.now())
  if(op==='chat')return this.all('chat',n,cut(x,150))
  if(op==='signal')return this.clients.get(x)?.send('signal',n,y)
  if(op==='linkStats'){
   const safe={mode:a.mode}
   for(const key of ['rtt','p90','jitter','delta','buffer','timeouts'])safe[key]=Number.isFinite(x?.[key])?Math.round(x[key]):null
   for(const [who,c] of this.clients)if(who!==n){
    const ms=x?.heard?.[who]
    c.send(op,n,{...safe,voice:Number.isFinite(ms)&&ms>0&&ms<4000?Math.round(ms):null})
   }
   return}
  if(op==='voiceCodec')return this.clients.get(n).send('voiceCodec',!!x)
  if(op==='voice'||op==='opus'||op==='screenVoice'){
   const packet=op==='screenVoice'?x:y
   if(typeof packet?.bytes!=='string'||packet.bytes.length>6000||!Array.isArray(op==='screenVoice'?y:q))return
   if(!a.choir.includes(n)&&(watch||n!==t?.by))return
   const skip=op==='screenVoice'?y:q
   for(const [who,c] of this.clients)if(who!==n&&!skip?.includes(who)){
    if(op==='opus')c.send(op,n,x,y,z,p,stamp,mix)
    else if(op==='screenVoice')c.send(op,n,x,z)
    else c.send(op,x,y,z,p,n,stamp,mix)
   }
   return
  }
  if(op==='switchMode'){
   if(!host||!['watch','ktv'].includes(x))return ack(false)
   this.saved[a.mode]=pos();a.mode=x;jump(this.saved[x]);a.mics=[];a.choir=[];a.autoStart=false;return info()
  }
  if(op===(watch?'screenMic':'choir')){
   if(!watch&&x!==t?.uid)return
   a.choir=a.choir.filter(m=>m!==n);a.mics=a.mics.filter(m=>m[0]!==n)
   if(watch?x:y){if(watch||n!==t.by)a.choir.push(n);a.mics.push([n,Math.min(600,dur(z))])}
   return this.transport()
  }
  if(watch){
   if(!host&&a.locked)return ack(false)
   if(op==='screenClock'&&host&&a.film?.uid===x&&a.start&&a.revision===y){
    const now=Date.now();a.offset=dur(z)+(Number.isFinite(p)?Math.min(.7,Math.max(0,(now-p)/1000)):0);a.start=now
    for(const [who,c] of this.clients)if(who!==n)c.send(op,x,y,a.offset,now)
    return
   }
   if(op==='screenNext'&&a.film?.uid===x){
    const i=a.upNext.findIndex(f=>f.uid===y)
    if(i<0)return
    a.film=a.upNext.splice(i,1)[0];jump(0,true)
   }else if(op==='screenDrop'){a.upNext=a.upNext.filter(f=>f.uid!==x||!host&&f.by!==n)}
   else if(op==='screenLock'&&host)a.locked=!!x
   else if(op==='screenSet'&&host){
    if(x.kind==='file'&&x.size>0&&x.size<=300000000){
     a.film={...film(x),bv:'',kind:'file',size:+x.size,type:cut(x.type)}
     a.film.file=a.film.uid
    }
    else if(x.kind==='clear')a.film=null
    else if(bv(x.bv))a.film=film(x)
    else return ack(false)
    jump();ack(a.film?.uid||true);return this.sync()
   }else if(op==='screenAdd'&&bv(x.bv)){
    if(a.upNext.length>=30)return ack('full')
    if(a.film){a.upNext.push(film(x));ack('queued')}else{a.film=film(x);jump();ack('ready')}
    return this.sync()
   }else if(op==='screenPart'&&a.film?.uid===x){a.film={...a.film,part:dur(y),uid:id()};jump(0,!!z)}
   else if(op==='screenControl'&&x===a.film?.uid){
    if(y==='end'){a.film=a.upNext.shift();jump(0,!!a.film)}
    else jump(y==='seek'||y==='pause'?z:pos(),y==='play'||y==='seek'&&!!a.start)
   }else if(op==='screenDuration'&&host&&x===a.film?.uid)a.film.duration=dur(y)
   else return
   return info()
  }
  if(op==='encore'){
   const row=a.recent.find(v=>v.uid===x)
   if(!row||row.file&&row.by!==n)return ack('missing')
   if(a.queue.length>=30)return ack('full')
   if(!a.queue.length)a.autoStart=true
   a.queue.push({...row,uid:id(),by:n});ack('ok');return this.sync()
  }
  if(op==='reserve'){
   if(a.queue.length>=30)return ack(null,'full')
   const uid=id();a.queue.push({uid,by:n,title:cut(x),loading:true});ack(uid);return this.sync()
  }
  if(op==='add'){
   const index=a.queue.findIndex(v=>v.uid===x.ticket&&v.by===n&&v.loading)
   if(index<0&&(!x.demo||a.queue.length>=30))return ack(false)
   const row={uid:index<0?id():x.ticket,by:n,title:cut(x.title),artist:cut(x.artist),demo:x.demo===true,bv:bv(x.bv),biliMV:bv(x.biliMV),id:dur(x.id/1e6)*1e6,file:/^[a-f0-9]{32}$/.test(x.file)?x.file:'',video:!!x.video,fromNet:!!x.fromNet,lrc:cut(x.lrc,30000),reading:cut(x.reading,30000),lyricId:+x.lyricId||0,duration:dur(x.duration)}
   if(index<0)a.queue.push(row);else a.queue[index]=row
   return info()
  }
  if(op==='autoWords'){const row=a.queue.find(v=>v.uid===x&&v.by===n);if(row&&!row.lrc){row.lrc=cut(y.lrc,30000);row.reading=cut(y.reading,30000);this.sync()}return}
  if(op==='remove'||op==='moveSong'){
   const i=a.queue.findIndex(v=>v.uid===x&&(host||v.by===n))
   if(i<0||!i&&!t.loading)return ack(false)
   const [row]=a.queue.splice(i,1)
   if(op==='moveSong')a.queue.splice(y==='next'?1:Math.max(1,i+(y==='up'?-1:1)),0,row)
   return info()
  }
  if(!t||t.uid!==x||!host&&n!==t.by)return
  if(op==='clock'&&a.start&&n===t.by&&z===(t.revision||0)){
   a.start=Date.now();a.offset=dur(y)+(Number.isFinite(p)?Math.min(.7,Math.max(0,(a.start-p)/1000)):0);for(const [who,c] of this.clients)if(who!==n)c.send(op,x,a.offset,z,a.start)
   return
  }
  if(op!=='control')return
  if(y==='end'){
   const score=n===t.by&&Number.isFinite(z?.score)?Math.min(100,Math.round(dur(z.score))):null
   this.all('done',{by:t.by,at:Date.now(),seconds:Math.floor(pos()),score,title:t.title,bias:Number(z?.bias)||0,coverage:Math.min(1,dur(z?.coverage)),ai:!!z?.ai})
   a.recent=[t,...a.recent.filter(v=>v.title!==t.title)].slice(0,8)
   a.queue.shift();a.choir=[];a.mics=[];jump();a.autoStart=!!a.queue.length
  }else if(['pause','play','readyNext','seek','reset'].includes(y)){
   if(y==='readyNext'&&!a.autoStart)return
   jump(y==='reset'?0:y==='seek'||y==='pause'?z:pos(),y==='play'||y==='readyNext'||y==='seek'&&!!a.start)
   if(y==='seek'||y==='reset')t.revision=(t.revision||0)+1
   a.autoStart=false
   return this.transport()
  }else if(y==='words'){t.lrc=cut(z.lrc,30000);t.reading=cut(z.reading,30000)}
  else if(y==='key')t.key=Math.max(-12,Math.min(12,+z||0))
  else if(y==='film')t.biliMV=bv(z)
  else if(y==='length')t.duration=dur(z)
  else return
  this.sync()
 }
}
