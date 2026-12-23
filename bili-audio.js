// Public Bilibili player audio only. The host never receives platform cookies or caller-provided URLs.
const fs=require('node:fs'),path=require('node:path'),{pipeline}=require('node:stream/promises')
const api='https://api.bilibili.com/x/'
async function publicAudio(bv,signal){
 async function details(url){
  const res=await fetch(api+url,{signal,redirect:'error'})
  if(!res.ok)throw Error()
  const obj=await res.json()
  if(obj.code!==0||!obj.data)throw Error()
  return obj.data
 }
 const view=await details('web-interface/view?bvid='+bv)
 const part=view.pages?.[0]||view
 if(!Number.isSafeInteger(part.cid)||part.duration>3600||view.rights?.pay||view.rights?.arc_pay||view.is_upower_exclusive)throw Error()
 const data=await details('player/playurl?bvid='+bv+'&cid='+part.cid+'&fnval=16&qn=32&fourk=0')
 const duration=data.timelength/1000
 if(data.is_preview||!(duration>0&&duration<=3600)||Math.abs(duration-part.duration)>3)throw Error()
 const sources=(data.dash?.audio||[]).filter(x=>/^mp4a\./.test(x.codecs)).sort((a,b)=>b.bandwidth-a.bandwidth)
 for(const audio of sources){
  for(const url of [audio.baseUrl,...(audio.backupUrl||[])].slice(0,2)){
   if(!/^https:\/\/[a-z0-9.-]+\.bilivideo\.(?:com|cn)\//i.test(url))continue
   try{
    const stream=await fetch(url,{signal,redirect:'error',headers:{referer:'https://www.bilibili.com/video/'+bv}})
    const size=Number(stream.headers.get('content-length'))
    if(stream.status===200&&size>1024&&size<=128000000&&/^(audio|video)\/mp4|application\/octet-stream/.test(stream.headers.get('content-type')))return {stream,size,duration}
    await stream.body?.cancel()
   }catch{signal.throwIfAborted()}
  }
 }
 throw Error()
}
module.exports=({app,user,rooms,tracks,dir,key,limit})=>{
 const active=new Map()
 app.post('/bili-audio/:bv',limit({windowMs:60000,limit:45}),async(q,r)=>{
  const bv=q.params.bv,name=user(q)
  if(!/^BV[0-9a-zA-Z]{10}$/.test(bv)||q.headers['x-echo']!=='song'||![...rooms.values()].some(a=>a.mode==='ktv'&&a.people.includes(name)))return r.sendStatus(403)
  for(const [file,item] of tracks)if(item.user===name&&item.bv===bv){
   item.at=Date.now();return r.json({file,duration:item.duration})
  }
  if((active.get(name)||0)>=3||tracks.size>=60||[...tracks.values()].reduce((n,x)=>n+(x.size||0),0)>2900000000)return r.sendStatus(429)
  active.set(name,(active.get(name)||0)+1)
  const file=key(),dest=path.join(dir,file),cancel=new AbortController()
  const signal=AbortSignal.any([cancel.signal,AbortSignal.timeout(55000)])
  r.on('close',()=>{if(!r.writableEnded)cancel.abort()})
  let created=false
  try{
   const {stream,duration,size}=await publicAudio(bv,signal)
   const out=fs.createWriteStream(dest,{flags:'wx'})
   out.on('open',()=>{created=true})
   await pipeline(stream.body,out,{signal})
   if(out.bytesWritten!==size)throw Error()
   tracks.set(file,{path:dest,user:name,bv,duration,at:Date.now(),size,mimetype:'audio/mp4'})
   if(process.env.TESTING)process.once('exit',()=>{if(fs.existsSync(dest))fs.unlinkSync(dest)})
   r.json({file,duration})
  }catch{
   if(created)fs.unlink(dest,()=>{})
   if(!r.destroyed)r.sendStatus(404)
  }finally{
   const n=active.get(name)-1
   if(!n)active.delete(name);else active.set(name,n)
  }
 })
}
