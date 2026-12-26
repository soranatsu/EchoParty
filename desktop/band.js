const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {spawn}=require('node:child_process'),{randomUUID}=require('node:crypto')
module.exports=(app,remote,user)=>{
 let lab=path.join(process.env.LOCALAPPDATA||os.homedir(),'EchoParty','Band')
 let root=process.env.ECHO_RVC
 for(const f of [path.join(process.env.ECHO_DATA||'data','rvc-path'),path.join(lab,'..','rvc-path')]){
  if(root)break
  try{const p=fs.readFileSync(f,'utf8').trim();if(path.isAbsolute(p)&&fs.existsSync(path.join(p,'runtime','python.exe')))root=p}catch{}
 }
 let python=path.join(root||'rvc','runtime','python.exe'),ff=path.join(root||'rvc','ffmpeg.exe')
 const available=()=>[python,ff,path.join(lab,'lib','demucs'),path.join(lab,'models','six.th')].every(f=>fs.existsSync(f))
 const base=process.env.ECHO_BAND_TEST_ROOT&&process.env.TESTING?process.env.ECHO_BAND_TEST_ROOT:path.join(lab,'cpu-v1')
 const boot=path.join(__dirname,'band-runtime','python.exe')
 let installer=null,progress=0,issue=''
 function activate(){
  const id=fs.readFileSync(path.join(base,'active'),'utf8').trim()
  if(!/^build-[0-9a-f]{32}$/.test(id))throw Error()
  const folder=path.join(base,id)
  if(!fs.existsSync(path.join(folder,'ready')))throw Error()
  lab=folder;python=path.join(lab,'python.exe');ff=path.join(lab,'ffmpeg.exe')
 }
 if(process.env.TESTING&&process.env.ECHO_BAND_TEST_ROOT)python=''
 if(!available())try{activate()}catch{}
 const jobs=new Map()
 const clean=j=>{
  if(!jobs.delete(j.id))return
  j.child?.kill()
  fs.rm(j.dir,{recursive:true,force:true,maxRetries:6,retryDelay:300},()=>{})
 }
 const stale=setInterval(()=>{for(const j of jobs.values())if(Date.now()-j.touch>3600000)clean(j)},60000);stale.unref()
 process.once('exit',()=>{for(const j of jobs.values()){j.child?.kill();try{fs.rmSync(j.dir,{recursive:true,force:true})}catch{}}})
 app.use('/band',(q,r,next)=>{
  r.set('Cache-Control','private,no-store')
  if(!remote.local(q)||remote.external(q)||!user(q)||q.headers['x-echo-band']!=='1'||(q.headers.origin&&q.headers.origin!=='http://'+q.headers.host))return r.sendStatus(403)
  next()
 })
 app.get('/band/status',(q,r)=>r.json({supported:fs.existsSync(boot),available:available(),installing:!!installer,progress,issue}))
 app.post('/band/install',(q,r)=>{
  if(available()||installer)return r.sendStatus(202)
  if(!fs.existsSync(boot))return r.sendStatus(503)
  progress=0;issue=''
  const p=installer=spawn(boot,['-u',path.join(__dirname,'install_band.py'),base],{windowsHide:true,stdio:['ignore','pipe','ignore']})
  require('readline').createInterface({input:p.stdout}).on('line',s=>{if(/^\d+$/.test(s))progress=+s})
  p.on('error',()=>{issue='无法启动安装器'})
  p.on('close',code=>{
   installer=null
   try{if(code!==0)throw Error();activate()}catch{issue='下载、校验或运行测试失败，可重试并复用已下载的包'}
  })
  r.sendStatus(202)
 })
 app.get('/band/cache/:bv',(q,r)=>{
  const file=app.locals.bandAudio?.(user(q),q.params.bv,q.query.cid)
  if(!file)return r.sendStatus(404)
  r.sendFile(file,{cacheControl:false})
 })
 const upload=require('multer')({storage:require('multer').diskStorage({destination:(q,f,cb)=>cb(null,q.job.dir),filename:(q,f,cb)=>cb(null,'input')}),limits:{files:1,fields:3,fieldSize:16,fileSize:300000001}}).single('audio')
 function run(j,exe,args,input){
  return new Promise((ok,fail)=>{
   if(!jobs.has(j.id))return fail()
   let done=false
   const stems=new Map()
   const p=j.child=spawn(exe,args,{windowsHide:true,env:{...process.env,EP_BAND:lab},stdio:[input?'pipe':'ignore','pipe','ignore']})
   if(input){
    p.stdin.on('error',()=>{})
    fs.createReadStream(input).on('error',()=>p.kill()).pipe(p.stdin)
   }
   const timer=setTimeout(()=>p.kill(),1200000)
   require('readline').createInterface({input:p.stdout}).on('line',line=>{
    const route=line.match(/^DEVICE (cpu|cuda) (default|busy|slow|retry)$/)
    if(route){j.engine=route[1];j.reason=route[2]}
    if(line==='LAYERS')j.percent=60
    const m=line.match(/^(\d+) \/ (\d+)$/)
    if(m&&+m[2]>0)j.percent=Math.max(j.percent,5+Math.min(50,Math.floor(50*m[1]/m[2])))
    if(line==='BP_RETRY')j.pitchRetry=true
    const bp=line.match(/^BP (guitar|left|right|bass|harmony|strings|synth) (\d+)$/)
    if(bp&&j.pitchTotal){
     // Workers finish out of order. Retrying a stem must not reset its progress.
     stems.set(bp[1],Math.min(100,Math.max(stems.get(bp[1])||0,+bp[2])))
     const values=[...stems.values()]
     j.pitchDone=values.filter(x=>x===100).length
     j.percent=65+Math.floor(28*values.reduce((sum,x)=>sum+x,0)/(j.pitchTotal*100))
    }
   })
   const end=code=>{if(done)return;done=true;clearTimeout(timer);j.child=null;code===0?ok():fail()}
   p.on('error',()=>end(1));p.on('close',end)
  })
 }
 app.post('/band/start',(q,r)=>{
  if(!available())return r.sendStatus(503)
  if([...jobs.values()].some(j=>j.child||j.percent<100&&!j.error)||jobs.size>=3)return r.sendStatus(409)
  const j=q.job={id:randomUUID(),owner:user(q),dir:fs.mkdtempSync(path.join(os.tmpdir(),'EchoBand-')),touch:Date.now(),percent:0}
  jobs.set(j.id,j)
  q.once('aborted',()=>clean(j))
  upload(q,r,async err=>{
   if(!jobs.has(j.id))return
   if(err||!q.file){clean(j);return r.sendStatus(400)}
   r.once('close',()=>{if(!r.writableFinished)clean(j)})
   r.json({id:j.id})
   const mix=path.join(j.dir,'mix.wav')
   try{
    const fd=fs.openSync(q.file.path,'r'),head=Buffer.alloc(16)
    try{fs.readSync(fd,head,0,16,0)}finally{fs.closeSync(fd)}
    const mp4=head.toString('ascii',4,8)==='ftyp'
    const source=mp4?['-protocol_whitelist','file','-f','mov','-enable_drefs','0','-use_absolute_path','0','-i',q.file.path]:['-protocol_whitelist','pipe','-i','pipe:0']
    await run(j,ff,['-nostdin','-loglevel','error',...source,'-vn','-t','601','-ar','44100','-ac','2',mix],mp4?null:q.file.path)
    if(fs.statSync(mix).size>600*176400+4096){j.error='仅支持 10 分钟以内的音频';return}
    j.percent=5
    const out=path.join(j.dir,'out')
    const stage=pass=>run(j,python,['-u',path.join(__dirname,'instrument_lab.py'),'--six',...(q.body?.guitarCount==='7'?['--seven']:[]),...(q.body?.bassCount==='5'?['--five']:[]),...(q.body?.guitars==='roles'?['--roles']:[]),'--pass-name',pass,mix,out])
    await stage('separate')
    j.percent=65
    j.pitchDone=0
    j.pitchTotal=4+['harmony','strings','synth'].filter(k=>fs.existsSync(path.join(out,k+'.wav'))).length
    try{await run(j,process.execPath,[path.join(__dirname,'bp','infer.cjs'),out])}
    catch{if(!jobs.has(j.id))return;j.pitchFallback=true}
    j.percent=94
    await stage('score')
    j.levels=JSON.parse(fs.readFileSync(path.join(j.dir,'out','levels.json'),'utf8'))
    j.percent=100
   }catch{j.error=!j.percent?'无法解码，请使用 WAV、MP3、FLAC 或 MP4':j.percent>=94?'乐谱分析失败，请检查可用内存后重试':j.percent>=55?'乐器声部分析失败，请检查可用内存后重试':'六轨分离未完成，请检查模型和可用内存后重试'}
  })
 })
 app.use('/band/:id',(q,r,next)=>{
  const j=jobs.get(q.params.id)
  if(!j||j.owner!==user(q))return r.sendStatus(404)
  j.touch=Date.now();q.job=j;next()
 })
 app.get('/band/:id',(q,r)=>r.json({progress:q.job.percent,error:q.job.error,levels:q.job.levels,engine:q.job.engine,reason:q.job.reason,pitchTotal:q.job.pitchTotal,pitchDone:q.job.pitchDone,pitchRetry:q.job.pitchRetry,pitchFallback:q.job.pitchFallback}))
 app.post('/band/:id/close',(q,r)=>{clean(q.job);r.sendStatus(204)})
 app.get('/band/:id/:file',(q,r)=>{
  if(q.job.percent!==100||!/^(guitar|left|right|bass|drums|other|vocals|piano|harmony|strings|synth|pad)\.(wav|mid|txt|tab\.json)$/.test(q.params.file))return r.sendStatus(404)
  const f=q.params.file
  const file=path.join(q.job.dir,'out',q.job.levels?.extendedMix?({'vocals.wav':'leadvoice.wav','other.wav':'residue.wav'}[f]||f):f)
  if(!fs.existsSync(file))return r.sendStatus(404)
  r.sendFile(file)
 })
}
