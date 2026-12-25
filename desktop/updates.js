const {Readable}=require('node:stream')
const {pipeline}=require('node:stream/promises')
const https=require('node:https')
const agent=new https.Agent({keepAlive:true,proxyEnv:process.env,maxSockets:6})
const direct=new https.Agent({keepAlive:true,maxSockets:6})
async function get(url,options){
 try{
  const result=await send(url,options,agent)
  if(![502,503,504].includes(result.status))return result
  try{
   const retry=await send(url,options,direct)
   await result.body?.cancel()
   return retry
  }catch{return result}
 }catch(error){
  if(options.signal.aborted)throw error
  return send(url,options,direct)
 }
}
function send(url,options,agent){
 return new Promise((resolve,reject)=>{
  https.get(url,{...options,agent,headers:{'User-Agent':'EchoParty-updater',...options.headers}},r=>{
   resolve(new Response(options.method==="HEAD"?(r.resume(),null):Readable.toWeb(r),{status:r.statusCode,headers:r.headers}))
  }).once('error',reject).setTimeout(10500,function(){this.destroy(Error('timeout'))})
 })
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
function rejectStatus(res){
 const rate=res.status===429||res.status===403&&(res.headers.get('x-ratelimit-remaining')==='0'||res.headers.has('retry-after'))
 const retry=Number(res.headers.get('retry-after'))||Number(res.headers.get('x-ratelimit-reset'))-Date.now()/1000
 return Object.assign(Error('release unavailable'),{status:rate?429:res.status===404?422:502,wait:rate?Math.max(60,Math.ceil(retry)||60):20})
}
async function assetURL(tag,name,signal,request){
 const res=await request(site+'download/'+tag+'/'+name,{signal,method:'HEAD'})
 if(![301,302,303,307,308].includes(res.status))throw rejectStatus(res)
 const target=new URL(res.headers.get('location'))
 if(target.protocol!=='https:'||target.port||target.username||target.password||!['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(target.hostname))throw Error('Invalid release URL')
 return target
}
async function discover(request=get,installed=current,platform=process.platform,arch=process.arch){
 const signal=AbortSignal.timeout(35000)
 const head=await request(site+'latest',{signal,method:'HEAD'})
 if(![301,302,307,308].includes(head.status))throw rejectStatus(head)
 const location=head.headers.get('location')||''
 const tag=location.slice((site+'tag/').length)
 if(!location.startsWith(site+'tag/')||!/^v\d+\.\d+\.\d+$/.test(tag))throw Error('Invalid tag')
 const version=tag.slice(1)
 if(compare(version,installed)<=0)return {current:installed,version,newer:false}
 const name='EchoParty-'+tag+'-'+(platform==='darwin'?'macOS-'+arch+'.zip':'win-x64.exe')
 const [manifest,binary]=await Promise.all([assetURL(tag,'SHA256SUMS-'+tag+'.txt',signal,request),assetURL(tag,name,signal,request)])
 const [sums,sizeInfo]=await Promise.all([request(manifest,{signal}),request(binary,{method:'HEAD',signal})])
 if(sums.status!==200||sizeInfo.status!==200){
  await sums.body?.cancel()
  throw rejectStatus(sums.status!==200?sums:sizeInfo)
 }
 if(Number(sums.headers.get('content-length'))>65536){await sums.body.cancel();throw Error('Oversized checksums')}
 const rows=(await sums.text()).split(/\r?\n/).map(line=>line.trim().match(/^([a-f0-9]{64})\s+\*?(\S+)$/i)).filter(m=>m&&m[2]===name)
 const size=Number(sizeInfo.headers.get('content-length'))
 if(rows.length!==1||!Number.isSafeInteger(size)||size<1||size>=600*1024*1024)throw Object.assign(Error('Invalid metadata'),{status:422})
 return {current:installed,version,newer:true,name,size,digest:rows[0][1].toLowerCase()}
}
function cachedCheck(check=discover,now=Date.now){
 let pending,record,until=0,failure
 return async()=>{
  if(now()<until){if(failure)throw failure;return record}
  if(!pending)pending=Promise.resolve().then(()=>check()).then(value=>{
   record=value;until=now()+300000;failure=null;return value
  }).catch(error=>{
   failure=error;until=now()+(error.wait||20)*1000;throw error
  }).finally(()=>{pending=null})
  return pending
 }
}
async function* assetStream(file,signal){
 const target=await assetURL('v'+file.version,file.name,AbortSignal.any([signal,AbortSignal.timeout(25000)]),get)
 const block=4*1024*1024
 async function chunk(start){
  const end=Math.min(start+block,file.size)-1
  for(let retry=0;retry<3&&!signal.aborted;retry++){
   try{
    const res=await get(target,{signal:AbortSignal.any([signal,AbortSignal.timeout(40000)]),redirect:'error',headers:{Range:'bytes='+start+'-'+end}})
    if(res.status!==206||res.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+file.size){
     await res.body?.cancel();if([403,429].includes(res.status))return null;throw Error()
    }
    const bytes=new Uint8Array(await res.arrayBuffer())
    if(bytes.length===end-start+1)return bytes
   }catch{if(!signal.aborted)await new Promise(resolve=>setTimeout(resolve,500*(retry+1)))}
  }
  return null
 }
 const pending=[]
 let start=0
 while(pending.length||start<file.size){
  while(pending.length<3&&start<file.size){pending.push(chunk(start));start+=block}
  const bytes=await pending.shift()
  if(!bytes)throw Error('Incomplete release')
  yield bytes
 }
}
function install(app,remote){
 if(!process.env.ECHO_VIDEO_KEY)return
 const path=process.env.ECHO_STAGE_EXE,fs=require('node:fs')
 const check=cachedCheck()
 let latest,busy=false,verified=''
 async function* save(file,signal){
  const hash=require('node:crypto').createHash('sha256')
  const fd=await fs.promises.open(path,'wx')
  let size=0
  try{
   for await(const chunk of assetStream(file,signal)){
    await fd.writeFile(chunk);hash.update(chunk);size+=chunk.length;yield chunk
   }
   if(size!==file.size||hash.digest('hex')!==file.digest)throw Error('checksum')
   await fd.sync()
   verified=file.digest
  }finally{
   await fd.close()
   if(!verified)await fs.promises.unlink(path).catch(()=>{})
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
   if(q.params.op!=='download')return r.sendStatus(409)
   busy=true
   try{
   if(path&&verified){
    await fs.promises.unlink(path).catch(()=>{})
    verified=''
   }
   const ctrl=new AbortController()
   r.on('close',()=>ctrl.abort())
   r.set({'Content-Length':String(file.size),'Content-Type':'application/octet-stream'})
   await pipeline(Readable.from(path?save(file,ctrl.signal):assetStream(file,ctrl.signal),{objectMode:false}),r)
   }finally{busy=false}
  }catch{if(!r.headersSent&&!r.destroyed)r.sendStatus(502);else r.destroy()}
 })
}
module.exports=Object.assign(install,{release,compare,discover,cachedCheck,assetStream})
