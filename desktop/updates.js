const {Readable}=require('node:stream')
const {pipeline}=require('node:stream/promises')
const https=require('node:https')
const agent=new https.Agent({keepAlive:true,proxyEnv:process.env,maxSockets:6})
function get(url,options){
 return new Promise((resolve,reject)=>{
  https.get(url,{...options,agent,headers:{'User-Agent':'EchoParty-updater',...options.headers}},r=>{
   resolve(new Response(Readable.toWeb(r),{status:r.statusCode,headers:r.headers}))
  }).once('error',reject)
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
 const redirect=await get(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),headers:{Accept:'application/octet-stream'}})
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
 let latest,stamp=0
 app.post('/desktop-update/:op',async(q,r)=>{
  if(!remote.local(q)||remote.external(q)||q.headers.origin!=='http://'+q.headers.host||q.headers['x-echo']!=='update')return r.sendStatus(403)
  r.set('Cache-Control','no-store')
  try{
   if(q.params.op==='check'){
    if(!latest||Date.now()-stamp>60000){
     const res=await get('https://api.github.com/repos/'+repo+'/releases/latest',{signal:AbortSignal.timeout(15000),redirect:'error'})
     if(!res.ok)throw Error()
     latest=release(await res.json());stamp=Date.now()
    }
    return r.json(latest)
   }
   const file=latest
   if(q.params.op!=='download'||!file?.newer||q.body?.name!==file.name)return r.sendStatus(409)
   const ctrl=new AbortController()
   r.on('close',()=>ctrl.abort())
   r.set({'Content-Length':String(file.size),'Content-Type':'application/octet-stream'})
   await pipeline(Readable.from(assetStream(file,ctrl.signal),{objectMode:false}),r)
  }catch{if(!r.headersSent&&!r.destroyed)r.sendStatus(502);else r.destroy()}
 })
}
module.exports=Object.assign(install,{release,compare})
