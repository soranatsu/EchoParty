const {Readable}=require('node:stream')
const {pipeline}=require('node:stream/promises')
const https=require('node:https')
const {setTimeout:pause}=require('node:timers/promises')
const routes=[true,false].map(keepAlive=>new https.Agent({keepAlive,proxyEnv:process.env,maxSockets:6}))
// Bound DNS, connect, headers and body together. On a transport failure the
// next attempt gets a fresh socket with the same system proxy settings.
function get(url,{fresh,...options}){
 return new Promise((resolve,reject)=>{
  https.get(url,{...options,agent:routes[+fresh||0],headers:{'User-Agent':'EchoParty-updater',...options.headers}},r=>{
   try{
    resolve(new Response(options.method==='HEAD'?(r.resume(),null):Readable.toWeb(r),{status:r.statusCode,headers:r.headers}))
   }catch(e){r.destroy();reject(e)}
  }).once('error',reject).setTimeout(12500,function(){this.destroy(Error('timeout'))})
 })
}
async function attempt(signal,task,ms=6600){
 for(let i=0;;i++){
  signal.throwIfAborted()
  try{return await task(AbortSignal.any([signal,AbortSignal.timeout(ms)]),i>0)}
  catch(e){
   if(signal.aborted||e.permanent||i>=2)throw e
   await pause([270,740][i],null,{signal})
  }
 }
}
function invalid(message='Invalid metadata'){return Object.assign(Error(message),{status:422,permanent:true})}
function cooldown(headers){
 const raw=headers.get('retry-after')||''
 const seconds=Number(raw)||((Date.parse(raw)||Number(headers.get('x-ratelimit-reset'))*1000)-Date.now())/1000
 return Math.max(1,Math.ceil(seconds)||60)
}
function rejectStatus(res){
 const rate=res.status===429||res.status===403&&(res.headers.get('x-ratelimit-remaining')==='0'||res.headers.has('retry-after'))
 const temporary=[408,500,502,503,504].includes(res.status)
 return Object.assign(Error('Release unavailable'),{status:rate?429:res.status===404?422:502,wait:rate?cooldown(res.headers):20,permanent:!temporary})
}
// Reject oversized bodies even if Content-Length is missing or inaccurate.
async function readLimited(res,limit){
 if(!res.body)throw Error('Missing release data')
 const reader=res.body.getReader(),data=new Uint8Array(limit)
 let n=0
 try{
  if(Number(res.headers.get('content-length'))>limit)throw invalid('Oversized response')
  for(;;){
   const {value,done}=await reader.read()
   if(done)return data.subarray(0,n)
   if(!(value instanceof Uint8Array)||n+value.byteLength>limit)throw invalid('Oversized response')
   data.set(value,n);n+=value.byteLength
  }
 }finally{await reader.cancel().catch(()=>{})}
}
const repo='soranatsu/EchoParty',current=require('../package.json').version
function compare(a,b){
 const x=a.split('.').map(Number),y=b.split('.').map(Number)
 return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]
}
function release(info,platform=process.platform,arch=process.arch){
 if(!/^v\d+\.\d+\.\d+$/.test(info.tag_name)||info.draft||info.prerelease)throw Error()
 const version=info.tag_name.slice(1)
 const suffix=platform==='darwin'?'macOS-'+arch+'.zip':'win-x64.exe'
 const name='EchoParty-v'+version+'-'+suffix
 const asset=info.assets.find(x=>x.name===name&&x.state==='uploaded')
 if(!asset||!/^sha256:[a-f0-9]{64}$/.test(asset.digest)||!(asset.size>0&&asset.size<600*1024*1024))throw Error()
 return {current,version,name,id:asset.id,size:asset.size,digest:asset.digest.slice(7),newer:compare(version,current)>0}
}
const site='https://github.com/'+repo+'/releases/'
function head(url,signal,request,redirect=true){
 return attempt(signal,async(s,fresh)=>{
  const res=await request(url,{signal:s,method:'HEAD',fresh,headers:{'Cache-Control':'no-cache'}})
  if(redirect?![301,302,303,307,308].includes(res.status):res.status!==200)throw rejectStatus(res)
  return res
 })
}
async function assetURL(tag,name,signal,request){
 const res=await head(site+'download/'+tag+'/'+name,signal,request)
 const target=new URL(res.headers.get('location'))
 if(target.protocol!=='https:'||target.port||target.username||target.password||!['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(target.hostname))throw invalid('Invalid release URL')
 return target
}
async function discover(request=get,installed=current,platform=process.platform,arch=process.arch){
 const stop=new AbortController()
 const signal=AbortSignal.any([AbortSignal.timeout(39000),stop.signal])
 try{
  const result=await head(site+'latest',signal,request)
  const location=result.headers.get('location')||''
  const tag=location.slice((site+'tag/').length)
  if(!location.startsWith(site+'tag/')||!/^v\d+\.\d+\.\d+$/.test(tag))throw invalid('Invalid tag')
  const version=tag.slice(1)
  if(compare(version,installed)<=0)return {current:installed,version,newer:false}
  const name='EchoParty-'+tag+'-'+(platform==='darwin'?'macOS-'+arch+'.zip':'win-x64.exe')
  const [rows,sizeInfo]=await Promise.all([
   assetURL(tag,'SHA256SUMS-'+tag+'.txt',signal,request).then(url=>attempt(signal,async(s,fresh)=>{
    const res=await request(url,{signal:s,fresh})
    if(res.status!==200){await res.body?.cancel();throw rejectStatus(res)}
    const bytes=await readLimited(res,65536)
    return new TextDecoder().decode(bytes).split(/\r?\n/).map(line=>line.trim().match(/^([a-f0-9]{64})\s+\*?(\S+)$/i)).filter(m=>m&&m[2]===name)
   })),
   assetURL(tag,name,signal,request).then(url=>head(url,signal,request,false))
  ])
  const size=Number(sizeInfo.headers.get('content-length'))
  if(rows.length!==1||!Number.isSafeInteger(size)||size<1||size>=600*1024*1024)throw invalid()
  return {current:installed,version,newer:true,name,size,digest:rows[0][1].toLowerCase()}
 }finally{stop.abort()}
}
function cachedCheck(check=discover,now=Date.now){
 let pending,record,until=0,failure
 return async()=>{
  if(now()<until){
   if(failure)throw Object.assign(Error(failure.message),{status:failure.status,wait:Math.ceil((until-now())/1000)})
   return record
  }
  if(!pending)pending=Promise.resolve().then(()=>check()).then(value=>{
   record=value;until=now()+300000;failure=null;return value
  }).catch(error=>{
   failure=error;until=now()+(error.wait||20)*1000;throw error
  }).finally(()=>{pending=null})
  return pending
 }
}
async function* assetStream(file,outer,request=get){
 const stop=new AbortController(),signal=AbortSignal.any([stop.signal,outer])
 const block=4*1024*1024
 // Each group of concurrent ranges shares a single short-lived storage URL.
 // An expired asset URL can be renewed once from the same immutable release.
 let target,renewal
 const resolveURL=()=>assetURL('v'+file.version,file.name,signal,request)
 async function chunk(start){
  const end=Math.min(start+block,file.size)-1
  return attempt(signal,async(s,fresh)=>{
   let url=target
   for(;;){
    const res=await request(url,{signal:s,fresh,headers:{Range:'bytes='+start+'-'+end}})
    if(res.status!==206){
     const error=rejectStatus(res)
     await res.body?.cancel()
     if(res.status!==403||error.status===429||url!==first)throw error
     renewal??=resolveURL()
     const next=await renewal
     if(next.href===url.href)throw error
     url=target=next
     continue
    }
    if(res.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+file.size){
     await res.body?.cancel();throw invalid('Invalid download range')
    }
    const bytes=await readLimited(res,end-start+1)
    if(bytes.length!==end-start+1)throw Error('Incomplete range')
    return bytes
   }
  },40000)
 }
 let first,start=0,failure
 const pending=[]
 try{
  target=first=await resolveURL()
  while(pending.length||start<file.size){
   while(!failure&&pending.length<3&&start<file.size){
    pending.push(chunk(start).catch(e=>{failure??=e;stop.abort()}))
    start+=block
   }
   const bytes=await pending.shift()
   if(failure)throw failure
   signal.throwIfAborted()
   yield bytes
  }
 }finally{stop.abort()}
}
function install(app,remote,{lookup=discover,transfer=assetStream}={}){
 if(!process.env.ECHO_VIDEO_KEY)return
 const path=process.env.ECHO_STAGE_EXE,fs=require('node:fs')
 const check=cachedCheck(lookup)
 let latest,busy=false,verified=''
 async function* save(file,signal){
  const hash=require('node:crypto').createHash('sha256')
  const fd=await fs.promises.open(path,'wx')
  let size=0
  try{
   for await(const chunk of transfer(file,signal)){
    signal.throwIfAborted()
    await fd.writeFile(chunk);hash.update(chunk);size+=chunk.length;yield chunk
   }
   if(size!==file.size||hash.digest('hex')!==file.digest)throw Object.assign(Error('checksum'),{status:422})
   await fd.sync()
   await fd.close()
   signal.throwIfAborted()
   verified=file.digest
  }finally{
   if(!verified){
    await fd.close().catch(()=>{})
    await fs.promises.unlink(path).catch(()=>{})
   }
  }
 }
 app.post('/desktop-update/:op',async(q,r)=>{
  if(!remote.local(q)||remote.external(q)||q.headers.origin!=='http://'+q.headers.host||q.headers['x-echo']!=='update')return r.sendStatus(403)
  r.set('Cache-Control','no-store')
  try{
   if(q.params.op==='check'){
    try{latest=await check()}catch(e){
     if(e.wait)r.set('Retry-After',String(e.wait))
     return r.sendStatus(e.status||502)
    }
    return r.json({...latest,stage:!!path,ready:!!path&&latest.newer&&verified===latest.digest})
   }
   const file=latest
   if(!file?.newer||q.body?.name!==file.name||busy)return r.sendStatus(409)
   if(q.params.op==='install'&&path&&verified===file.digest){
    console.log('INSTALL '+verified)
    return r.sendStatus(202)
   }
   const staging=q.params.op==='prepare'&&path
   if(!staging&&q.params.op!=='download')return r.sendStatus(409)
   busy=true
   try{
   const ctrl=new AbortController()
   r.on('close',()=>ctrl.abort())
   if(path&&verified){
    if(staging&&verified===file.digest)return r.json({ready:true,digest:verified})
    await fs.promises.unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e})
    verified=''
   }
   if(staging){
    // Windows stages and hashes the file locally. The WebView only needs
    // progress events and an explicit receipt once the closed file is verified.
    r.set({'Content-Type':'application/x-ndjson','Cache-Control':'no-store, no-transform'})
    const report=value=>r.write(JSON.stringify(value)+'\n')
    let received=0
    try{
     for await(const chunk of save(file,ctrl.signal)){
      received+=chunk.length
      report({received})
     }
     report({ready:true,digest:verified})
    }catch(e){
     if(ctrl.signal.aborted||r.destroyed)return
     const status=['EPERM','ENOSPC','EROFS','EACCES'].includes(e.code)?507:e.status||502
     report({error:status,wait:e.wait})
    }
    return r.end()
   }
   r.set({'Content-Length':String(file.size),'Content-Type':'application/octet-stream'})
   await pipeline(Readable.from(path?save(file,ctrl.signal):transfer(file,ctrl.signal),{objectMode:false}),r)
   }finally{busy=false}
  }catch{if(!r.headersSent&&!r.destroyed)r.sendStatus(502);else r.destroy()}
 })
}
module.exports=Object.assign(install,{release,compare,discover,cachedCheck,assetStream})
