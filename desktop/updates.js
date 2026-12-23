const {Readable}=require('node:stream')
const {pipeline}=require('node:stream/promises')
const https=require('node:https')
const agent=new https.Agent({keepAlive:true,proxyEnv:process.env,maxSockets:6})
const direct=new https.Agent({keepAlive:true,maxSockets:6})
async function get(url,options){
 try{
  const result=await send(url,options,agent)
  if(![403,429,502,503,504].includes(result.status))return result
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
   resolve(new Response(Readable.toWeb(r),{status:r.statusCode,headers:r.headers}))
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
// Resolve one signed asset URL. Keep at most five chunks in flight, emit in file order.
async function* assetStream(file,signal){
 if(!Number.isSafeInteger(file.id))throw Error()
 const url='https://api.github.com/repos/'+repo+'/releases/assets/'+file.id
 const options={signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),headers:{Accept:'application/octet-stream'}}
 let redirect=await get(url,options).catch(()=>null)
 if(!redirect?.headers.get('location')){
  await redirect?.body?.cancel()
  redirect=await get('https://github.com/'+repo+'/releases/download/v'+file.version+'/'+file.name,{...options,signal:AbortSignal.any([signal,AbortSignal.timeout(25000)])})
 }
 const target=new URL(redirect.headers.get('location'))
 await redirect.body?.cancel()
 if(target.protocol!=='https:'||!['release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(target.hostname))throw Error('Invalid release URL')
 const block=1024*1024
 async function chunk(start){
  const end=Math.min(start+block,file.size)-1
  for(let retry=0;retry<3&&!signal.aborted;retry++){
   try{
    const res=await get(target,{signal:AbortSignal.any([signal,AbortSignal.timeout(40000)]),redirect:'error',headers:{Range:'bytes='+start+'-'+end}})
    if(res.status!==206||res.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+file.size){
     await res.body?.cancel();throw Error()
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
  while(pending.length<5&&start<file.size){pending.push(chunk(start));start+=block}
  const bytes=await pending.shift()
  if(!bytes)throw Error('Incomplete release')
  yield bytes
 }
}
function install(app,remote){
 if(!process.env.ECHO_VIDEO_KEY)return
 const path=process.env.ECHO_STAGE_EXE,fs=require('node:fs')
 let latest,stamp=0,busy=false,verified=''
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
    if(!latest||Date.now()-stamp>60000){
     const res=await get('https://api.github.com/repos/'+repo+'/releases/latest',{signal:AbortSignal.timeout(15000),redirect:'error'})
     if(!res.ok)return r.sendStatus([403,429].includes(res.status)?429:502)
     try{latest=release(await res.json())}catch{return r.sendStatus(422)}
     stamp=Date.now()
    }
    return r.json({...latest,stage:!!path,ready:!!path&&verified===latest.digest})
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
module.exports=Object.assign(install,{release,compare})
