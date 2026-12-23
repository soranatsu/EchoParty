const fs=require('fs'),path=require('path'),os=require('os'),{spawn}=require('child_process')
function runtimeRoot(){
 if(process.env.ECHO_RVC)return path.resolve(process.env.ECHO_RVC)
 const locations=[path.join(process.env.ECHO_DATA||'data','rvc-path')]
 if(process.env.LOCALAPPDATA)locations.push(path.join(process.env.LOCALAPPDATA,'EchoParty','rvc-path'))
 for(const location of locations)try{
  const saved=fs.readFileSync(location,'utf8').trim()
  if(path.isAbsolute(saved)&&fs.existsSync(path.join(saved,'runtime','python.exe')))return saved
 }catch{}
 return path.join(process.cwd(),'rvc')
}
const root=runtimeRoot()
const exe=path.join(root,'runtime','python.exe')
module.exports=({app,io,rooms,tracks,user,remote,audioDir,key})=>{
 const enabled=!!(!process.env.TESTING||process.env.ECHO_TEST_STEMS)&&[exe,'ffmpeg.exe','assets/rmvpe/rmvpe.pt','assets/uvr5_weights/HP5_only_main_vocal.pth'].every(f=>fs.existsSync(path.resolve(root,f)))
 const dirs=new Set(),jobs=new Map(),receiving=new Set()
 let main=null,background=null
 const spareCPU=()=>os.availableParallelism()>=8&&os.freemem()>3*1024**3
 const present=(a,song)=>rooms.get(a.code)===a&&a.queue.includes(song)
 const eligible=x=>!x.loading&&!x.demo&&!x.bv&&!x.back&&x.duration<=3600
 function cleanup(dir){
  if(!dirs.has(dir))return
  fs.rm(dir,{recursive:true,force:true,maxRetries:5},err=>{if(!err)dirs.delete(dir)})
 }
 process.once('exit',()=>{
  for(const j of jobs.values())j.proc?.kill()
  for(const dir of dirs)try{fs.rmSync(dir,{recursive:true,force:true})}catch{}
 })
 function publish(a,song){
  io.to(a.code).emit('stems',song.uid,song.percent,song.notes,song.back,song.lane)
 }
 function update(job,pct,lane,full=true){
  job.percent=pct;job.lane=lane
  for(const song of job.songs){
   song.lane=lane;song.percent=pct
   if(!song.suppliedGuide&&job.notes?.length){song.notes=job.notes;delete song.estimatedGuide}
   if(full)publish(job.room,song)
   else io.to(job.room.code).volatile.emit('stemProgress',song.uid,pct,lane)
  }
 }
 function finish(a,song,id,file){
  file.at=Date.now()
  song.back=id;song.percent=100;song.lane='done'
  if(!song.suppliedGuide&&file.guide?.length){song.notes=file.guide;delete song.estimatedGuide}
  publish(a,song)
 }
 function rank(job){
  return job.room.queue.findIndex(x=>job.songs.has(x))
 }
 function first(job){
  return job.room.queue.slice(0,rank(job)).every(x=>!x.loading&&(!eligible(x)||x.percent<0))
 }
 function priority(proc,value){
  if(proc?.pid)try{os.setPriority(proc.pid,value)}catch{}
 }
 // Only one worker may touch CUDA. The second uses a small CPU pool until promoted.
 function pump(){
  for(const [id,j] of jobs){
   for(const song of j.songs)if(!present(j.room,song))j.songs.delete(song)
   if(!j.songs.size){
    if(j.proc){j.stopped=true;j.proc.kill()}
    else{jobs.delete(id);cleanup(j.dir)}
   }
  }
  const order=[...jobs.values()].filter(j=>!j.stopped)
   .sort((x,y)=>Number(first(y))-Number(first(x))||rank(x)-rank(y)||x.created-y.created)
  if(!main){
   const lead=order.find(j=>first(j))
   if(lead&&lead===background){
    try{fs.writeFileSync(path.join(lead.dir,'promote'),'1')}catch{return}
    background=null;main=lead;priority(lead.proc,os.constants.priority.PRIORITY_NORMAL)
    update(lead,lead.percent,'main')
   }else if(lead&&!lead.proc)start(lead,false)
  }
  if(!background&&spareCPU()&&(main?main.ready:order.some(j=>Date.now()-j.created>1200))){
   const next=order.find(j=>!j.proc&&!j.stopped&&!j.retried)
   if(next)start(next,true)
  }
 }
 function start(j,secondary){
  if(secondary)background=j;else main=j
  update(j,Math.max(1,j.percent),secondary?'cpu':'main')
  j.failure=null
  run(j,secondary).catch(error=>{
   if(!j.stopped&&j.failure==='gpu'&&!j.cpuRetry){
    j.cpuRetry=true;j.retried=true;j.ready=false;j.proc=null
    update(j,1,'queued')
    return
   }
   if(!j.stopped&&secondary&&!j.retried){
    // A failed speculative CPU pass may retry in the primary worker.
    j.retried=true;j.proc=null;j.ready=false
    update(j,1,'queued')
   }else if(!j.stopped){
    const reason=['ENOSPC','EDQUOT'].includes(error.code)?'disk':j.failure||'failed'
    update(j,-1,reason)
   }
  }).finally(()=>{
   if(main===j)main=null
   if(background===j)background=null
   if(j.proc||j.stopped||j.lane!=='queued'){jobs.delete(j.id);cleanup(j.dir)}
   pump()
  })
 }
 async function run(j,secondary){
  const env={...process.env}
  if(j.cpuRetry)env.CUDA_VISIBLE_DEVICES='-1'
  if(secondary)Object.assign(env,{OMP_NUM_THREADS:'2',MKL_NUM_THREADS:'2',OPENBLAS_NUM_THREADS:'2',NUMBA_NUM_THREADS:'2',NUMEXPR_NUM_THREADS:'2'})
  const proc=j.proc=spawn(exe,['-u',path.join(__dirname,'vocals.py'),j.dir,secondary?'cpu':'main'],{cwd:root,windowsHide:true,env,timeout:1200000})
  if(secondary)priority(proc,os.constants.priority.PRIORITY_BELOW_NORMAL)
  proc.stdin.end()
  if(process.env.TESTING&&process.env.ECHO_STEM_DEBUG)proc.stderr.pipe(process.stderr,{end:false})
  proc.stderr.on('data',chunk=>{
   // Only retain a category. Never log media paths or stderr.
   const message=chunk.toString()
   if(/no space left|disk full|errno 28/i.test(message))j.failure='disk'
   else if(/cuda error|cuda out of memory|cudnn_status|cublas_status|CUDA-capable device/i.test(message))j.failure='gpu'
   else if(!j.failure&&/invalid data found|matches no streams|moov atom not found|error opening input/i.test(message))j.failure='decode'
   else if(!j.failure&&/ModuleNotFoundError|ImportError|No such file or directory/i.test(message))j.failure='model'
  })
  require('readline').createInterface({input:proc.stdout}).on('line',line=>{
   if(j.stopped)return
   if(line.startsWith('PCT ')){
    const next=Number(line.slice(4))
    if(next>j.percent&&next<100)update(j,next,j.lane,false)
    if(next>=4&&!j.ready){j.ready=true;pump()}
    return
   }
   if(!line.startsWith('ECHO '))return
   try{
    const [p,notes]=JSON.parse(line.slice(5))
    j.notes=notes.slice(0,20000)
    update(j,Math.min(p,99),j.lane)
   }catch{}
  })
  await new Promise((res,rej)=>{proc.once('error',rej);proc.once('close',n=>n===0?res():rej(Error('separator')))})
  if(j.stopped||![...j.songs].some(x=>present(j.room,x)))return
  const id=key(),file=path.join(audioDir,id)
  fs.copyFileSync(path.join(j.dir,'back.mp3'),file,fs.constants.COPYFILE_EXCL)
  const entry={path:file,size:fs.statSync(file).size,room:j.room.code,stamp:j.stamp,guide:j.notes||[],user:[...j.songs][0].by,mimetype:'audio/mpeg',at:Date.now()}
  tracks.set(id,entry)
  if(process.env.TESTING)process.once('exit',()=>{if(fs.existsSync(file))fs.unlinkSync(file)})
  for(const song of j.songs)if(present(j.room,song))finish(j.room,song,id,entry)
 }
 if(enabled)setInterval(()=>{if(jobs.size)pump()},750).unref()
 app.post('/separate/:room/:uid',async(q,r)=>{
  const a=rooms.get(q.params.room),song=a?.queue.find(x=>x.uid===q.params.uid)
  if(!remote.local(q)||q.headers.origin!=='http://'+q.headers.host||q.headers['x-echo']!=='host'||!user(q)||!song||a.people[0]!==user(q)||!eligible(song))return r.sendStatus(403)
  if(!enabled)return r.sendStatus(501)
  if(song.percent>0||receiving.has(song.uid))return r.sendStatus(202)
  if(!a.queue.filter(x=>eligible(x)&&(!(x.percent<0)||x===song)).slice(0,3).includes(song)||jobs.size+receiving.size>=7)return r.sendStatus(409)
  // Only ever resolve the current queue entry, never accept a caller-provided path or file ID.
  const stored=q.headers['x-echo-source']==='stored'
  const source=stored&&song.file&&tracks.get(song.file)
  if(stored&&(!source||+q.headers['content-length']>0))return r.sendStatus(400)
  const size=stored?source.size:Number(q.headers['content-length'])
  if(!size||size>300000000)return r.sendStatus(413)
  const dir=fs.mkdtempSync(path.join(path.resolve(audioDir),'EchoParty-stems-'))
  dirs.add(dir);receiving.add(song.uid)
  let retained=false
  try{
   const digest=require('crypto').createHash('sha256')
   const input=source?fs.createReadStream(source.path):q
   input.on('data',chunk=>digest.update(chunk))
   await require('stream/promises').pipeline(input,fs.createWriteStream(path.join(dir,'input'),{flags:'wx'}))
   if(!present(a,song))return r.sendStatus(410)
   const stamp=digest.digest('hex'),id=a.code+':'+stamp
   const hit=[...tracks].find(([_,f])=>f.room===a.code&&f.stamp===stamp&&fs.existsSync(f.path))
   if(hit){finish(a,song,...hit);return r.sendStatus(200)}
   let j=jobs.get(id)
   if(j?.stopped)return r.sendStatus(409)
   if(!j){
    j={id,room:a,songs:new Set(),dir,stamp,created:Date.now(),lane:'queued',percent:1}
    jobs.set(id,j);retained=true
   }
   j.songs.add(song)
   update(j,j.percent,j.lane);pump()
   r.sendStatus(202)
  }catch{if(!q.aborted&&!r.headersSent)r.sendStatus(500)}
  finally{receiving.delete(song.uid);if(!retained)cleanup(dir)}
 })
 return enabled
}
