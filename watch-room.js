const {forwardVoice}=require('./relay-flow')
// The server holds the shared clock. The selected local file stays in the host tab.
const {metadata,validBv}=require('./watch-catalog')
module.exports=function watchRoom({app,io,rooms,user,remote,members,key,cut,sync,position}){
 const readSize=384*1024
 const member=(room,name)=>members.get(room.code+name)?.s
 app.all('/screen/:room/:uid',async(q,r)=>{
  if(!['GET','HEAD'].includes(q.method))return r.sendStatus(405)
  const a=rooms.get(q.params.room),name=user(q),film=a?.film
  if(!name||a?.mode!=='watch'||film?.uid!==q.params.uid||!film.size||!a.people.includes(name)||
     (remote.external(q)&&a.code!==remote.room(q)))return r.sendStatus(404)
  const owner=member(a,a.owner),viewer=member(a,name)
  if(!owner||!viewer||!a.available)return r.sendStatus(503)
  const size=film.size,range=q.range(size)
  r.set({'Cache-Control':'private, no-store, no-transform','Accept-Ranges':'bytes','Content-Type':film.type,'Cross-Origin-Resource-Policy':'same-origin'})
  if(q.headers.range&&(!Array.isArray(range)||range.type!=='bytes'||range.length!==1)){
   r.set('Content-Range','bytes */'+size);return r.status(416).end()
  }
  let {start,end}=range?.[0]||{start:0,end:size-1}
  if(range)r.status(206).set('Content-Range','bytes '+start+'-'+end+'/'+size)
  r.set('Content-Length',String(end-start+1))
  if(q.method==='HEAD')return r.end()
  try{
   while(start<=end&&!r.destroyed){
    if(a.mode!=='watch'||film!==a.film||owner!==member(a,a.owner)||viewer!==member(a,name)||!remote.permitted(q))return r.destroy()
    const amount=Math.min(readSize,end-start+1)
    const data=await owner.timeout(14000).emitWithAck('screenRead',film.uid,start,amount)
    if(r.destroyed||a.mode!=='watch'||film!==a.film||viewer!==member(a,name)||!remote.permitted(q)||!Buffer.isBuffer(data)||data.length!==amount)return r.destroy()
    start+=amount
    if(!r.write(data))await new Promise(resolve=>{
     function done(){r.off('close',done);r.off('drain',done);resolve()}
     r.once('close',done);r.once('drain',done)
    })
   }
   r.end()
  }catch{r.destroy()}
 })
 return function listen(s,name,room){
  const current=()=>{const a=room();return a?.mode==='watch'&&member(a,name)===s?a:null}
  function stamp(a){
   a.revision=(a.revision||0)+1
   sync(a)
  }
  function pause(a,at){a.offset=Math.max(0,Math.min(a.film?.duration||86400,at));a.start=0}
  s.on('screenPing',cb=>{if(current()&&typeof cb==='function')cb(Date.now())})
  function newFilm(data){
   if(!data||typeof data!=='object')return null
   const film={uid:key(),by:name,title:cut(data.title,160),duration:Number.isFinite(data.duration)?Math.min(86400,Math.max(0,data.duration)):0}
   if(data.kind==='file'&&Number.isSafeInteger(data.size)&&data.size>0&&film.duration&&['video/mp4','video/webm','video/ogg','video/quicktime','video/x-matroska'].includes(data.type)){
    return {...film,type:data.type,size:data.size,fingerprint:typeof data.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(data.fingerprint)?data.fingerprint:undefined}
   }
   if(data.kind==='bili'&&validBv(data.bv))return {...film,...metadata(data),bv:data.bv,part:Math.max(1,Math.min(9999,Math.trunc(Number(data.part)||1)))}
   return null
  }
  function load(a,film,play){
   a.film=film;a.available=true;a.offset=0;a.start=play&&film?Date.now():0
   stamp(a)
  }
  // The host alone can replace a film directly or serve a local file.
  s.on('screenSet',(data,cb)=>{
   const a=current()
   if(typeof cb!=='function')return
   if(!a||a.owner!==name||!data)return cb(false)
   const film=newFilm(data)
   if(!film&&data.kind!=='clear')return cb(false)
   if(film?.bv&&a.privateLine&&!a.privateLine.owner){app.locals.privateRooms.pick(a,film);return cb(true)}
   if(!film)a.upNext=[]
   if(film?.bv)a.upNext=a.upNext.filter(x=>x.bv!==film.bv||x.part!==film.part)
   cb(film?.uid||true)
   load(a,film,data.playNow===true)
  })
  // Resolve against the current BV on the host. Reject stale clicks after a switch or lock.
  s.on('screenPart',async(uid,index,series,cb)=>{
   if(typeof cb!=='function')return
   const a=current(),f=a?.film
   const allowed=()=>a&&a===current()&&a.film===f&&f?.uid===uid&&f.bv&&(!a.locked||a.owner===name)
   if(!allowed()||!Number.isInteger(index)||index<1||index>9999)return cb(false)
   const info=await app.locals.videoInfo(f.bv).catch(()=>null)
   if(!allowed()||!info?.parts[index-1])return cb(false)
   const pick=p=>newFilm({kind:'bili',bv:f.bv,...metadata(info),part:p.part,duration:p.duration,title:info.baseTitle+' · P'+p.part+' '+p.name})
   if(series===true){
    const add=[]
    for(const p of info.parts.slice(index-1)){
     if(a.upNext.length+add.length>=29)break
     if(p.part!==f.part&&!a.upNext.some(x=>x.bv===f.bv&&x.part===p.part))add.push(pick(p))
    }
    a.upNext.push(...add)
    if(add.length)sync(a)
    return cb(add.length)
   }
   if(index!==f.part){
    a.upNext=a.upNext.filter(x=>x.bv!==f.bv||x.part!==index)
    load(a,pick(info.parts[index-1]),!!a.start)
   }
   cb(true)
  })
  s.on('screenAdd',(data,cb)=>{
   const a=current()
   if(typeof cb!=='function')return
   if(!a||a.locked&&a.owner!==name)return cb('locked')
   const film=newFilm(data)
   if(!film?.bv)return cb('invalid')
   if(a.privateLine&&!a.privateLine.owner){app.locals.privateRooms.pick(a,film);return cb('queued')}
   if([a.film,...a.upNext].some(x=>x?.bv===film.bv&&x.part===film.part))return cb('duplicate')
   if(a.upNext.length>=29)return cb('full')
   if(!a.film){load(a,film,false);return cb('ready')}
   a.upNext.push(film);sync(a);cb('queued')
  })
  s.on('screenDrop',uid=>{
   const a=current()
   if(!a||a.locked&&a.owner!==name)return
   const i=a.upNext.findIndex(x=>x.uid===uid)
   if(i<0||a.owner!==name&&a.upNext[i].by!==name)return
   a.upNext.splice(i,1);sync(a)
  })
  s.on('screenNext',(uid,nextId)=>{
   const a=current()
   if(!a||a.film?.uid!==uid||a.locked&&a.owner!==name)return
   const i=a.upNext.findIndex(x=>x.uid===nextId)
   if(i<0)return
   load(a,a.upNext.splice(i,1)[0],true)
  })
  s.on('screenReady',(uid,ok)=>{
   const a=current()
   if(!a||a.owner!==name||!a.film?.size||uid!==a.film.uid||a.available===!!ok)return
   a.available=!!ok
   if(!a.available)pause(a,position(a))
   stamp(a)
  })
  s.on('screenLock',value=>{
   const a=current();if(!a||a.owner!==name)return
   if(a.privateLine?.owner===false)return
  a.locked=!!value;sync(a)
  })
  s.on('screenControl',(uid,op,seconds)=>{
   const a=current(),film=a?.film
   if(!film||uid!==film.uid||!a.available||(a.locked&&(a.owner!==name||a.privateLine?.owner===false)))return
   if(op==='play'&&!a.start){
    if(film.duration&&a.offset>=film.duration-.08)a.offset=0
    a.start=Date.now()
   }else if(op==='pause'&&a.start)pause(a,Number.isFinite(seconds)?seconds:position(a))
   else if(op==='seek'&&Number.isFinite(seconds)){
    const running=!!a.start
    pause(a,seconds)
    if(running&&(!film.duration||a.offset<film.duration))a.start=Date.now()
   }else if(op==='end'&&a.owner===name&&a.start){
    if(a.upNext.length)return load(a,a.upNext.shift(),true)
    pause(a,film.duration||position(a))
   }
   else return
   a.changedBy=name;stamp(a)
  })
  s.on('screenDuration',(uid,length)=>{
   const a=current()
   if(a?.owner!==name||!a?.film?.bv||a.film.uid!==uid||!Number.isFinite(length)||length<=0||length>86400)return
   if(Math.abs(length-a.film.duration)>.25){a.film.duration=length;sync(a)}
  })
  s.on('screenClock',(uid,revision,seconds,stamp)=>{
   const a=current()
   if(!a?.start||a.owner!==name||uid!==a.film?.uid||revision!==a.revision||!Number.isFinite(seconds)||seconds<0||seconds>(a.film.duration||86400)+1)return
   const now=Date.now()
   a.offset=seconds;a.start=Number.isFinite(stamp)&&stamp<=now&&stamp>now-1500?stamp:now
   s.to(a.code).volatile.emit('screenClock',uid,revision,seconds,a.start)
  })
  s.on('screenMic',on=>{
   const a=current()
   if(!a||a.choir.includes(name)===!!on)return
   a.choir=a.choir.filter(n=>n!==name)
   if(on)a.choir.push(name)
   sync(a)
  })
  s.on('screenVoice',(buf,sent,ts)=>{
   const a=current()
   if(!a?.choir.includes(name)||!Buffer.isBuffer(buf)||buf.length<4||buf.length>4096||buf.length%2)return
   for(const who of a.people)if(who!==name&&!(Array.isArray(sent)&&sent.includes(who)))forwardVoice(member(a,who),'screenVoice',name,buf,Number.isFinite(ts)?ts:null)
  })
  s.on('disconnect',()=>{
   const a=current();if(!a)return
   a.choir=a.choir.filter(n=>n!==name)
   if(a.owner===name&&a.film?.size){pause(a,position(a));a.available=false;a.revision++}
   sync(a)
  })
 }
}
