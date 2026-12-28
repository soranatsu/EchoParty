// Temporary, device-only DASH tracks. No account cookies, room URLs or filenames from clients.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {pipeline}=require('node:stream/promises')
const {Transform}=require('node:stream')
module.exports=function install(app,remote,user,dataDir){
 const secret=process.env.ECHO_VIDEO_KEY
 if(!secret)return
 const dir=fs.mkdtempSync(path.join(path.resolve(dataDir),'video-session-'))
 const jobs=new Map(),files=new Map(),growing=new Map()
 app.locals.bandAudio=(owner,bv,cid)=>{
  const hits=[...files.values()].filter(j=>j.owner===owner&&j.bv===bv&&j.kind==='audio'&&(!cid||String(j.cid)===cid))
  return new Set(hits.map(j=>j.cid)).size===1?hits.at(-1).dest:undefined
 }
 const limit=10*1024**3
 let reserved=0
 const local=q=>remote.local(q)&&!remote.external(q)&&q.socket.remoteAddress==='127.0.0.1'
 process.once('exit',()=>{
  for(const name of fs.readdirSync(dir))if(/^[a-f0-9]{32}\.mp4$/.test(name)){
   try{fs.unlinkSync(path.join(dir,name))}catch{}
  }
  try{fs.rmdirSync(dir)}catch{}
 })
 app.get('/echo-player',(q,r)=>{
  if(!local(q))return r.sendStatus(403)
  r.set({'X-Frame-Options':'SAMEORIGIN','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; frame-src https://api.bilibili.com; connect-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'"})
  r.type('html').send('<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#100e1b;color:#efeafe;font:16px system-ui}#loading{position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:14px}progress{width:min(310px,65vw);accent-color:#ff5791}button{background:#cd337a;border:0;color:white;border-radius:12px;padding:10px 20px;cursor:pointer}</style><div id="loading"><span>EchoParty · Bilibili</span><progress></progress><small>正在获取可用画质…</small><button hidden>重新下载</button></div>')
 })
 app.get('/echo-media/:id',(q,r)=>{
  const part=growing.get(q.params.id)
  if(part&&local(q)&&part.owner===user(q))return servePartial(part,q,r)
  const file=files.get(q.params.id)
  if(!local(q)||!file||file.owner!==user(q))return r.sendStatus(404)
  r.set('Cache-Control','private, no-store')
  r.sendFile(file.dest,{cacheControl:false})
 })
 // Only bytes already committed to the session file may be returned.
 // A forward seek waits for its exact range instead of returning a short MP4.
 async function servePartial(j,q,r){
  const size=j.size,range=q.headers.range
  const m=range&&/^bytes=(\d*)-(\d*)$/.exec(range)
  const from=m&&!m[1]?Math.max(0,size-Number(m[2])):Number(m?.[1]||0)
  const end=m&&m[1]&&m[2]?Math.min(size-1,Number(m[2])):size-1
  if(range&&(!m||from>end||!Number.isSafeInteger(from))){
   r.set('Content-Range','bytes */'+size);return r.sendStatus(416)
  }
  r.status(range?206:200).set({'Cache-Control':'private, no-store','Accept-Ranges':'bytes',
   'Content-Type':j.kind+'/mp4','Content-Length':String(end-from+1)})
  if(range)r.set('Content-Range','bytes '+from+'-'+end+'/'+size)
  if(q.method==='HEAD')return r.end()
  let fd
  try{
   fd=await fs.promises.open(j.dest,'r')
   for(let at=from;at<=end&&!r.destroyed;){
    if(j.failed||j.ctrl.signal.aborted)throw Error()
    const count=Math.min(256*1024,end-at+1,j.writer.bytesWritten-at)
    if(count<=0){await new Promise(ok=>setTimeout(ok,60));continue}
    const {bytesRead,buffer}=await fd.read(Buffer.allocUnsafe(count),0,count,at)
    if(bytesRead!==count)throw Error()
    if(!r.write(buffer))await new Promise(ok=>{
     function ready(){r.off('drain',ready);r.off('close',ready);ok()}
     r.once('drain',ready);r.once('close',ready)
    })
    at+=count
   }
   if(!r.destroyed)r.end()
  }catch{r.destroy()}finally{await fd?.close().catch(()=>{})}
 }
 function valid(raw){
  try{
   const u=new URL(raw)
   return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&/^[a-z0-9.-]+\.bilivideo\.(com|cn)$/.test(u.hostname)&&/\.(m4s|mp4)$/i.test(u.pathname)
  }catch{return false}
 }
 async function download(j,urls,bv){
  for(const url of urls){
   let total=0,timer
   const stop=new AbortController()
   const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>stop.abort(),20000)}
   const signal=AbortSignal.any([j.ctrl.signal,stop.signal])
   try{
    arm()
    const response=await fetch(url,{redirect:'error',signal,headers:{Referer:'https://www.bilibili.com/video/'+bv}})
    const size=Number(response.headers.get('content-length'))
    if(response.status!==200||!Number.isSafeInteger(size)||size<1024||!/^((video|audio)\/mp4|application\/octet-stream)/i.test(response.headers.get('content-type')||''))throw Error()
    if(size+reserved>limit||fs.statfsSync(dir).bavail*fs.statfsSync(dir).bsize<size+256*1024**2)throw Error('space')
    total=size;reserved+=size
    let loaded=0,last=-1,headBytes=Buffer.alloc(0)
    j.size=size
    const start=Date.now()
    const meter=new Transform({transform(chunk,enc,cb){
     arm();loaded+=chunk.length
     if(loaded>size)return cb(Error())
     if(headBytes.length<12){
      headBytes=Buffer.concat([headBytes,chunk.subarray(0,12-headBytes.length)])
      if(headBytes.length===12&&!['ftyp','styp'].includes(headBytes.toString('ascii',4,8)))return cb(Error())
     }
     const written=j.writer.bytesWritten
     if(!j.stream&&written>=Math.min(size*.5,j.threshold)){
      j.stream='/echo-media/'+j.id;growing.set(j.id,j);last=-1
     }
     const pct=Math.floor(loaded*100/size)
     if(pct!==last){last=pct;j.report({loaded,size,stream:j.stream,speed:Math.round(loaded*1000/Math.max(1,Date.now()-start))})}
     cb(null,chunk)
    }})
    await pipeline(response.body,meter,j.writer=fs.createWriteStream(j.dest,{flags:'wx'}),{signal})
    if(loaded!==size)throw Error()
    const fd=fs.openSync(j.dest,'r'),head=Buffer.alloc(12)
    try{fs.readSync(fd,head)}finally{fs.closeSync(fd)}
    if(!['ftyp','styp'].includes(head.toString('ascii',4,8)))throw Error()
    growing.delete(j.id);files.set(j.id,j)
    return
   }catch(e){
    stop.abort();reserved-=total
    if(j.stream){j.failed=true;growing.delete(j.id)}
    try{fs.unlinkSync(j.dest)}catch{}
    if(j.failed||e.message==='space'||j.ctrl.signal.aborted)throw e
   }finally{clearTimeout(timer)}
  }
  throw Error('download')
 }
 app.post('/echo-cache',(q,r)=>{
  if(!local(q)||q.headers['x-echo-video']!==secret||q.headers.origin!=='http://'+q.headers.host)return r.sendStatus(403)
  const {bv,cid,id,kind,urls}=q.body||{},owner=user(q)
  if(!/^BV[a-zA-Z0-9]{10}$/.test(bv)||!Number.isSafeInteger(cid)||!Number.isInteger(id)||!['video','audio'].includes(kind)||!Array.isArray(urls)||!urls.length||urls.length>3||!urls.every(valid))return r.sendStatus(400)
  const key=JSON.stringify([owner,bv,cid,id,kind,new URL(urls[0]).pathname])
  let j=jobs.get(key)
  if(!j){
   if(jobs.size-files.size>=8)return r.sendStatus(429)
   const token=crypto.randomBytes(16).toString('hex')
   j={owner,bv,cid,kind,threshold:Math.min(6*1024**2,Math.max(96*1024,(Number(q.body.bandwidth)||800000)*3/8)),id:token,ctrl:new AbortController(),dest:path.join(dir,token+'.mp4'),clients:new Set(),
    report(data){this.progress=data;for(const client of this.clients)client.write(JSON.stringify(data)+'\n')}}
   jobs.set(key,j)
   j.done=download(j,urls,bv).then(()=>({src:'/echo-media/'+token}),e=>{
    if(jobs.get(key)===j)jobs.delete(key)
    return {error:e.message==='space'?'space':'download'}
   })
  }
  r.set({'Cache-Control':'no-store','Content-Type':'application/x-ndjson'})
  j.clients.add(r)
  if(j.progress)r.write(JSON.stringify(j.progress)+'\n')
  r.on('close',()=>{
   j.clients.delete(r)
   if(!j.clients.size&&!files.has(j.id)&&jobs.get(key)===j){jobs.delete(key);j.ctrl.abort()}
  })
  j.done.then(data=>{if(!r.destroyed)r.end(JSON.stringify(data)+'\n')})
 })
}
