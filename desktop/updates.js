const {Readable}=require('node:stream')
const {pipeline}=require('node:stream/promises')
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
 return {current,version,name,size:asset.size,digest:asset.digest.slice(7),newer:compare(version,current)>0}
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
     const res=await fetch('https://api.github.com/repos/'+repo+'/releases/latest',{signal:AbortSignal.timeout(15000),redirect:'error'})
     if(!res.ok)throw Error()
     latest=release(await res.json());stamp=Date.now()
    }
    return r.json(latest)
   }
   const file=latest
   if(q.params.op!=='download'||!file?.newer||q.body?.name!==file.name)return r.sendStatus(409)
   const ctrl=new AbortController()
   r.on('close',()=>ctrl.abort())
   const res=await fetch('https://github.com/'+repo+'/releases/download/v'+file.version+'/'+file.name,{signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(600000)])})
   if(!res.ok||Number(res.headers.get('content-length'))!==file.size)throw Error()
   r.set({'Content-Length':String(file.size),'Content-Type':'application/octet-stream'})
   await pipeline(Readable.fromWeb(res.body),r)
  }catch{if(!r.headersSent&&!r.destroyed)r.sendStatus(502);else r.destroy()}
 })
}
module.exports=Object.assign(install,{release,compare})
