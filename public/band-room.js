;(()=>{
 const engine=window.EchoNotation?Promise.resolve():window.echoNotationLoader??=(async()=>{
  for(const src of ['/vexflow-bravura.js','/notation.js'])await new Promise((ok,no)=>{
   const script=document.createElement('script');script.src=src;script.onload=ok;script.onerror=no;document.head.append(script)
  })
 })()
 engine.catch(()=>{})
 const entry=document.createElement('button')
 entry.id='bandRoom';entry.textContent='乐队练习室'
 $('toWatch').after(entry)
 const css=document.createElement('link');css.rel='stylesheet';css.href='/band-room.css';document.head.append(css)
 const call=async(path,method='GET',body,signal)=>{
  const r=await fetch('/band/'+path,{method,body,signal,headers:{'X-Echo-Band':'1'}})
  if(!r.ok)throw Error(({409:'已有分析任务，请稍候',400:'请选择 300 MB 以内的音频',503:'缺少本机六轨模型',404:'文件暂不可用或没有识别到音符'})[r.status]||'本机练习服务暂不可用')
  return r
 }
 const originalStems={guitar:'吉他',left:'吉他 · 左侧',right:'吉他 · 右侧',bass:'贝斯',piano:'钢琴 / 键盘',drums:'鼓组',vocals:'人声',other:'其他'}
 // Resolve only files already present in this user's local library or cache.
 let background=null
 const configKey=()=>'band-config/'+prefix()
 const folderKey=()=>'band-folder/'+prefix()
 const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 class TrackIssue extends Error{
  constructor(message,choices=[]){super(message);this.choices=choices}
 }
 // Preserve version and arrangement labels while allowing track numbers.
 function filenameKeys(stem){
  const plain=norm(stem),short=norm(stem.replace(/^(?:CD\s*\d{1,2}[- _]+)?(?:\d{1,3}[.、_ -]+|\[\d{1,3}\]\s*)/i,''))
  return new Set([plain,short])
 }
 // Search only names from the connected folder. Opening the picker or searching
 // should not hydrate cloud tracks. Read bytes only for an explicit selection.
 const selectedFiles=new WeakMap(),versions=new Map()
 // Remember explicit disambiguations only for this profile and this session.
 // Never cache a path, file bytes, or a guessed match in persistent settings.
 const versionKey=item=>{
  const k=trackKey(item)
  return /^(net:|bv:)/.test(k)?folderKey()+'|'+k:''
 }
 const hasVersions=()=>[...versions.keys()].some(k=>k.startsWith(folderKey()+'|'))
 function forgetVersions(){
  for(const k of versions.keys())if(k.startsWith(folderKey()+'|'))versions.delete(k)
 }
 async function remembered(item,dir,signal,report){
  const key=versionKey(item),choice=key&&versions.get(key)
  if(!choice)return
  try{
   if(await dir.resolve(choice.handle)){
    const f=await waitSource(choice.handle.getFile(),signal)
    if(f.size===choice.size&&f.lastModified===choice.lastModified&&await checkedAudio(f,item,signal)){
     report('正在取回上次选定的版本…')
     return await readConnectedFile(f,signal,report)
    }
   }
  }catch{signal.throwIfAborted()}
  versions.delete(key)
 }
 async function* folderFiles(dir,signal,report){
  const folders=[dir]
  let visited=0
  for(const folder of folders){
   for await(const handle of folder.values()){
    signal.throwIfAborted()
    if(++visited%500===0)report?.('正在匹配曲库 · 已检查 '+visited+' 项')
    if(handle.kind==='directory'){if(!handle.name.startsWith('.'))folders.push(handle);continue}
    if(!/[.](mp3|flac|wav|m4a|mp4)$/i.test(handle.name))continue
    yield {handle,album:folder===dir?'':folder.name}
   }
  }
 }
 async function connectLibrary(){
  const dir=await window.showDirectoryPicker({mode:'read',id:'echo-band'})
  await library('put',folderKey(),dir)
  forgetVersions()
  return dir
 }
 window.findPracticeFiles=async()=>{
  const input=$('q'),panel=document.createElement('div'),info=document.createElement('div'),list=document.createElement('div')
  const abort=new AbortController(),signal=abort.signal
  const label=document.createElement('small'),connect=document.createElement('button')
  panel.id='bandLibrary';info.className='row';label.className='grow';connect.type='button'
  info.append(label,connect);panel.append(info,list);$('results').before(panel)
  const ready=document.createElement('div')
  ready.id='bandRecent';panel.before(ready)
  // Nothing in this list is sent to the room. Filter existing device
  // assets immediately, independently of either provider's search response.
  function showRecent(){
   const available=new Map()
   for(const [key,row] of [...recent].reverse()){
    if(row.owner===me&&row.meta?.title)available.set(key,row.meta)
   }
   for(const x of [t,...(a?.queue||[]),...(a?.lineup||[])]){
    if(x?.by!==me||!x.title||x.demo||x.duration>600||!trackKey(x))continue
    if(readyMedia.get(x.uid)?.audioBlob||localFiles.get(x.file))available.set(trackKey(x),x)
   }
   const needle=norm(input.value)
   ready.replaceChildren()
   const list=[...available.values()].filter(x=>!needle||norm([x.title,x.artist,x.author,x.id,x.bv,x.biliAudio].join(' ')).includes(needle))
   ready.hidden=!list.length
   if(!list.length)return
   const label=document.createElement('small')
   label.textContent='本机已准备的音轨 · 直接练习'
   ready.append(label)
   for(const item of list.slice(0,needle?5:3)){
    const b=document.createElement('button'),name=document.createElement('strong'),desc=document.createElement('small')
    name.textContent=item.title
    desc.textContent=[item.artist||item.author,item.duration&&Math.floor(item.duration/60)+':'+String(Math.floor(item.duration%60)).padStart(2,'0')].filter(Boolean).join(' · ')
    b.type='button';b.title=[item.title,desc.textContent].filter(Boolean).join(' · ')
    b.onclick=()=>window.openPractice(item)
    b.append(name,desc);ready.append(b)
   }
  }
  showRecent()
  input.addEventListener('input',showRecent,{signal})
  document.addEventListener('practice-ready',showRecent,{signal})
  let dir,index,timer,limit=3
  dialog.addEventListener('close',()=>{abort.abort();clearTimeout(timer);index=null},{once:true})
  const active=()=>!signal.aborted&&panel.isConnected&&dialog.open
  const hint=()=>label.textContent='已连接个人曲库 · 输入歌名、歌手或编号可直接查找'
  const run=async()=>{
   list.replaceChildren()
   const terms=input.value.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
   if(!active()||!connect.hidden||!dir)return
   if(!terms.length){hint();return}
   try{
    if(!index){
     label.textContent='正在读取曲库文件名…'
     index=(async()=>{
      const rows=[]
      for await(const {handle,album} of folderFiles(dir,signal)){
       const title=handle.name.replace(/[.][^.]+$/,'')
       rows.push({handle,title,album,name:norm(title),key:norm(title+' '+album)})
      }
      return rows
     })()
    }
    const q=input.value,files=await index
    if(!active()||q!==input.value)return
    list.replaceChildren()
    const needle=norm(q),matches=files.filter(row=>terms.every(s=>row.key.includes(s)))
    matches.sort((a,b)=>Number(b.name===needle)-Number(a.name===needle)||a.title.localeCompare(b.title))
    label.textContent=matches.length?'个人曲库 · '+matches.length+' 个匹配文件':'个人曲库未找到同名文件 · 可继续搜索网易云或 B 站'
    for(const {handle,title,album} of matches.slice(0,limit)){
     const row=document.createElement('div'),desc=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('small')
     row.className='row';desc.className='grow';name.textContent=title
     meta.textContent=[album,handle.name.split('.').pop().toUpperCase(),'本机 / 同步盘'].filter(Boolean).join(' · ')
     desc.append(name,meta);row.append(desc)
     const item={title}
     selectedFiles.set(item,handle)
     window.addPractice(row,item);list.append(row)
    }
    if(matches.length>limit){
     const more=document.createElement('button')
     more.type='button';more.textContent='显示更多文件'
     more.onclick=()=>{limit+=12;run()}
     list.append(more)
    }
   }catch{
    if(!active())return
    index=null;connect.hidden=false;connect.textContent='重新连接'
    label.textContent='曲库读取中断，请重新连接文件夹'
   }
  }
  input.addEventListener('input',()=>{limit=3;clearTimeout(timer);timer=setTimeout(run,180)},{signal})
  connect.onclick=async()=>{
   connect.disabled=true
   try{
    if(!dir||await dir.requestPermission({mode:'read'})!=='granted')dir=await connectLibrary()
    if(!active())return
    index=null;connect.hidden=true;run()
   }catch(e){if(e.name!=='AbortError')label.textContent='未取得曲库读取权限，可改选音频或 MP4'}
   finally{connect.disabled=false}
  }
  panel.hidden=true
  try{
   dir=await library('get',folderKey())
   if(!active()||!dir&&!window.showDirectoryPicker)return
   connect.hidden=!!dir&&await dir.queryPermission({mode:'read'})==='granted'
   connect.textContent=dir?'授权读取':'连接曲库'
   label.textContent=dir?'需要允许读取已连接的个人曲库':'自动复用 KTV 完整音轨，也可以连接已有下载的文件夹'
   panel.hidden=false
   if(connect.hidden)run()
  }catch{panel.hidden=true}
 }
 async function folderTrack(item,dir,signal,report){
  if(!dir)return
  if(await dir.queryPermission({mode:'read'})!=='granted')throw new TrackIssue('曲库读取权限已过期。点「重新获取」允许本次读取。')
  const bv=item.biliAudio||item.bv,title=norm(item.title),artist=norm(item.artist||item.author)
  const choice=await remembered(item,dir,signal,report)
  if(choice)return choice
  const matches=[],similar=[]
  const terms=typeof songQueries==='function'?songQueries(item).map(norm).filter(x=>x.length>=3):[]
  for await(const {handle,album} of folderFiles(dir,signal,report)){
    const stem=handle.name.replace(/[.][^.]+$/,''),name=norm(stem)
    const tokens=stem.split(/[^a-zA-Z0-9]+/),names=filenameKeys(stem)
    let rank=0
    if(bv&&tokens.some(x=>/^BV[a-z0-9]{10}$/i.test(x))){
     if(!tokens.includes(bv))continue
     // Reject an explicit, different part, even when two parts have equal lengths.
     const part=stem.match(/(?:^|[^a-z0-9])cid[ =:._-]*(\d+)/i)?.[1]||stem.match(/BV[a-z0-9]{10}[-_. ]+(\d+)$/i)?.[1]
     if(part&&String(item.cid||'')!==part)continue
     rank=item.cid&&tokens.includes(String(item.cid))?4:3
    }else if(!bv&&item.id&&/^\d+$/.test(item.id)&&(stem===String(item.id)||new RegExp('^'+item.id+'[ _.-]+').test(stem)&&title&&name.includes(title))){
     rank=4
    }else if(title&&artist&&(names.has(title+artist)||names.has(artist+title)||names.has(title)&&norm(album)===artist)){
     rank=2
    }else if(title&&names.has(title)&&item.duration>0){
     rank=1
    }
    if(rank)matches.push({handle,album,rank})
    else if(similar.length<24&&terms.length&&!tokens.some(x=>/^BV[a-z0-9]{10}$/i.test(x))&&!/^\d{5,}(?:$|[ _.-])/.test(stem)){
     // Never hydrate other arrangements just because a short song name matches.
     const fields=stem.split(/\s+[-–—|]\s+/).map(norm)
     if(terms.some(x=>names.has(x)||fields.includes(x)||artist&&(names.has(x+artist)||names.has(artist+x))))similar.push({handle,album})
    }
  }
  const offer=()=>new TrackIssue('找到歌名相近的文件，请选中对应版本。将核对时长，并在本次使用期间记住你的选择。',similar)
  if(!matches.length){
   if(similar.length)throw offer()
   return
  }
  const ambiguous=choices=>new TrackIssue('曲库有多个匹配版本，选一个开始分轨。本次使用期间会记住你的选择。',choices)
  let checked=0,unreadable=false
  // An old preview named after the provider's numeric id must not hide
  // a complete artist/title match. Stop before reading unrelated versions.
  for(const rank of [4,3,2,1]){
   const list=matches.filter(m=>m.rank===rank)
   if(!list.length)continue
   if(checked+list.length>8||list.length>1&&!item.duration)throw ambiguous(matches.filter(m=>m.rank<=rank))
   const exact=[]
   for(const row of list){
    signal.throwIfAborted();checked++
    report('正在核对版本 · '+row.handle.name)
    let file
    try{file=await waitSource(row.handle.getFile(),signal)}
    catch{signal.throwIfAborted();unreadable=true;continue}
    if(!file.size||file.size>300000000){
     if(matches.length===1)throw new TrackIssue('曲库文件为空或超过 300 MB。')
     continue
    }
    if(item.duration&&!await checkedAudio(file,item,signal))continue
    exact.push({...row,file})
   }
   if(exact.length>1)throw ambiguous(exact)
   if(exact.length)return readConnectedFile(exact[0].file,signal,report)
  }
  if(similar.length)throw offer()
  throw new TrackIssue(unreadable?'无法读取匹配的文件，请检查同步盘连接和曲库权限。':'曲库文件与所选版本时长不符或无法解码，请核对版本或分 P。')
 }
 async function readConnectedFile(f,signal,report){
  if(!f.size||f.size>300000000)throw new TrackIssue('曲库文件为空或超过 300 MB。')
  const parts=[]
  for(let pos=0;pos<f.size;){
   signal.throwIfAborted()
   const buf=await waitSource(f.slice(pos,pos+2097152).arrayBuffer(),signal)
   if(!buf.byteLength)throw new TrackIssue('曲库文件读取中断，请重试。')
   parts.push(buf);pos+=buf.byteLength
   report('正在取回曲库文件',Math.floor(100*pos/f.size))
  }
  signal.throwIfAborted()
  return new File(parts,f.name,{type:f.type||(/\.mp4$/i.test(f.name)?'video/mp4':'')})
 }

 // A KTV job can own an audio file before the room has acknowledged its queue slot.
 // Keep full, device-local blobs only. Never start a second KTV job from the lab.
 const preparing=new Set(),recent=new Map()
 function trackKey(x){
  const bv=x?.biliAudio||x?.bv
  return bv?'bv:'+bv+':'+(x.cid||''):x?.id?'net:'+x.id:x?.uid?'queue:'+x.uid:''
 }
 function sameSource(x,y){
  if(!x||!y)return false
  // A requeue gets a fresh uid, but the recording and part stay the same.
  const key=trackKey(x)
  if(key&&!key.startsWith('queue:'))return key===trackKey(y)
  return !!x.uid&&x.uid===y.uid
 }
 window.trackPracticeSource=(item,task)=>{
  if(!trackKey(item))return
  const finished=task.catch(()=>null)
  const row={item,owner:me}
  row.task=Promise.race([finished,new Promise(resolve=>row.ready=resolve)])
  preparing.add(row)
  finished.then(()=>preparing.delete(row))
 }
 window.rememberPracticeSource=(item,blob)=>{
  const key=trackKey(item)
  if(!key||!(blob instanceof Blob)||!blob.size||blob.size>300000000)return
  recent.delete(key)
  const {uid,id,bv,cid,biliAudio,title,duration,artist,author}=item
  recent.set(key,{owner:me,blob,meta:{uid,id,bv,cid,biliAudio,title,duration,artist,author}})
  for(const job of preparing)if(job.owner===me&&sameSource(item,job.item))job.ready(item)
  let size=0
  for(const [id,row] of [...recent].reverse()){
   size+=row.blob.size
   if(size>300000000||row.owner!==me)recent.delete(id)
  }
  while(recent.size>5)recent.delete(recent.keys().next().value)
  document.dispatchEvent(new Event('practice-ready'))
 }
 function waitSource(task,signal){
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
   const cancel=()=>reject(signal.reason)
   signal.addEventListener('abort',cancel,{once:true})
   Promise.resolve(task).then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel))
  })
 }
 async function checkedAudio(blob,item,signal){
  if(!(blob instanceof Blob)||!blob.size||blob.size>300000000)return
  if(item.duration>0){
   const d=await durationOf(blob,signal).catch(()=>NaN)
   signal.throwIfAborted()
   // A preview or a different live edit must not be scored as a full song.
   if(!Number.isFinite(d)||Math.abs(d-item.duration)>Math.max(1,Math.min(3,item.duration*.02)))return
  }
  return blob
 }
 async function cachedAudio(url,item,signal){
  const stop=AbortSignal.any([signal,AbortSignal.timeout(15000)])
  try{
   const res=await fetch(url,{signal:stop,headers:{'X-Echo-Band':'1'}})
   if(!res.ok||Number(res.headers.get('content-length'))>300000000){
    await res.body?.cancel()
    return
   }
   return await checkedAudio(await res.blob(),item,stop)
  }catch{signal.throwIfAborted()}
 }
 async function fromSession(item,signal,report){
  const key=trackKey(item)
  if(!key)return findLibrary(item,[],signal,report)
  const saved=recent.get(key)
  if(saved?.owner===me){
   const src=await checkedAudio(saved.blob,item,signal)
   if(src)return src
  }
  if(key.startsWith('net:')&&typeof onlineMedia!=='undefined'){
   const src=await checkedAudio(onlineMedia.get(String(item.id)),item,signal)
   if(src)return src
  }
  // A newer KTV attempt can be waiting for a video or metadata even if the
  // same recording is already available from a previous queue item.
  const job=[...preparing].find(row=>row.owner===me&&sameSource(item,row.item))
  const playlist=[...new Set([item,t,...(a?.queue||[]),...(a?.lineup||[])])]
   .filter(x=>sameSource(item,x)&&(x.by===me||x.demo))
  const pending=[]
  for(const x of playlist){
   const entry=x.uid&&readyMedia.get(x.uid)
   if(entry){
    const src=await checkedAudio(entry.audioBlob,item,signal)
    if(src)return src
    if(!entry.audioBlob&&!entry.ready&&(entry.audioReady||entry.promise))pending.push(entry)
   }
   const src=await checkedAudio(localFiles.get(x.file),item,signal)
   if(src)return src
  }
  if(!job&&!pending.length)return findLibrary(item,playlist,signal,report)
  report(job?'正在等 KTV 完成这首歌的音轨准备…':'正在等播放器准备完整音轨…')
  // Give an in-flight read a short head start. Waiting for the player must
  // never lock out a complete, user-authorized copy. Only the winner is submitted.
  const done=new AbortController(),stop=AbortSignal.any([signal,done.signal])
  const player=AbortSignal.any([stop,AbortSignal.timeout(65000)])
  const notify=(...args)=>{if(!stop.aborted)report(...args)}
  const options=pending.map(async entry=>{
   await waitSource(entry.audioReady||entry.promise,player)
   return checkedAudio(entry.audioBlob,item,player)
  })
  if(job)options.push((async()=>{
   const song=await waitSource(job.task,player)
   const saved=recent.get(key)
   if(saved?.owner===me){
    const src=await checkedAudio(saved.blob,item,player)
    if(src)return src
   }
   if(song?.file&&sameSource(song,item))return localSource(song,item,player)
  })())
  let timer,available
  const ready=new Promise(ok=>{available=ok;timer=setTimeout(ok,650)})
  const complete=async src=>{
   const file=await src
   if(!file)throw Error('No complete source yet')
   return file
  }
  try{
   const active=Promise.any(options.map(complete))
   active.catch(available)
   const local=ready.then(()=>{stop.throwIfAborted();return findLibrary(item,playlist,stop,notify)})
   return await Promise.any([active,complete(local)]).catch(async()=>{
    signal.throwIfAborted()
    if(player.aborted)throw new TrackIssue('播放器未能及时提供完整音轨，请重试或检查本机曲库。')
    return local
   })
  }finally{clearTimeout(timer);done.abort()}
 }
 async function localSource(x,item,signal){
  if(typeof x.file!=='string'||!x.file)return
  const own=await checkedAudio(localFiles.get(x.file),item,signal)
  if(own)return own
  if(/^[a-z0-9_-]{8,80}$/i.test(x.file))return cachedAudio('/audio/'+encodeURIComponent(x.file),item,signal)
 }
 async function resolve(item,signal,report){
  if(!item)return
  if(selectedFiles.has(item)){
   const handle=selectedFiles.get(item),key=versionKey(item)
   const f=await waitSource(handle.getFile(),signal)
   if(item.duration&&!await checkedAudio(f,item,signal))throw new TrackIssue('文件时长不符，请选择匹配版本。')
   const src=await readConnectedFile(f,signal,report)
   if(key){
    if(versions.size>=32)versions.delete(versions.keys().next().value)
    versions.set(key,{handle,size:f.size,lastModified:f.lastModified})
    selectedFiles.delete(item)
   }
   return src
  }
  if(item.demo)return (await fetch('/neon.wav',{signal})).blob()
  if(item.key&&item.key.startsWith(prefix())){
   const saved=await library('get',item.key)
   if(saved?.file||saved?.visual)return saved.file||saved.visual
   if(saved?.song)item={...item,...saved.song}
  }
  // Missing or evicted player assets are cache misses, not a failed import.
  return fromSession(item,signal,report)
 }
 async function findLibrary(item,playlist,signal,report){
  for(const x of playlist){
   const entry=x.uid&&readyMedia.get(x.uid)
   if(entry&&!entry.ready)continue
   const src=await localSource(x,item,signal)
   if(src)return src
  }
  const bv=item.biliAudio||item.bv
  const key=String(bv||item.id||'')
  const stored=savedSongIndex(await library('getAllKeys').catch(()=>[]))
  const title=norm(item.title),artist=norm(item.artist||item.author)
  const local=[]
  for(const row of stored.reverse()){
   signal.throwIfAborted()
   if(!row.size&&!row.mvSize)continue
   const idMatches=key&&String(row.id)===key
   const sameName=title&&title===norm(row.title)
   const metadata=sameName&&artist&&artist===norm(row.artist)&&item.duration>0&&row.duration>0&&Math.abs(row.duration-item.duration)<=2
   if(!idMatches&&!(bv&&sameName)&&!metadata)continue
   const saved=await library('get',row.key).catch(()=>null)
   if(!saved?.song)continue
   const direct=sameSource(item,saved.song)
   // A local import may have no catalogue id. Require artist, title and
   // duration, and never override a conflicting provider id or video part.
   const localMatch=metadata&&!item.cid&&!saved.song.id&&!saved.song.biliAudio&&!saved.song.bv&&!saved.song.cid
   if(!direct&&!localMatch)continue
   const src=await checkedAudio(saved.file||saved.visual,item,signal)
   if(!src)continue
   if(direct)return src
   local.push(src)
  }
  if(local.length===1)return local[0]
  if(/^BV[a-z0-9]{10}$/i.test(bv||'')){
   const src=await cachedAudio('/band/cache/'+bv+(item.cid?'?cid='+encodeURIComponent(item.cid):''),item,signal)
   if(src)return src
  }
  return folderTrack(item,await library('get',folderKey()),signal,report)
 }
 window.openPractice=(item,pick=false)=>{
  if(dialog.open)dialog.close()
  openBand(item,pick)
 }
 window.addPractice=(parent,item)=>{
  if(!parent)return
  const btn=document.createElement('button'),direct=!!dialog.dataset.practice
  btn.className='bandAction';btn.textContent=direct?'获取并分析':'练乐器';btn.type='button'
  btn.title='直接分析，不加入 KTV 队列'
  btn.onclick=()=>window.openPractice(item)
  if(direct){
   for(const other of parent.querySelectorAll('button')){
    if(other.classList.contains('cloudRow')){
     other.onclick=btn.onclick
     other.querySelector('i').textContent='›'
    }else other.hidden=true
   }
  }
  parent.append(btn)
 }
 entry.onclick=()=>openBand()
 if(typeof renderLineup==='function'&&a)renderLineup()
 async function openBand(item,pick){
  const stems={...originalStems}
  if(background){background();if(item)toast('已返回现有任务，请先结束此任务再换歌');return}
  const d=document.createElement('dialog');d.id='bandLab'
  d.innerHTML=`<div class="bandHead"><div><small>ECHOPARTY　 /　 STUDIO　·　分轨与读谱</small><h2>乐队练习室</h2></div><div><button id="bandBackground" hidden>后台处理</button> <button id="bandExit">返回 KTV　×</button></div></div>
  <div id="bandIntro"><div class="bandArt"></div><h3>选一首歌，分轨练习</h3><p>选曲后自动取回个人曲库或本机的完整音轨，后台分离并生成乐谱。</p>
  <label>吉他 <select id="bandGuitarCount"><option value="6">六弦</option><option value="7">七弦 · B1</option></select></label> <label>贝斯 <select id="bandBassCount"><option value="4">四弦</option><option value="5">五弦 · B0</option></select></label> <label>双吉他 <select id="bandRoles"><option value="roles">主音 / 节奏（估计）</option><option value="pan">左侧 / 右侧</option></select></label>
  <div class="bandSources"><input hidden id="bandFile" type="file" accept=".mp3,.flac,.wav,.mp4,.m4a"><button class="bandHot" id="bandFind">搜索歌曲 / 视频 / 歌单</button><button id="bandChoose" disabled>选择音频 / MP4</button> <button id="bandProjectOpen">打开工程</button><input hidden type="file" id="bandProjectFile" accept=".echoband"><button hidden id="bandInstall">安装六轨模型</button><button id="bandFolder">连接本机 / 同步盘曲库</button><button id="bandRetry" hidden>重新获取</button><button hidden id="bandVersions">重选曲库版本</button><button hidden id="bandForget">断开曲库</button></div><button id="bandCurrent" hidden></button><p id="bandSelected"></p><div id="bandAlternatives" hidden></div>
  <p id="bandHint" role="status">WAV / FLAC / MP3 / MP4　·　最长 10 分钟　·　最大 300 MB</p>
  <div hidden id="bandSteps" aria-hidden="true"><span>读取</span><span>分轨</span><span>识别音符</span><span>生成乐谱</span></div><progress hidden id="bandProgress" aria-label="音轨处理进度" max="100"></progress></div>
  <div id="bandMix" hidden>
  <section class="bandProjectBar"><button id="bandFocus" aria-pressed="true">专注读谱</button>
  <strong id="bandName"></strong> <button id="bandProjectSave" title="含音轨及所选视频，仅存本机">保存工程</button> <small id="bandProjectState"></small></section>
  <video id="bandVideo" hidden muted playsinline></video>
  <div class="bandTransport"><button class="bandHot" id="bandPlay">播放</button><span id="bandTime"></span><input aria-label="进度" id="bandSeek" type="range" value="0" min="0" step=".01"><select aria-label="速度" id="bandRate"><option value="0.5">0.5×</option><option value="0.6">0.6×</option><option value="0.7">0.7×</option><option value="0.75">0.75×</option><option value="0.8">0.8×</option><option value="0.9">0.9×</option><option value="1" selected>1×</option><option value="1.1">1.1×</option><option value="1.25">1.25×</option></select><button id="bandClick" aria-pressed="false" title="跟随速度、变拍和循环，仅本机听到">节拍器</button><button id="bandA">设 A</button><button id="bandB">设 B</button><button id="bandClear">清除循环</button></div>
  <button id="bandAll" aria-pressed="false">显示全部声部</button><span id="bandEmpty" hidden>未检出清晰声部，可展开全部手动核对。</span>
  <details><summary>分轨混音　<span id="bandSpace"></span></summary>
  <button id="bandSplit">拆分双吉他</button><div id="bandTracks"></div></details>
  <details><summary>速度与拍号</summary><div class="bandTransport"><label>节拍音量 <input type="range" id="bandClickVolume" min="0" max="100" value="45"></label><label>♩ BPM <input type="number" id="bandBpm" min="30" max="320" step=".1"></label>
  <select id="bandFactor" aria-label="调整速度计数"><option value="">速度倍率</option><option value="0.5">× ½</option><option value="0.66666667">× ⅔</option><option value="1.5">× 1.5</option><option value="2">× 2</option><option value="3">× 3</option></select><select id="bandMeter" aria-label="拍号"></select><input id="bandGroup" aria-label="强拍分组" placeholder="分组 2+2+3" style="width:108px" maxlength="31"><button id="bandMark">此处设强拍 / 变拍</button><button id="bandAuto">恢复自动</button>
  <button id="bandGuess" hidden></button><span id="bandMeterNow"></span></div><span id="bandConfirm" role="status"></span><div id="bandMarks"></div></details>
  <section id="bandScores"><div class="bandTransport"><select id="bandInstrument" aria-label="谱面"><option value="guitar">吉他六线谱</option><option value="left">左吉他 TAB</option><option value="right">右吉他 TAB</option><option value="piano">钢琴双谱表</option><option value="drums">鼓组谱</option><option value="vocals">人声旋律</option><option value="harmony">和声候选 · 人声</option><option value="other">其他 · 混合旋律</option><option value="strings">弦乐</option><option value="synth">电子 / 其他 · 复音候选</option><option value="pad">铺底候选 · 长音</option><option value="bass">贝斯四线谱</option></select><button id="bandSolo">独听此轨</button><small id="bandWeak"></small><select aria-label="显示范围" id="bandScale"><option value="4">2 秒</option><option selected value="8">4 秒</option><option value="16">8 秒</option></select><select id="bandDetail" aria-label="谱面筛选"><option value="0">完整音符</option><option value="0.15">精简 · ≥150 ms</option><option value="0.225">长音 · ≥225 ms</option></select><span id="bandCount"></span><span id="bandBeat"></span></div>
  <div class="bandTransport"><button id="bandSheet" aria-pressed="true">标准谱</button><button id="bandRoll">滚动练习</button><button id="bandOverview">乐队总谱</button><button id="bandEdit">校谱</button><button id="bandUndo" disabled>撤销</button><button id="bandRedo" disabled>重做</button><small hidden id="bandEditHelp">点音符修改，点空白处补录。第一弦在最上方。</small><div id="bandExports" role="group" aria-label="导出乐谱">
   <span>导出单轨</span><button id="bandTxt" title="当前声部的弦位、品位和音名">TAB</button><button id="bandMidi" title="单轨 MIDI">MIDI</button><button id="bandXML" title="当前声部的 MusicXML" aria-label="单轨 MusicXML">MusicXML</button>
   <span>导出总谱</span><button id="bandScoreMidi" title="各声部使用独立音轨，包含速度、变拍和分组标记">多轨 MIDI</button><button id="bandScoreXML" aria-label="总谱 MusicXML" title="合并可见且有音符的声部，双吉他按拆分设置导出">MusicXML</button>
  </div></div>
  <div hidden id="bandChoices" class="bandTransport"></div><div hidden id="bandEditor" class="bandTransport">
   <label>起音 / 秒 <input type="number" id="bandStart" step=".001" min="0"></label>
   <label>时长 / 秒 <input type="number" id="bandLength" step=".001" min=".01"></label>
   <label id="bandStringBox">弦 <input type="number" id="bandString" min="1" max="6"></label>
   <label id="bandFretBox">品 <input type="number" id="bandFret" min="0" max="24"></label>
   <label id="bandPitchBox">音高 MIDI <input type="number" id="bandPitch" min="21" max="108"></label>
   <label id="bandDrumBox">鼓件 <select id="bandDrum"><option value="36">底鼓</option><option value="38">军鼓</option><option value="42">镲</option></select></label>
   <label id="bandTechBox">技巧 <select id="bandTech"><option value="">普通</option><option value="/">上滑</option><option value="＼">下滑</option><option value="B">推弦</option><option value="~">揉弦</option><option value="H">击弦</option><option value="P">勾弦</option><option value="PM">闷音</option><option value="T">点弦</option><option value="PH">人工泛音</option><option value="TH">右手点触泛音</option></select></label>
   <small id="bandGesture"></small><button class="bandHot" id="bandApply">应用修改</button><button id="bandRemove">移除音符</button><button id="bandCancel">取消</button>
  </div>
  <div id="bandAnalysis" style="font-size:13px;color:#9ddcd9;line-height:1.7"></div>
  <div id="bandFretInfo"><span id="bandTune"></span><strong id="bandPosition"></strong></div>
  <div id="bandPage" hidden>
  <div class="bandTransport"><button id="bandStand" aria-pressed="false" title="全窗看谱（F） · Esc 返回">全窗看谱</button><button id="bandPrev" aria-label="上一小节">‹</button><strong id="bandPageNo"></strong><button id="bandNext" aria-label="下一小节">›</button><button id="bandLoopBar" aria-pressed="false" title="以当前小节为循环范围，再点一次取消（L）">循环本小节</button><select aria-label="记谱乐器" id="bandPart"></select><select id="bandSpan" aria-label="每行小节数"><option value="2">两小节</option><option value="1">单小节</option><option value="4">双行预读</option><option value="8">多行读谱</option></select><select id="bandZoom" aria-label="谱面缩放"><option value="1">适应宽度</option><option value="1.25">125%</option><option value="1.5">150%</option><option value="2">200%</option></select><label>跳到 <input id="bandJump" type="number" min="1" aria-label="小节序号"></label><label id="bandHarmonyLabel" title="显示及导出估算和弦"><input type="checkbox" id="bandHarmony" checked> 和弦</label><span id="bandNoteHelp"></span></div>
  <div id="bandPaper" role="region" aria-label="标准谱 · 左右键换小节，L 循环，F 全窗看谱" tabindex="0"><div id="bandInk"></div><div id="bandCursor"></div></div></div>
  <canvas id="bandCanvas"></canvas>
  <div class="bandTransport"><button id="bandListen">开始跟弹</button><label>补偿 <input type="number" min="0" max="600" step="10" value="0" id="bandLag"> ms</label><span id="bandFeedback">本机麦克风 / 声卡 · 请戴耳机</span></div>
  </section><small>声部和谱面由本机估计，可能串音。隐藏声部不影响混音。退出前请先保存工程。</small></div>
  <p id="bandError" role="status"></p>`
  document.body.append(d);d.showModal()
  const el=id=>d.querySelector('#band'+id)
  d.querySelector('.bandArt').innerHTML=Array.from({length:53},(_,i)=>'<i style="height:'+Math.round(10+56*Math.abs(Math.sin(i*.53)*Math.sin(i*.117)))+'px"></i>').join('')
  for(const m of ['4/4','3/4','2/4','5/4','6/4','7/4','3/8','5/8','6/8','7/8','9/8','11/8','12/8','13/8','15/16'])el('Meter').add(new Option(m,m))
  const opts=['Roles','GuitarCount','BassCount']
  try{
   const values=JSON.parse(localStorage.getItem(configKey())||'{}')
   for(const k of opts){
    const value=values[k]||localStorage.getItem('band'+k)
    if([...el(k).options].some(o=>o.value===value))el(k).value=value
   }
  }catch{}
  for(const k of opts)el(k).onchange=()=>{
   try{localStorage.setItem(configKey(),JSON.stringify(Object.fromEntries(opts.map(id=>[id,el(id).value]))))}catch{}
  }
  el('Find').onclick=()=>{d.close();songbook('practice')}
  const current=t
  if(!item&&current&&!current.loading&&(current.by===me||current.demo)){
   el('Current').hidden=false
   el('Current').disabled=true
   el('Current').textContent='分析当前曲目　'+current.title
   el('Current').onclick=()=>{
    item=current;el('Selected').textContent=current.title;el('Current').hidden=true;acquire()
   }
  }
  el('Selected').textContent=item?.title||''
  const video=el('Video')
  const tracks=[],urls=[],tabs={},levelsDB={}
  let job='',run=false,A=null,B=null,timer,closed=false,busy=false
  const fail=e=>{el('Error').textContent=e.message}
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
  const release=()=>{if(job){const id=job;job='';return call(id+'/close','POST').catch(()=>{})}}
  let loopEngine=null,clockLoop=null,loopLoading=false,playToken=0,lastCycle=0
  const audioAt=()=>clockLoop?.position()??tracks[0]?.media.currentTime??0
  function releaseLoop(){
   playToken++;loopLoading=false
   if(clockLoop){
    const at=audioAt()
    clockLoop.stop();clockLoop=null
    for(const t of tracks)t.media.currentTime=at
   }
  }
  function playVideo(){
   if(!video.hidden&&video.paused)video.play().catch(e=>{
    if(e.name!=='AbortError'&&!closed){video.hidden=true;fail(Error('此视频编码无法预览，继续播放分轨'))}
   })
  }
  async function startStems(){
   const token=++playToken,valid=()=>run&&!closed&&token===playToken
   const begin=A||0,end=B,at=audioAt(),rate=+el('Rate').value
   resetClicks()
   const bar=el('Seek')
   if(end!==null&&at>=begin-.0001&&at<end&&end-begin>=.25&&end-begin<=20){
    for(const t of tracks)t.media.pause()
    video.pause()
    loopLoading=true;bar.dataset.clock='loading'
    try{
     clickCtx??=new AudioContext({latencyHint:'interactive'})
     await clickCtx.resume()
     const {BandLoop}=await import('/band-loop.js')
     if(!valid())return
     loopEngine??=new BandLoop(clickCtx)
     const plan=await loopEngine.prepare(tracks,assets,begin,end,rate)
     if(!valid())return
     loopEngine.start(plan,Math.max(at,begin))
     clockLoop=loopEngine;lastCycle=0;loopLoading=false;bar.dataset.clock='audio'
     playClicks(tracks[0].media)
     return
    }catch{
     if(!valid())return
     loopEngine?.stop();clockLoop=null
    }
   }
   // Long selections and browsers without Web Audio keep the streaming player.
   loopLoading=false;bar.dataset.clock='media'
   playVideo()
   try{await Promise.all(tracks.map(t=>t.media.play()))}catch(e){if(valid()){pause();fail(e)}}
  }
  function pause(){
   run=false;releaseLoop();resetClicks();video.pause()
   tracks.forEach(t=>t.media.pause());el('Play').textContent='播放'
  }
  function updateLoop(){
   const resume=run&&(clockLoop||loopLoading)
   releaseLoop();reflectLoop();resetClicks()
   if(resume)startStems()
  }
  const abort=new AbortController()
  let processing=false
  const badge=txt=>{if(background)entry.textContent='练习室 · '+txt}
  el('Background').onclick=()=>{
   if(!processing)return
   background=()=>{
    background=null;entry.textContent='乐队练习室';d.returnValue='';d.showModal()
   }
   badge('处理中');d.close('background')
  }
  d.onclose=()=>{
   if(d.open)return
   if(d.returnValue==='background'){d.returnValue='';return}
   closed=true;abort.abort();stopCoach();cancelAnimationFrame(drawId);clearInterval(timer);pause();loopEngine?.clear();clickCtx?.close().catch(()=>{});release();for(const url of urls)URL.revokeObjectURL(url);d.remove()}
  function mayExit(){return !dirty||confirm('校谱和节拍修改尚未保存，仍要退出吗？')}
  el('Exit').onclick=()=>{if(mayExit())d.close('exit')}
  d.oncancel=e=>{if(d.classList.contains('stand')){e.preventDefault();stand(false)}else if(processing){e.preventDefault();el('Background').click()}else if(!mayExit())e.preventDefault()}
  el('Choose').onclick=()=>el('File').click()
  function levels(){
   showSolo()
   const solo=tracks.some(t=>t.solo)
   for(const t of tracks){
    t.media.muted=inactive(t.key)||t.mute||solo&&!t.solo
    t.row.classList.toggle('off',t.media.muted)
    for(const key of ['solo','mute'])t.row.querySelector('.'+key).setAttribute('aria-pressed',t[key])
   }
   clockLoop?.volume()
  }
  function trackName(key){
   return levelsDB.guitars?.mode==='roles'?({left:'lead-guitar',right:'rhythm-guitar'}[key]||key):key
  }
  function save(url,name){const a=document.createElement('a');a.href=url;a.download=name;a.click()}
  function seek(v,loop=false){
   const restart=run&&(clockLoop||loopLoading||B!==null&&!loop)
   if(restart)releaseLoop()
   resetClicks();resetCoach(v,loop)
   if(!video.hidden)video.currentTime=v
   tracks.forEach(t=>t.media.currentTime=v)
   if(restart)startStems()
  }
  async function add(key){
   if(!assets[key])assets[key]=await (await call(job+'/'+key+'.wav','GET',null,abort.signal)).blob()
   if(closed)return
   const url=blobURL(assets[key]),media=new Audio(url)
   media.preservesPitch=true
   const row=document.createElement('div');row.className='bandRow'
   row.innerHTML='<b>'+stems[key]+'</b><button class="solo">独听</button><button class="mute">静音</button><input aria-label="'+stems[key]+'音量" type="range" min="0" max="100" value="80"><output>80%</output><button class="save">存 WAV</button>'
   row.title=stems[key]+' · '+levelsDB[key]+' dBFS'
   if(levelsDB[key]<-45){
    const weak=document.createElement('small');weak.textContent='信号微弱';weak.style.display='block';row.querySelector('b').append(weak)
   }
   const t={media,row,solo:false,mute:false}
   t.key=key;tracks.push(t);el('Tracks').append(row)
   for(const k of ['solo','mute'])row.querySelector('.'+k).onclick=()=>{t[k]=!t[k];if(t[k])t[k==='solo'?'mute':'solo']=false;levels()}
   const gain=row.querySelector('input')
   media.volume=.8
   gain.oninput=()=>{media.volume=gain.value/100;clockLoop?.volume();row.querySelector('output').textContent=gain.value+'%'}
   row.querySelector('.save').onclick=()=>save(url,trackName(key)+'.wav')
   await new Promise((ok,no)=>{media.onloadedmetadata=ok;media.onerror=()=>no(Error('无法载入分轨'));media.load()})
  }
  let inputCtx,inputStream,meter,coachClock,frames,detector,opening=false
  let tally={hit:0,miss:0,wrong:0,partial:0},observed=new Map(),since=0,lastPower=0,attack=-1
  function resetCoach(time,loop){
   observed.clear();since=time;lastPower=0;attack=-1
   if(!loop){restored=false;el('Feedback').textContent='本机麦克风 / 声卡 · 请戴耳机'}
   if(!loop)tally={hit:0,miss:0,wrong:0,partial:0}
  }
  function stopCoach(){
   clearInterval(coachClock);inputStream?.getTracks().forEach(t=>t.stop());inputStream=null
   inputCtx?.close().catch(()=>{});inputCtx=null
   el('Listen').textContent='开始跟弹';el('Listen').setAttribute('aria-pressed','false')
  }
  function grade(){
   if(!run||!meter||!inputCtx)return
   const main=tracks[0].media
   if(loopLoading||!clockLoop&&(main.paused||main.seeking))return
   const rate=main.playbackRate,delay=meter.fftSize/2/inputCtx.sampleRate+Number(el('Lag').value)/1000
   if(clockLoop){
    if(clickCtx.currentTime-delay<clockLoop.begins)return
    const n=clockLoop.cycle(delay)
    if(n!==lastCycle){lastCycle=n;resetCoach(clockLoop.begin,true)}
   }
   const at=clockLoop?.position(delay)??main.currentTime-rate*delay
   const groups=tabs[keyNow()]
   meter.getFloatTimeDomainData(frames)
   let power=0;for(const f of frames)power+=f*f
   power=Math.sqrt(power/frames.length)
   const sound=power>.005
   const onset=sound&&(lastPower<.005||power>lastPower*1.65)
   if(onset)attack=at
   lastPower=power
   let pitch=null
   if(sound){
    const [hz,clarity]=detector.findPitch(frames,inputCtx.sampleRate)
    if(hz>34&&hz<1500&&clarity>.78)pitch=69+12*Math.log2(hz/440)
    meter.getFloatFrequencyData(spectrum)
   }
   const label=m=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][m%12]+(Math.floor(m/12)-1)
   const msg=el('Feedback')
   let status=sound?(pitch?label(Math.round(pitch)):'检测中'):'等待输入'
   for(let i=0;i<groups.length;i++){
    const [start,duration,chord]=groups[i]
    if(start<since-.05||start<at-1.5)continue
    if(start>at+.09*rate)break
    let g=observed.get(i)
    if(!g){g={best:0,heard:false,hits:new Set()};observed.set(i,g)}
    if(g.done)continue
    const until=Math.min(start+Math.max(.16*rate,Math.min(.35*rate,duration)),groups[i+1]?.[0]??Infinity)
    if(at>=until){
     const kind=g.best===chord.length?'hit':g.best?'partial':g.heard?'wrong':'miss'
     tally[kind]++;g.done=true
     continue
    }
    if(!sound)continue
    g.heard=true
    const hits=new Set()
    const peak=Math.max(...spectrum)
    for(const [, ,note] of chord){
     const bin=440*2**((note-69)/12)*meter.fftSize/inputCtx.sampleRate
     const k=Math.round(bin)
     const strength=Math.max(spectrum[k-1],spectrum[k],spectrum[k+1])
     const close=pitch!==null&&Math.abs(pitch-note)<.53
     const harmonic=pitch!==null&&[12,19,24].some(o=>Math.abs(note-pitch-o)<.54)
     if(close||(chord.length>1&&!harmonic&&strength>peak-19&&strength>-63&&strength>Math.max(spectrum[k-3],spectrum[k+3])+2))hits.add(note)
    }
    if(hits.size>g.best){
     g.best=hits.size;g.delta=Math.round(((attack>=start-.09*rate?attack:at)-start)*1000/rate)
    }
    if(g.best===chord.length)status=Math.abs(g.delta)<55?'对准了':(g.delta<0?'提前 ':'偏晚 ')+Math.abs(g.delta)+' ms'
    else if(chord.length>1)status='和弦 '+hits.size+'/'+chord.length
    else if(pitch!==null)status=(pitch>chord[0][2]?'偏高 ':'偏低 ')+Math.round(Math.abs(pitch-chord[0][2])*100)+' ¢'
   }
   msg.textContent=status+'　命中 '+tally.hit+'　部分 '+tally.partial+'　错音 '+tally.wrong+'　漏音 '+tally.miss
  }
  let spectrum
  el('Listen').onclick=async()=>{
   if(opening)return
   if(inputStream){stopCoach();return}
   opening=true
   try{
    inputStream=await navigator.mediaDevices.getUserMedia({audio:{autoGainControl:false,echoCancellation:false,noiseSuppression:false}})
    if(closed){stopCoach();return}
    inputCtx=new AudioContext();await inputCtx.resume()
    meter=inputCtx.createAnalyser();meter.fftSize=4096;meter.smoothingTimeConstant=0
    inputCtx.createMediaStreamSource(inputStream).connect(meter)
    frames=new Float32Array(meter.fftSize);spectrum=new Float32Array(meter.frequencyBinCount)
    detector=Pitchy.PitchDetector.forFloat32Array(frames.length)
    resetCoach(audioAt(),restored);restored=false
    coachClock=setInterval(grade,25)
    el('Listen').textContent='停止跟弹';el('Listen').setAttribute('aria-pressed','true')
    el('Feedback').textContent='已开输入 · 请戴耳机，播放后开始判定'
   }catch(e){stopCoach();fail(e)}finally{opening=false}
  }
  const changes=[]
  let auto=true,previousMark
  function updateGrid(at){
   const active=changes.findLast(x=>x.start<=at)
   if(previousMark!==active){
    previousMark=active
    if(!active&&auto){el('Meter').value='4/4';el('Group').value=''}
    if(active){
     el('Meter').value=active.num+'/'+active.den
     el('Group').value=active.meter.match(/[(]([0-9+]+)[)]/)?.[1]||''
    }
   }
   const sample=levelsDB.tempo?.findLast(r=>r[0]<=at)
   if(auto&&document.activeElement!==el('Bpm')){
    const speed=active?.bpm||sample?.[1]||levelsDB.bpm||0
    if(speed!==bpm)changeBpm(speed)
   }
   const guess=levelsDB.meters?.find(c=>c.start<=at&&at<c.end)
   const btn=el('Guess')
   btn.hidden=!guess||!!active||!auto
   if(!btn.hidden){
    btn.textContent='候选 '+guess.meter+' · 定位强拍'
    btn.onclick=()=>{
     pause();seek(guess.downbeat);el('Meter').value=guess.meter;el('Group').value=''
     el('Confirm').textContent='核对拍号后点「此处设强拍 / 变拍」保存到本次练习。'
    }
   }
   el('MeterNow').textContent=active?active.meter+' · '+active.start.toFixed(2)+' s 起':auto?(sample?.[2]>.13?'自动节拍':'弱节拍 · 待校正'):'固定速度'
  }
  el('Mark').onclick=()=>{
   const start=Math.floor(audioAt()*1000)/1000,meter=el('Meter').value
   const [num,den]=meter.split('/').map(Number)
   if(!bpm)return fail(Error('请先输入 BPM'))
   const grouping=el('Group').value.trim()
   const parts=grouping?grouping.split('+').map(Number):[num]
   if(parts.some(v=>!Number.isInteger(v)||v<1)||parts.reduce((a,b)=>a+b,0)!==num)return fail(Error('分组之和应为 '+num+'，例如 7/8 可填 2+2+3'))
   const accents=parts.map((_,i)=>parts.slice(0,i).reduce((a,b)=>a+b,0))
   el('Error').textContent=''
   el('Confirm').textContent=''
   const same=changes.findIndex(c=>Math.abs(c.start-start)<.04)
   if(same>=0)changes.splice(same,1)
   changes.push({start,bpm,num,den,accents,meter:meter+(grouping?" ("+grouping+")":"")});changes.sort((a,b)=>a.start-b.start)
   auto=true;lastDraw=-1;dirty=true;renderMarks()
  }
  function renderMarks(){
   el('Marks').replaceChildren()
   for(const c of changes){
    const button=document.createElement('button')
    button.textContent=c.start.toFixed(2)+' s · '+c.meter+' · '+c.bpm
    button.onclick=()=>seek(c.start);el('Marks').append(button)
   }
  }
  el('Auto').onclick=()=>{if(changes.length)dirty=true;el('Confirm').textContent='';auto=true;changes.length=0;el('Marks').replaceChildren();changeBpm(levelsDB.bpm)}
  function grid(start,end){
   const ticks=[]
   const until=changes[0]?.start??Infinity
   if(auto&&levelsDB.beats?.length){
    for(const [j,v] of levelsDB.beats.entries()){
     if(v>=end||v>=until)break
     if(v>=start)ticks.push([v,j%4===0?2:0])
    }
   }else{
    const period=bpm?60/bpm:1
    for(let v=Math.max(0,Math.ceil(start/period))*period;v<Math.min(end,until);v+=period)ticks.push([v,Math.round(v/period)%4===0?2:0])
   }
   changes.forEach((c,k)=>{
    const step=240/c.bpm/c.den
    for(let i=Math.max(0,Math.ceil((start-c.start)/step));c.start+i*step<Math.min(end,changes[k+1]?.start??Infinity);i++)
     ticks.push([c.start+i*step,i%c.num===0?2:Number(c.accents.includes(i%c.num))])
   })
   return ticks
  }
  // Click through the same local output device as the rehearsal. Scheduling
  // is based on media time, so playback rate, seeks and A–B jumps all apply.
  let clickCtx=null,clickOn=false,clicked=-Infinity,lastMedia=null
  const pendingClicks=new Set()
  function resetClicks(){
   clicked=-Infinity;lastMedia=null
   for(const sound of pendingClicks)try{sound.stop()}catch{}
   pendingClicks.clear()
  }
  el('Click').onclick=async()=>{
   clickOn=!clickOn
   resetClicks()
   if(clickOn)try{
    clickCtx??=new AudioContext({latencyHint:'interactive'})
    await clickCtx.resume()
   }catch{clickOn=false;fail(Error('本机音频输出不可用'))}
   el('Click').setAttribute('aria-pressed',clickOn)
  }
  function playClicks(main){
   if(!clickOn||!+el('ClickVolume').value||!clickCtx||clickCtx.state!=='running'||!run||loopLoading)return
   if(clockLoop){
    const {begin,end,origin,rate,period,begins}=clockLoop,now=clickCtx.currentTime
    const n=clockLoop.cycle()
    // Schedule across the wrap. Never retrigger the downbeat on a UI timer.
    for(let k=n;k<=n+1;k++){
     const zero=origin+k*period,from=begin+Math.max(0,(now-.035-zero)*rate)
     if(from>=end||zero>now+.18)continue
     const to=Math.min(end,begin+(now+.18-zero)*rate)
     for(const [time,strong] of grid(from-.000001,to-.000001)){
      const when=zero+(time-begin)/rate
      if(when<begins-.00001||when<=clicked+.0001)continue
      clicked=when;pulse(strong,Math.max(when,now+.001))
     }
    }
    return
   }
   if(main.paused||main.seeking||main.readyState<2)return
   if(lastMedia==null){lastMedia=main.currentTime;return}
   if(main.currentTime===lastMedia)return
   lastMedia=main.currentTime
   const at=main.currentTime,rate=main.playbackRate
   const until=Math.min(B??main.duration,at+rate*.13)
   for(const [time,strong] of grid(at-.05*rate,until)){
    if(time<0||time<=clicked+.00001||time<(A??0)&&B!==null)continue
    clicked=time
    pulse(strong,clickCtx.currentTime+Math.max(.001,(time-at)/rate))
   }
  }
  function pulse(strong,when){
    const tone=clickCtx.createOscillator(),gain=clickCtx.createGain()
    tone.frequency.value=strong===2?1540:strong?1200:920
    const volume=(+el('ClickVolume').value/100)*(strong===2 ? .20 : strong ? .15 : .115)
    gain.gain.setValueAtTime(0,when)
    gain.gain.linearRampToValueAtTime(volume,when+.001)
    gain.gain.exponentialRampToValueAtTime(.00001,when+.037)
    tone.connect(gain).connect(clickCtx.destination)
    pendingClicks.add(tone)
    tone.onended=()=>{pendingClicks.delete(tone);tone.disconnect();gain.disconnect()}
    tone.start(when);tone.stop(when+.04)
  }
  function barStart(bar){
   // The score absorbs up to 40 ms of leading silence in the first measure.
   // Loop on the first beat itself, so the lead-in does not repeat.
   const beat=levelsDB.beats?.[0]
   if(auto&&bar?.start===0&&beat>0&&beat<=.04&&bar.stop>beat&&(changes[0]?.start??Infinity)>beat)return beat
   return bar?.start
  }
  function reflectLoop(){
   el('A').textContent=A===null?'设 A':'A '+A.toFixed(1)
   el('B').textContent=B===null?'设 B':'B '+B.toFixed(1)
   el('Clear').disabled=A===null&&B===null
   let first=-1,last=-1
   if(B!==null){
    first=bars.findIndex(b=>barStart(b)===A)
    last=bars.findIndex(b=>b.stop===B)
   }
   const selected=first>=0&&last>=first
   el('LoopBar').setAttribute('aria-pressed',selected)
   el('LoopBar').textContent=selected&&last!==first?'循环 '+(first+1)+'–'+(last+1)+' ×':'循环本小节'
   for(const button of el('Ink').querySelectorAll('.bandMeasure')){
    const i=+button.dataset.index
    button.setAttribute('aria-pressed',selected&&i>=first&&i<=last)
   }
   const bar=el('Seek')
   bar.style.setProperty('--a',(A||0)*100/bar.max+'%')
   bar.style.setProperty('--b',(B??A??0)*100/bar.max+'%')
   bar.classList.toggle('hasLoop',B!==null)
  }
  function loopBars(from,to=from){
   const left=bars[Math.min(from,to)],right=bars[Math.max(from,to)]
   if(!left||!right)return
   if(A===barStart(left)&&B===right.stop){el('Clear').click();return}
   A=barStart(left);B=right.stop;reflectLoop();seek(A)
  }
  function jumpTo(v){
   // Navigation outside a closed range should not snap straight back to A.
   if(B!==null&&(v<(A||0)-.04||v>=B)){
    A=B=null;reflectLoop()
   }
   seek(v)
  }
  el('LoopBar').onclick=()=>{
   if(el('LoopBar').getAttribute('aria-pressed')==='true')el('Clear').click()
   else loopBars(measure)
  }
  let lastDraw=-1,drawId=0,from=0,px=0,bpm=0,splitMode=false
  const metaNotes={},unfiltered={}
  function selectNotes(key){
   const raw=unfiltered[key],cutoff=Number(el('Detail').value)
   const rows=metaNotes[key]=key==='drums'||!cutoff?raw:raw.filter(r=>r[1]>=cutoff)
   if(tuning(key))for(const r of rows){
    if(r.length===5&&levelsDB.gestures?.[key]?.[Math.round(r[0]*40)+':'+r[3]]==='vibrato')r.push('~','auto')
   }
   const groups=tabs[key]=[]
   for(const row of rows){
    const g=groups.at(-1)
    if(g&&g[0]===row[0]){g[2].push(row);g[1]=Math.max(g[1],row[1])}
    else groups.push([row[0],row[1],[row]])
   }
  }
  const jumps=new WeakSet()
  function tuneText(key){
   const strings=tuning(key)
   const frets=metaNotes[key].map(r=>r[4])
   const est=levelsDB.tuning?.[key==='bass'?'bass':'guitar']
   return (est?.lowered?'估计最低弦降调': '按标准调弦制谱')+(Number.isFinite(est?.cents)?' · 音高偏移 '+est.cents+'¢':'')+' · 低→高 '+[...strings].reverse().map(noteName).join(' ')+
    ' · 变调夹 0 · '+(frets.length?Math.min(...frets)+'–'+Math.max(...frets)+' 品 · ':'')+'0 空弦　~ 揉弦（含自动估计）'
  }
  function markJumps(key){
   if(!tuning(key))return
   let last=-1,anchor=0
   for(const [start,,notes] of tabs[key]){
    const f=notes.map(r=>r[4]).filter(Boolean).sort((a,b)=>a-b)
    for(const r of notes)jumps.delete(r)
    if(!f.length)continue
    const pos=(f[Math.floor(f.length/2)]+f[Math.floor((f.length-1)/2)])/2
    if(start-last<=.30001&&Math.abs(pos-anchor)>=7)for(const r of notes)if(r[4])jumps.add(r)
    last=start;anchor=pos
   }
  }
  function refreshCount(){
   const key=keyNow()
   const rep=levelsDB.fusion?.[key]
   el('Analysis').textContent=(levelsDB.dual?'双模型 · 吉他频谱 + Basic Pitch':'频谱分析')+
    (rep?.candidates?'　共同检出 '+rep.confirmed+' · 疑似泛音过滤 '+rep.partials+' · 孤立高音过滤 '+rep.outliers+' · 补回 '+rep.recovered+' · 重拨 '+(rep.restrikes||0):'')+
    (levelsDB.rawBpm&&levelsDB.rawBpm!==levelsDB.bpm?'　节拍候选 '+levelsDB.rawBpm+' → '+levelsDB.bpm+' BPM':'')
   pageSignature=null;markJumps(key)
   el('FretInfo').hidden=!tuning(key)||overview
   if(tuning(key))el('Tune').textContent=tuneText(key)
   el('Detail').hidden=key==='drums'
   el('Count').textContent=metaNotes[key].length+' / '+unfiltered[key].length+' 音符'
   el('Midi').disabled=el('Txt').disabled=!metaNotes[key].length
  }
  el('Detail').onchange=()=>{
   for(const key of Object.keys(unfiltered))selectNotes(key)
   el('Instrument').onchange()
  }
  let lastWidth=0,lastHeight=0
  function draw(time,force=false){
   if(!visible.size||!d.open)return
   const heightLimit=d.classList.contains('stand')?el('Paper').clientHeight:0
   if(!force&&time===lastDraw&&lastHeight===heightLimit&&lastWidth===d.clientWidth&&(!pageView||measure>=0&&pageSignature!==null))return
   lastWidth=d.clientWidth;lastHeight=heightLimit
   updateGrid(time)
   if(pageView&&!overview&&!editing){
    if(!el('Page').hidden)drawPage(time)
    return
   }
   const key=keyNow(),canvas=el('Canvas'),pen=canvas.getContext('2d')
   const piano=key==='piano',staff=piano||key==='vocals'||extra.includes(key),drum=key==='drums'
   const width=canvas.clientWidth,height=piano?318:staff?244:drum?180:tuning(key)?.length===7?245:216
   if(!width||(!force&&lastDraw===time&&width===canvas.w))return
   targets=[]
   if(overview){overviewDraw(canvas,pen,time);lastDraw=time;el('Beat').textContent='点轨名查看分谱';return}
   const ratio=window.devicePixelRatio||1
   if(canvas.w!==width||height!==canvas.h){
    canvas.width=width*ratio;canvas.height=height*ratio;canvas.style.height=height+'px';canvas.w=width;canvas.h=height
   }
   pen.setTransform(ratio,0,0,ratio,0,0);pen.fillStyle='#10101e';pen.fillRect(0,0,width,height)
   lastDraw=time
   const scale=+el('Scale').value,span=scale*.5
   px=(width-55)/span;from=time-span*.22
   const x=t=>55+(t-from)*px
   const text=(s,h,v,color='#c9c8e6',size=12)=>{pen.fillStyle=color;pen.font='600 '+size+'px "Segoe UI",sans-serif';pen.textAlign='center';pen.fillText(s,h,v)}
   const line=(x1,y1,x2,y2,c)=>{pen.beginPath();pen.strokeStyle=c;pen.moveTo(x1,y1);pen.lineTo(x2,y2);pen.stroke()}
   pen.save();pen.beginPath();pen.rect(52,0,width-52,height);pen.clip()
   let labelX=-100
   for(const [sec,accent] of grid(from,from+span)){
    const pos=x(sec)
    line(pos,30,pos,height-7,accent===2?'#ff95c2':accent?'#77d9d1':'#42405c')
    if(pos-labelX>52){text(sec.toFixed(2),pos,40,'#aaaac5',11);labelX=pos}
   }
   let lastLabel=-100
   for(const [a,b,s] of levelsDB.chords||[]){
    if(b<from||a>from+span)continue
    const p=Math.max(60,x(a))
    pen.fillStyle='#302840';pen.fillRect(p,1,x(b)-p-1,23)
    if(p>lastLabel+51){text(s,p+26,17,'#f5b6de',13);lastLabel=p}
   }
   const strings=tuning(key)||[]
   const y=i=>64+i*25
   if(staff){
    for(const top of piano?[91,199]:[95])for(let i=0;i<5;i++)line(52,top+12*i,width,top+12*i,'#656680')
   }else for(let i=0;i<(drum?3:strings.length);i++)line(52,y(i),width,y(i),'#55566f')
   const notes=metaNotes[key]||[]
   for(const row of notes){
    const [t,dur,n,i,fret,tech]=row
    if(t>from+span)break
    if(t+dur<from)continue
    const h=x(t),c=t<=time&&t+dur>time?'#73ffdd':'#eee6ff'
    if(staff){
     const degree=m=>Math.floor(m/12)*7+[0,0,1,1,2,3,3,4,4,5,5,6][m%12]
     const high=piano?n>=60:true,top=high?(piano?91:95):199
     let v=top+(degree(high?77:57)-degree(n))*6
     targets.push([row,h,Math.min(height-5,Math.max(62,v))])
     if(v<54||v>height-10){text(noteName(n),h,v<54?62:height-5,c);continue}
     for(let z=top-12;z>=v;z-=12)line(h-9,z,h+9,z,c)
     for(let z=top+60;z<=v;z+=12)line(h-9,z,h+9,z,c)
     pen.fillStyle=c;pen.beginPath();pen.ellipse(h,v,6.3,4.5,-.3,0,Math.PI*2);pen.fill()
     line(h+5,v,h+5,v-22,c)
     if([1,3,6,8,10].includes(n%12))text('♯',h-10,v+4,c)
     pen.fillStyle='#65cdd68c';pen.fillRect(h+6,v-1,Math.max(0,dur*px-6),3)
    }else if(drum){
     const v=y(n===42?0:n===38?1:2)
     targets.push([row,h,v])
     text(n===42?'×':'●',h,v+5,c,18)
    }else{
     pen.fillStyle='#497e82';pen.fillRect(h,y(i)-2,dur*px,4)
     pen.fillStyle='#302842';pen.fillRect(h-9,y(i)-9,18,18)
     targets.push([row,h,y(i)])
     text(fret,h,y(i)+5,jumps.has(row)?'#ffb36f':c,15)
     const hint=gesture(row)
     if(tech||hint)text(tech||hint+'?',h+9,y(i)-8,'#ffba87',11)
    }
    if(row===selected){pen.strokeStyle='#ffb770';pen.strokeRect(h-10,targets.at(-1)[2]-10,20,20)}
   }
   line(x(time),25,x(time),height-4,'#60ead3');pen.restore()
   if(staff){text('𝄞',24,piano?134:138,'#fff',36);if(piano)text('𝄢',24,224,'#fff',31)}
   else [...(drum?['镲','军鼓','底鼓']:strings)].forEach((name,i)=>text(drum?name:(i+1)+' '+noteName(tuning(key)[i]),25,y(i)+4))
   if(!notes.length)text('未检测到稳定音符 · 可切换音轨',width/2,height-9,'#ffca97')
   if(tuning(key)){
    const active=selected?[selected]:notes.filter(r=>r[0]<=time&&r[0]+r[1]>time)
    const seen=active.length?active:tabs[key].find(g=>g[0]>time)?.[2]||[]
    const caption=(selected?'校谱':active.length?'当前':'下一组')+'　'+seen.map(r=>(r[3]+1)+'弦 '+(r[4]?r[4]+'品':'空弦')+' '+noteName(r[2])+(r[5]||'')).join('　')
    const content=caption+(seen.some(r=>jumps.has(r))?' · 大跳待核对':'')
    if(el('Position').textContent!==content)el('Position').textContent=content
   }
   const group=tabs[key].findLast(g=>g[0]<=time)
   const chord=levelsDB.chords?.find(g=>time+.000001>=g[0]&&time+.000001<g[1])
   el('Beat').textContent='和弦估计 '+(chord?.[2]||'—')+'　'+(group&&group[0]+group[1]>time&&!drum?group[2].map(r=>noteName(r[2])).join(' · '):'')
  }
  const noteName=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1)
  let restored=false
  // Compact score uses the same time axis, tempo grid and corrected events as the part.
  const lanes=['left','right','bass','piano','drums','vocals']
  const overviewKeys=()=>[...(visible.has('left')&&visible.has('right')?['left','right']:['guitar']),'bass','piano','drums','vocals','harmony','strings','synth','other'].filter(k=>visible.has(k))
  const colors=['#79ead5','#91baff','#ffaf86','#f195ca','#ffc56b','#afa2ff','#f7abb8','#e6d080','#6dc7ed','#bfbacb']
  const tuning=(k,db=levelsDB)=>k==='bass'?(db.tuning?.bass?.strings||[43,38,33,28]):['guitar','left','right'].includes(k)?(db.tuning?.guitar?.strings||[64,59,55,50,45,40]):null
  const keyNow=()=>el('Instrument').value||'guitar'
  let overview=false,editing=false,selected=null,dirty=false
  let targets=[],undo=[],redo=[]

  let loaded=false,pageView=true,pageSignature=null,bars=[],measure=-1,anchors=[],layoutKey='',sheetKey=''
  const profiles=[
   ['小提琴 / 长笛 / 双簧管','treble',0],['中提琴','alto',0],['大提琴 / 低音管','bass',0],
   ['降 B 单簧管 / 小号','treble',2],['降 E 中音萨克斯','treble',9],['降 B 次中音萨克斯','treble',14],
   ['F 调圆号','treble',7],['钢琴 / 电钢琴 / 合成器','grand',0],['合成器主奏','treble',0],['低音合成器','bass',0],
   ['人声 / 和声','treble',0]
  ]
  profiles.forEach(([title],i)=>el('Part').add(new Option(title,i)))
  function syncView(){
   const active=loaded&&pageView&&!overview&&!editing
   el('Page').hidden=!active;el('Canvas').hidden=active;el('Scale').hidden=active
   el('Sheet').setAttribute('aria-pressed',active);el('Roll').setAttribute('aria-pressed',!pageView&&!overview)
   lastDraw=-1;pageSignature=null
  }
  function switchView(use){
   if(overview)el('Overview').click()
   if(editing)el('Edit').click()
   pageView=use;syncView()
  }
  let previousSpan,previousScroll
  function stand(on){
   if(on&&el('Page').hidden)return
   if(on){
    previousSpan=el('Span').value;previousScroll=d.scrollTop
    el('Span').value='8'
   }else el('Span').value=previousSpan||'2'
   d.classList.toggle('stand',on)
   el('Stand').setAttribute('aria-pressed',String(on))
   el('Stand').textContent=on?'退出全窗':'全窗看谱'
   d.scrollTop=on?0:previousScroll||0
   measure=-1;lastDraw=-1
   if(tracks.length)draw(audioAt(),true)
   if(on)el('Paper').focus({preventScroll:true})
   else el('Stand').focus({preventScroll:true})
  }
  el('Stand').onclick=()=>stand(!d.classList.contains('stand'))
  el('Sheet').onclick=()=>switchView(true)
  el('Roll').onclick=()=>switchView(false)
  el('Zoom').onchange=el('Span').onchange=el('Part').onchange=()=>{measure=-1}
  for(const [id,step] of [['Prev',-1],['Next',1]])el(id).onclick=()=>{
   const bar=bars[measure+step];if(bar)jumpTo(bar.start+.00001)
  }
  el('Ink').onclick=e=>{
   const block=e.target.closest('[data-measure]')
   if(!block?.pts?.length)return
   const i=+block.dataset.measure-1
   if(e.shiftKey||e.target.closest('.bandMeasure')){
    const from=e.shiftKey&&A!==null?bars.findIndex(b=>barStart(b)===A):-1
    loopBars(e.shiftKey?(from<0?measure:from):i,i)
    el('Paper').focus({preventScroll:true})
    return
   }
   const x=(e.clientX-block.getBoundingClientRect().left)/block.scale
   const hits=block.pts.filter(([t])=>t<block.stop)
   if(hits.length)jumpTo(hits.reduce((a,b)=>Math.abs(b[1]-x)<Math.abs(a[1]-x)?b:a)[0])
  }
  function profile(key){
   const [,clef,shift]=profiles[+el('Part').value]
   return tuning(key)?{strings:tuning(key).length,clef:key==='bass'?'bass':'treble',shift:12}:key==='drums'?{clef:'percussion',shift:0}:{clef,shift}
  }
  const chartChords=()=>el('Harmony').checked?levelsDB.chords:null
  el('Harmony').onchange=()=>{layoutKey='';draw(audioAt(),true)}
  el('XML').onclick=()=>{
   const key=keyNow()
   try{
    const xml=window.EchoNotation.xml(bars,metaNotes[key],profile(key),key,tuning(key),chartChords())
    const url=URL.createObjectURL(new Blob([xml],{type:'application/vnd.recordare.musicxml+xml'}))
    save(url,trackName(key)+'.musicxml');setTimeout(()=>URL.revokeObjectURL(url),60000)
   }catch{fail(Error('无法导出，请核对拍号和音符'))}
  }
  function scoreParts(){
   const parts=[]
   for(const key of visible){
    if(!metaNotes[key]?.length||inactive(key)||key==='pad'&&visible.has('synth'))continue
    const part=key===keyNow()?profile(key):tuning(key)||key==='drums'?profile(key):{clef:key==='piano'||key==='synth'?'grand':'treble',shift:0}
    parts.push({key,profile:part,rows:metaNotes[key],tune:tuning(key)})
   }
   return parts
  }
  el('ScoreXML').onclick=()=>{
   const parts=scoreParts()
   if(!parts.length)return fail(Error('没有可导出的声部'))
   try{
    const xml=window.EchoNotation.ensemble(bars,parts,chartChords())
    const url=URL.createObjectURL(new Blob([xml],{type:'application/vnd.recordare.musicxml+xml'}))
    save(url,'EchoParty-'+parts.length+'声部.musicxml')
    setTimeout(()=>URL.revokeObjectURL(url),60000)
   }catch{fail(Error('总谱导出失败，请核对拍号和声部'))}
  }
  function drawPage(time){
   const key=keyNow(),tab=tuning(key),drum=key==='drums',paper=el('Paper'),ink=el('Ink')
   if(sheetKey!==key){
    el('HarmonyLabel').hidden=!levelsDB.chords?.length
    sheetKey=key;el('Part').value=String(({piano:7,vocals:10,harmony:10,synth:7,pad:7})[key]??0)
    el('Part').hidden=!!tab||drum
   }
   const sig=JSON.stringify([changes,auto,auto?0:bpm,tracks[0].media.duration])
   if(pageSignature!==sig){
    pageSignature=sig;measure=-1
    bars=window.EchoNotation.measures(levelsDB,changes,tracks[0].media.duration,bpm,auto)
   }
   const i=Math.max(0,bars.findLastIndex(b=>b.start<=time+.000001)),bar=bars[i]
   if(!bar||!paper.clientWidth)return
   const expanded=d.classList.contains('stand'),span=+el('Span').value
   const cols=expanded&&span>=4?Math.min(3,Math.max(1,Math.floor(paper.clientWidth/485))):paper.clientWidth>=1040?Math.min(2,span):1
   const size=cols*Math.max(1,span/2)
   // Keep one line of overlap in the stand so the next row is already
   // readable when the current one begins, even at a page boundary.
   const step=expanded&&size>cols?size-cols:size
   const first=Math.min(i-i%step,Math.ceil(Math.max(0,bars.length-size)/step)*step)
   const id=[key,paper.clientWidth,lastHeight,el('Part').value,first,size].join('-')
   if(measure!==i||layoutKey!==id){
    el('Jump').max=bars.length;if(document.activeElement!==el('Jump'))el('Jump').value=i+1
    el('PageNo').textContent='第 '+(i+1)+' / '+bars.length+' 小节'
    el('Prev').disabled=i===0;el('Next').disabled=i===bars.length-1
   }
   const relayout=measure<0||layoutKey!==id
   if(relayout){
    layoutKey=id;paper.scrollTop=paper.scrollLeft=0;ink.replaceChildren();anchors=[]
    const part=profile(key)
    el('XML').disabled=!metaNotes[key].length
    el('NoteHelp').textContent=!metaNotes[key].length?'未检出稳定音符，可切换音轨或校谱':(extra.includes(key)?'混合声部估计 · ':'')+(part.shift?'记谱高 '+part.shift+' 半音 · ':'')+'十六分音符量化 · 点音符定位，点小节号循环，Shift 点选结束小节'
    try{
     let offset=0
     ink.style.display='grid';ink.style.gridTemplateColumns='repeat('+Math.min(cols,bars.length-first)+', max-content)'
     const visible=bars.slice(first,first+size)
     const cellWidth=Math.floor(paper.clientWidth/Math.min(cols,visible.length))
     const zoom=+el('Zoom').value,hint=window.EchoNotation.rowHeight(part,key,chartChords())
     const wholeRows=Math.max(1,Math.floor(lastHeight/(hint+1)+.16))
     // Adjust engraving width before scaling. Short landscape windows must
     // keep the bottom string visible while using the full horizontal space.
     const fit=expanded&&zoom===1?Math.min(1,Math.max(.55,(lastHeight/wholeRows-2)/hint)):1
     for(const [j,unit] of visible.entries()){
      const block=document.createElement('div');block.dataset.measure=String(first+j+1);ink.append(block)
      const pts=window.EchoNotation.render(block,unit,metaNotes[key],part,key,Math.floor(cellWidth/fit),first+j+1,chartChords())
      const svg=block.querySelector('svg'),w=parseFloat(svg.getAttribute('width')),h=parseFloat(svg.getAttribute('height'))
      const scale=zoom*Math.min(fit,Math.max(.72,cellWidth/w))
      svg.setAttribute('viewBox','0 0 '+w+' '+h)
      block.scale=scale;svg.style.width=w*scale+'px';svg.style.height=h*scale+'px'
      block.pts=pts;block.stop=unit.stop
      const tag=document.createElement('button')
      tag.type='button';tag.className='bandMeasure';tag.dataset.index=String(first+j)
      tag.textContent=String(first+j+1)
      tag.title='循环第 '+tag.textContent+' 小节 · 按住 Shift 点选结束小节'
      tag.setAttribute('aria-label',tag.title);block.append(tag)
     }
     const rect=ink.getBoundingClientRect()
     for(const block of ink.children){
      const box=block.getBoundingClientRect()
      offset=box.left-rect.left
      for(const [sec,x] of block.pts)
       anchors.push([Math.min(block.stop,sec),offset+x*block.scale,box.top-rect.top,box.height])
     }
    }catch(e){measure=i;anchors=[];console.error('notation',e);ink.textContent='本小节无法排版，请切换滚动练习核对音符。';return}
   }
   const moved=measure!==i
   measure=i
   if(moved||relayout){
    reflectLoop()
    for(const [n,b] of [...ink.children].entries())b.classList.toggle('now',n===i-first)
   }
   if(!anchors.length)return
   const j=Math.max(0,anchors.findLastIndex(a=>a[0]<=time+.000001)),[a,x,top,height]=anchors[j],[b,y]=anchors[j+1]||[a+1,x]
   const pos=b>a&&anchors[j+1]?.[2]===top?x+Math.max(0,Math.min(1,(time-a)/(b-a)))*(y-x):x
   const inset=chartChords()?.length?height*.15:height*.07
   el('Cursor').style.top=top+inset+'px'
   el('Cursor').style.height=height*.93-inset+'px'
   if((relayout||time!==lastDraw||run)&&(top<paper.scrollTop-1||top+height>paper.scrollTop+paper.clientHeight+1))paper.scrollTop=top
   el('Cursor').style.transform='translateX('+pos+'px)'
   if((relayout||run||time!==lastDraw)&&(pos>paper.scrollLeft+paper.clientWidth-36||pos<paper.scrollLeft))paper.scrollLeft=pos-paper.clientWidth*.25
   lastDraw=time
   const chord=levelsDB.chords?.find(g=>time+.000001>=g[0]&&time+.000001<g[1])
   el('Beat').textContent='和弦估计 '+(chord?.[2]||'—')
   el('Position').textContent=''
  }
  function overviewDraw(canvas,p,time){
   const w=canvas.clientWidth,h=42+71*overviewKeys().length,ratio=devicePixelRatio||1
   if(canvas.h!==h||canvas.w!==w){
    canvas.width=w*ratio;canvas.height=h*ratio;canvas.style.height=h+'px';canvas.w=w;canvas.h=h
   }
   p.setTransform(ratio,0,0,ratio,0,0);p.fillStyle='#10111f';p.fillRect(0,0,w,h)
   const span=+el('Scale').value*.5
   px=(w-94)/span;from=time-span*.22
   const x=t=>94+(t-from)*px
   function label(s,l,y,c){p.fillStyle=c;p.font='600 12px "Segoe UI",sans-serif';p.fillText(s,l,y)}
   label('总谱',14,24,'#a8a4c6')
   overviewKeys().forEach((k,j)=>{
    const y=40+j*71,c=colors[j]
    p.fillStyle=k===keyNow()?'#272943':j%2?'#19192c':'#141525';p.fillRect(0,y,w,70)
    p.fillStyle=c;p.fillRect(0,y+8,3,54)
    label(stems[k].split(' /')[0].replace('吉他 · 左侧','左吉他').replace('吉他 · 右侧','右吉他'),14,y+31,c)
    label(metaNotes[k].length+' 音',14,y+50,'#a4a1be')
   })
   p.save();p.beginPath();p.rect(94,0,w-94,h);p.clip()
   let prev=-60
   for(const [s,a] of grid(from,from+span)){
    const l=x(s);p.fillStyle=a===2?'#fd91be':a?'#64bea8':'#383850';p.fillRect(l,30,1,h)
    if(l>prev+52){label(s.toFixed(2),l+4,35,'#aaa8c5');prev=l}
   }
   for(const [s,e,ch] of levelsDB.chords)if(e>=from&&s<from+span)label(ch,Math.max(98,x(s)+4),15,'#ffc2e4')
   overviewKeys().forEach((k,j)=>{
    const top=40+71*j,c=colors[j],strings=tuning(k)
    const count=strings?.length||(k==='drums'?3:0)
    if(count)for(let line=0;line<count;line++){
     p.fillStyle='#33344c';p.fillRect(94,top+10+line*50/(count-1),w,1)
    }
    for(const [s,d,n,i,f,tech] of metaNotes[k]){
     if(s>from+span)break
     if(s+d<from)continue
     const l=x(s),width=Math.max(4,d*px)
     const row=strings?i:k==='drums'?[42,38,36].indexOf(n):0
     const y=top+10+(count?row*50/(count-1):Math.max(0,Math.min(50,(90-n)*.9)))
     p.fillStyle=s<=time&&s+d>time?'#fff':c
     p.fillRect(l,y-2,width,4)
     if(strings||k==='drums'){
      p.fillStyle='#19192c';p.fillRect(l-4,y-5,14,10)
      label(strings?String(f)+(tech||''):n===42?'×':'●',l-3,y+4,c)
     }else if(width>32)label(noteName(n),l,y-3,c)
    }
   })
   p.fillStyle='#70efd5';p.fillRect(x(time),18,2,h)
   p.restore()
  }
  el('Overview').onclick=()=>{
   overview=!overview
   syncView()
   if(overview&&editing)el('Edit').click()
   el('Overview').textContent=overview?'返回分谱':'乐队总谱'
   el('Overview').setAttribute('aria-pressed',overview)
   if(overview)d.querySelector('details').open=false
   d.classList.toggle('scoreMode',overview);refreshCount()
   lastDraw=-1
  }
  function gesture(row){
   if(!row||row.length>5)return ''
   const hint=levelsDB.gestures?.[keyNow()]?.[Math.round(row[0]*40)+':'+row[3]]
   return hint==='up'?'↗':hint==='down'?'↘':hint==='vibrato'?'~':''
  }
  function clearEditor(){
   el('Choices').hidden=true;selected=null;el('Editor').hidden=true;targets=[];lastDraw=-1
  }
  el('Edit').onclick=()=>{
   if(overview)el('Overview').click()
   editing=!editing;clearEditor();syncView()
   if(editing){pause();stopCoach()}
   el('Edit').setAttribute('aria-pressed',editing)
   el('Edit').textContent=editing?'完成校谱':'校谱'
   el('EditHelp').hidden=!editing
  }
  function editAt(row,time,y){
   pause()
   selected=row
   const key=keyNow(),tune=tuning(key),drum=key==='drums'
   const i=Math.min((tune?.length||3)-1,Math.max(0,Math.round((y-64)/25)))
   el('Editor').hidden=false
   const choices=el('Choices')
   choices.hidden=!row||!tune
   if(row&&tune){
    choices.textContent='同音换弦 · '+noteName(row[2])
    tune.forEach((base,j)=>{
     const fret=row[2]-base
     if(fret<0||fret>24)return
     const b=document.createElement('button');b.textContent=(j+1)+'弦 '+fret+'品'
     b.disabled=unfiltered[key].some(r=>r!==row&&r[3]===j&&r[0]<row[0]+row[1]-.0001&&row[0]<r[0]+r[1]-.0001)
     b.onclick=()=>{el('String').value=j+1;el('Fret').value=fret}
     choices.append(b)
    })
   }
   el('StringBox').hidden=el('FretBox').hidden=el('TechBox').hidden=!tune
   el('PitchBox').hidden=!!tune||drum;el('DrumBox').hidden=!drum
   el('Start').value=(row?.[0]??time).toFixed(3);el('Length').value=row?.[1]??(drum?.05:.25)
   el('String').max=tune?.length||6;el('String').value=(row?.[3]??i)+1
   el('Fret').value=row?.[4]??0;el('Pitch').value=row?.[2]??60
   el('Drum').value=row?.[2]??[42,38,36][i];el('Tech').value=row?.[5]||''
   const hint=gesture(row)
   el('Gesture').textContent=row?.[6]==='auto'?'已自动标注揉弦，可改为普通':hint==='↗'?'音高上行，核对上滑或推弦':hint==='↘'?'音高下行，请试听':''
   el('Remove').hidden=!row;el('Apply').textContent=row?'应用修改':'补录漏音'
   el('Error').textContent='';lastDraw=-1
  }
  function redrawEdits(key,rows){
   unfiltered[key]=rows
   selectNotes(key);clearEditor();refreshCount()
   resetCoach(audioAt())
   dirty=true;el('Error').textContent=''
   el('Undo').disabled=!undo.length;el('Redo').disabled=!redo.length
   el('ProjectState').textContent='谱面有改动 · 请保存工程'
  }
  function revise(remove){
   const key=keyNow(),tune=tuning(key),rows=unfiltered[key].filter(r=>r!==selected)
   if(!remove){
    const read=id=>el(id).valueAsNumber
    const s=read('Start'),len=read('Length'),i=read('String')-1,f=read('Fret')
    const n=tune?tune[i]+f:key==='drums'?+el('Drum').value:read('Pitch')
    if(!(s>=0&&len>=.01&&s+len<=tracks[0].media.duration+.001))return fail(Error('起音和时长需在本曲范围内'))
    if(tune&&(!Number.isInteger(i)||!tune[i]||!Number.isInteger(f)||f<0||f>24))return fail(Error('请检查弦号与品位（0–24）'))
    if(!Number.isInteger(n)||n<21||n>108)return fail(Error('音高范围为 MIDI 21–108'))
    if(rows.some(r=>(tune?r[3]===i:r[2]===n)&&r[0]<s+len-.0001&&s<r[0]+r[1]-.0001))return fail(Error('与已有同弦或同音事件重叠，请缩短时长或换弦'))
    rows.push(tune?[s,len,n,i,f,el('Tech').value]:[s,len,n])
    rows.sort((a,b)=>a[0]-b[0]||a[2]-b[2])
    if(key!=='drums'&&len<+el('Detail').value){el('Detail').value='0';for(const k of scoreKeys)selectNotes(k)}
   }
   undo.push({key,rows:unfiltered[key]});if(undo.length>60)undo.shift();redo=[]
   redrawEdits(key,rows)
  }
  function reverse(src,dest){
   if(!src.length)return
   const {key,rows}=src.pop()
   dest.push({key,rows:unfiltered[key]})
   if(!visible.has(key))el('All').click()
   el('Instrument').value=key;el('Instrument').onchange()
   redrawEdits(key,rows)
  }
  el('Apply').onclick=()=>revise(false)
  el('Remove').onclick=()=>{if(selected)revise(true)}
  el('Cancel').onclick=clearEditor
  el('Undo').onclick=()=>reverse(undo,redo)
  el('Redo').onclick=()=>reverse(redo,undo)
  el('Canvas').onclick=e=>{
   if(!px)return
   const time=Math.max(0,Math.min(tracks[0].media.duration,from+(e.offsetX-(overview?94:55))/px))
   if(overview&&e.offsetY>=40){
    const k=overviewKeys()[Math.floor((e.offsetY-40)/71)]
    if(k){el('Instrument').value=k;el('Instrument').onchange()}
    if(e.offsetX<94){el('Overview').click();return}
   }
   if(!editing||e.offsetY<48)return seek(time)
   const hit=targets.map(([row,x,y])=>[row,Math.hypot(e.offsetX-x,e.offsetY-y)]).sort((a,b)=>a[1]-b[1])[0]
   editAt(hit&&hit[1]<13?hit[0]:null,time,e.offsetY)
  }
  // Local container: fixed magic, little-endian JSON byte count, manifest, eight or eleven WAVs, optional video.
  const extra=['other','harmony','strings','synth','pad'],scoreKeys=['guitar',...lanes,...extra],assets={},magic='ECHOBND1'
  function blobURL(b){const url=URL.createObjectURL(b);urls.push(url);return url}
  function saveProject(){
   const parts=Object.keys(stems).map(k=>assets[k])
   if(assets.video)parts.push(assets.video)
   const snapshot={title:el('Name').textContent,db:levelsDB,notes:unfiltered,changes,bpm,auto,A,B,splitMode,tally,
    time:audioAt(),key:keyNow(),settings:['Rate','Scale','Detail','Lag'].map(id=>el(id).value),
    mixer:tracks.map(t=>[t.media.volume,t.solo,t.mute]),sizes:parts.map(b=>b.size)}
   const data=new TextEncoder().encode(JSON.stringify(snapshot)),header=new DataView(new ArrayBuffer(4))
   if(data.length>32000000)return fail(Error('谱面数据超过工程上限，请分段保存'))
   header.setUint32(0,data.length,true)
   const url=URL.createObjectURL(new Blob([magic,header,data,...parts],{type:'application/octet-stream'}))
   save(url,snapshot.title.slice(0,75).replace(/[\\/:*?"<>|]/g,'_')+'.echoband')
   setTimeout(()=>URL.revokeObjectURL(url),120000)
   el('ProjectState').textContent='已请求保存 · 退出前确认文件已下载'
   dirty=false
  }
  el('ProjectSave').onclick=saveProject
  el('ProjectOpen').onclick=()=>el('ProjectFile').click()
  async function readProject(src){
   const check=ok=>{if(!ok)throw Error('工程格式错误或文件不完整')}
   check(src.size>=12&&src.size<=1500000000&&await src.slice(0,8).text()===magic)
   const size=new DataView(await src.slice(8,12).arrayBuffer()).getUint32(0,true)
   check(size>0&&size<=32000000)
   let pos=12+size
   const p=JSON.parse(await src.slice(12,pos).text())
   const num=(n,max=601)=>Number.isFinite(n)&&n>=0&&n<=max
   const names=Object.keys(originalStems)
   if(p.db?.extendedMix)names.push('harmony','strings','synth')
   check(Array.isArray(p.sizes)&&[names.length,names.length+1].includes(p.sizes.length)&&p.sizes.every((n,i)=>Number.isSafeInteger(n)&&n>40&&n<=(i===names.length?300000000:180000000)))
   check(p.sizes.reduce((a,b)=>a+b,pos)===src.size)
   check(typeof p.title==='string'&&scoreKeys.includes(p.key)&&num(p.time)&&num(p.bpm,320))
   check((p.A===null||num(p.A))&&(p.B===null||num(p.B)&&p.B>(p.A||0)))
   check(Array.isArray(p.settings)&&p.settings.length===4&&p.settings.every(x=>typeof x==='string'))
   check(['Rate','Scale','Detail'].every((id,i)=>Array.from(el(id).options).some(o=>o.value===p.settings[i]))&&num(+p.settings[3],600))
   check(Array.isArray(p.mixer)&&p.mixer.length===names.length&&p.mixer.every(x=>Array.isArray(x)&&num(x[0],1)))
   check(['hit','miss','wrong','partial'].every(k=>num(p.tally[k],1e8)))
   check(Array.isArray(p.changes)&&p.changes.length<=2000&&p.changes.every(c=>num(c.start)&&num(c.bpm,320)&&c.bpm>=30&&Number.isInteger(c.num)&&c.num>0&&c.num<=32&&[4,8,16].includes(c.den)&&typeof c.meter==='string'&&c.meter.length<=60&&Array.isArray(c.accents)&&c.accents.length<=32))
   const db=p.db
   check(typeof db==='object'&&!Object.hasOwn(db,'__proto__')&&num(db.stereo,1)&&(db.bpm===null||num(db.bpm,320)))
   for(const name of ['beats','chords','tempo','meters'])check(Array.isArray(db[name])&&db[name].length<=10000)
   check(db.beats.every(t=>num(t))&&db.tempo.every(r=>num(r[0])&&num(r[1],320)&&r[1]>=25))
   check(db.chords.every(r=>Array.isArray(r)&&num(r[0])&&num(r[1])&&typeof r[2]==='string'&&r[2].length<40))
   check(db.meters.every(c=>num(c.start)&&num(c.end)&&num(c.downbeat)&&typeof c.meter==='string'))
   for(const k of extra)p.notes[k]??=[]
   for(const k of scoreKeys){
    const tune=tuning(k,db),rows=p.notes[k],standard=tuning(k,{})
    if(standard&&tune?.length===standard.length+1)standard.push(standard.at(-1)-5)
    if(standard)check(Array.isArray(tune)&&tune.length===standard.length&&tune.every((v,i)=>Number.isInteger(v)&&v<=standard[i]&&v>=standard[i]-(i===standard.length-1?5:0)))
    check(Array.isArray(rows)&&rows.length<=80000&&rows.every((r,j)=>Array.isArray(r)&&num(r[0])&&num(r[1])&&r[1]>0&&(!j||rows[j-1][0]<=r[0])&&Number.isInteger(r[2])&&num(r[2],127)&&
     (!tune||(Number.isInteger(r[3])&&Number.isInteger(r[4])&&num(r[4],24)&&tune[r[3]]+r[4]===r[2]&&(!r[5]||typeof r[5]==='string'&&r[5].length<24)))))
   }
   const keys=[...names,'video']
   for(const [i,n] of p.sizes.entries()){
    const part=src.slice(pos,pos+n,i===names.length?'video/mp4':'audio/wav');pos+=n
    if(i<names.length)check(await part.slice(0,4).text()==='RIFF'&&await part.slice(8,12).text()==='WAVE')
    assets[keys[i]]=part
   }
   return p
  }
  el('ProjectFile').onchange=async e=>{
   const src=e.target.files[0]
   if(!src||busy)return
   el('Error').textContent=''
   busy=true
   try{
    retrySource=null;alternatives()
    const p=await readProject(src)
    if(closed)return
    Object.assign(levelsDB,{extendedMix:false,guitars:null,dual:false,tuning:null,fusion:null,rawBpm:null},p.db)
    for(const k of scoreKeys){unfiltered[k]=p.notes[k];selectNotes(k)}
    el('Name').textContent=p.title
    if(assets.video){video.src=blobURL(assets.video);video.hidden=false;video.muted=true;video.onerror=()=>video.hidden=true}
    await mount()
    if(closed)return
    if(p.splitMode&&!el('Split').hidden)el('Split').click()
    tracks.forEach((t,i)=>{
     const [vol,solo,mute]=p.mixer[i]
     const gain=t.row.querySelector('input');gain.value=vol*100;gain.oninput()
     t.solo=!!solo&&!t.row.hidden;t.mute=!!mute
    })
    levels()
    ;['Rate','Scale','Detail','Lag'].forEach((id,i)=>el(id).value=p.settings[i])
    el('Rate').onchange();if(visible.has(p.key))el('Instrument').value=p.key;el('Detail').onchange()
    changes.push(...p.changes);renderMarks();auto=!!p.auto;changeBpm(p.bpm)
    A=p.A;B=p.B
    reflectLoop()
    seek(p.time);tally=p.tally;restored=true
    el('Feedback').textContent='上次练习 · 命中 '+tally.hit+'　部分 '+tally.partial+'　错音 '+tally.wrong+'　漏音 '+tally.miss
    el('ProjectState').textContent='已打开本地工程'
   }catch(err){fail(Error('打开失败，请检查工程是否完整。关闭练习室后可重试。'));el('ProjectFile').value='';if(!tracks.length){busy=false;for(const k of Object.keys(assets))delete assets[k]}}
  }
  async function mount(){
   if(levelsDB.extendedMix)Object.assign(stems,{vocals:'主唱',other:'其余伴奏',harmony:'和声',strings:'弦乐',synth:'合成器'})
   const label=(k,s)=>el('Instrument').querySelector('[value="'+k+'"]').textContent=s
   label('guitar','吉他 · '+tuning('guitar').length+' 弦 TAB')
   label('bass','贝斯 · '+tuning('bass').length+' 弦 TAB')
   if(levelsDB.extendedMix)for(const k of ['vocals','other','harmony','strings','synth'])label(k,stems[k]+' · 估计')
   el('Instrument').querySelector('[value="strings"]').hidden=!levelsDB.extendedMix
   const roleMode=levelsDB.guitars?.mode==='roles'
   stems.left=roleMode?'主音吉他':'吉他 · 左侧'
   stems.right=roleMode?'节奏吉他':'吉他 · 右侧'
   for(const k of ['left','right'])el('Instrument').querySelector('[value="'+k+'"]').textContent=stems[k]+' TAB'
   const loadedTracks=await Promise.allSettled(Object.keys(stems).map(add))
   if(closed)return
   const failed=loadedTracks.find(row=>row.status==='rejected')
   if(failed)throw failed.reason
   tracks.sort((a,b)=>Object.keys(stems).indexOf(a.key)-Object.keys(stems).indexOf(b.key))
   el('Tracks').replaceChildren(...tracks.map(t=>t.row))
   el('ProjectSave').textContent='保存工程 · '+Math.ceil(Object.values(assets).reduce((a,b)=>a+b.size,0)/1048576)+' MB'
   if(!closed){ready();el('Error').textContent=''}
  }
  function changeBpm(v){
   bpm=v?Math.min(320,Math.max(30,Math.round(v*10)/10)):0
   el('Bpm').value=bpm||'';lastDraw=-1
  }
  el('Bpm').oninput=()=>{auto=false}
  el('Bpm').onchange=e=>{dirty=true;auto=false;changeBpm(+e.target.value)}
  el('Factor').onchange=e=>{
   const v=el('Bpm').valueAsNumber*Number(e.target.value);e.target.value=''
   if(!(v>=30&&v<=320))return fail(Error('调整后的速度需在 30–320 BPM 内'))
   dirty=true;auto=false;changeBpm(v);el('Error').textContent=''
  }
  el('Scale').onchange=()=>{lastDraw=-1}
  const visible=new Set()
  let all=false,options=[],detected=new Set()
  const side=k=>k==='left'||k==='right'
  const inactive=k=>side(k)?!splitMode:k==='guitar'&&splitMode
  function detectParts(){
   const keys=Object.keys(stems)
   const loudest=Math.max(-90,...keys.map(k=>Number.isFinite(levelsDB[k])?levelsDB[k]:-120))
   const detected=new Set()
   for(const k of keys){
    const level=levelsDB[k],peak=levelsDB.sustainedDb?.[k],notes=unfiltered[k]
    const sustained=Number.isFinite(peak)&&peak>=Math.max(-47,loudest-24)
    const strong=Number.isFinite(level)&&level>=Math.max(-54,loudest-32)
    const evidence=notes.length>=3||notes.some(r=>r[1]>=.45)
    if((strong||sustained)&&(evidence||(!extra.includes(k)&&level>=Math.max(-42,loudest-17)))||
       (!Number.isFinite(level)&&evidence))detected.add(k)
   }
   // Left and right can be two copies of a single mono guitar.
   if(!detected.has('guitar')||!detected.has('left')||!detected.has('right')||!(levelsDB.stereo>=.10)){
    detected.delete('left');detected.delete('right')
   }
   return detected
  }
  function rowsVisible(){
   for(const t of tracks){
    t.row.hidden=!visible.has(t.key)||inactive(t.key)
    if(t.row.hidden)t.solo=false
   }
   el('Split').hidden=el('Space').hidden=!visible.has('left')||!visible.has('right')
  }
  function filterParts(){
   const previous=keyNow()
   visible.clear()
   for(const o of options)if(all||detected.has(o.value))visible.add(o.value)
   el('Instrument').replaceChildren(...options.filter(o=>visible.has(o.value)))
   if(visible.has(previous))el('Instrument').value=previous
   if(!visible.has('left'))splitMode=false
   el('Split').textContent=splitMode?'合并吉他':'拆分双吉他'
   el('Scores').hidden=!visible.size
   el('Empty').hidden=!!visible.size
   el('All').textContent=all?'只看已识别':'显示全部声部'
   el('All').setAttribute('aria-pressed',all)
   el('Tracks').closest('details').hidden=!visible.size
   rowsVisible()
   lastDraw=-1
  }
  el('All').onclick=()=>{
   if(editing)el('Edit').click()
   if(overview)el('Overview').click()
   all=!all;filterParts();levels()
   if(!visible.size)stopCoach()
   el('Instrument').onchange()
  }
  el('Split').onclick=()=>{
   splitMode=!splitMode
   el('Split').textContent=splitMode?'合并吉他':'拆分双吉他'
   rowsVisible()
   levels()
  }
  el('Jump').onchange=()=>{const b=bars[el('Jump').valueAsNumber-1];if(b)jumpTo(b.start+.00001);else el('Jump').value=measure+1}
  el('Jump').onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
  d.classList.add('reading')
  el('Focus').onclick=()=>el('Focus').setAttribute('aria-pressed',d.classList.toggle('reading'))
  d.addEventListener('keydown',e=>{
   if(!loaded||!tracks.length||!el('Intro').hidden||editing||e.target.matches('input,select,textarea')||e.altKey||e.ctrlKey||e.metaKey)return
   if(!el('Page').hidden&&e.code==='KeyF'&&!e.repeat){e.preventDefault();el('Stand').click()}
   if(!el('Page').hidden&&e.code==='KeyL'&&!e.repeat){e.preventDefault();el('LoopBar').click()}
   if(e.code==='Space'&&!e.target.matches('button')){e.preventDefault();if(!e.repeat)el('Play').click()}
   if(!el('Page').hidden&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();el(e.key==='ArrowLeft'?'Prev':'Next').click()}
  })
  const currentTrack=()=>tracks.find(t=>t.key===keyNow())
  function showSolo(){
   const t=currentTrack()
   el('Solo').disabled=!t
   const solo=t?.solo&&tracks.filter(x=>x.solo).length===1
   el('Solo').setAttribute('aria-pressed',!!solo)
   el('Solo').textContent=solo?'返回混音':'独听此轨'
   el('Weak').textContent=t&&levelsDB[t.key]<-45?'信号弱 · '+levelsDB[t.key]+' dBFS，谱面需核对':!t?'仅谱面':''
  }
  el('Solo').onclick=()=>{
   const t=currentTrack();if(!t)return
   const enable=el('Solo').getAttribute('aria-pressed')!=='true'
   if(t.row.hidden)el('Split').click()
   for(const x of tracks)x.solo=enable&&x===t
   if(enable)t.mute=false
   levels()
  }
  function ready(){
   const main=tracks[0].media,bar=el('Seek')
   const header=d.querySelector('.bandHead')
   header.insertBefore(d.querySelector('.bandProjectBar'),header.lastElementChild)
   options=[...el('Instrument').options].filter(o=>!o.hidden)
   detected=detectParts();filterParts()
   el('Space').textContent=levelsDB.guitars?.mode==='roles'?'主音 / 节奏为估计，齐奏和失真段可能串音':'吉他偏侧能量 '+Math.round(levelsDB.stereo*100)+'%'+(levelsDB.stereo<.1?' · 左右相似，建议合并':'')
   changeBpm(levelsDB.bpm);refreshCount()
   engine.then(()=>{if(!closed){loaded=true;syncView()}}).catch(()=>{pageView=false;syncView();fail(Error('标准谱引擎未加载，请使用滚动练习'))})
   el('Intro').hidden=true;el('Mix').hidden=false;levels()
   bar.max=main.duration;bar.oninput=()=>jumpTo(+bar.value);reflectLoop()
   el('Rate').onchange=()=>{video.playbackRate=+el('Rate').value;tracks.forEach(t=>t.media.playbackRate=video.playbackRate);updateLoop()}
   el('Play').onclick=async()=>{
    if(run)return pause()
    if(editing)el('Edit').click()
    if(playing||stream)return fail(Error('请先暂停 KTV 并关麦'))
    if(main.ended||B!==null&&main.currentTime>=B)seek(B===null?0:A||0)
    run=true;el('Play').textContent='暂停'
    await startStems()
   }
   el('A').onclick=()=>{A=audioAt();B=null;updateLoop()}
   el('B').onclick=()=>{if(audioAt()<(A||0)+.3)return fail(Error('循环至少 0.3 秒'));B=audioAt();reflectLoop();el('Error').textContent='';seek(A||0)}
   el('Clear').onclick=()=>{A=B=null;updateLoop()}
   el('Instrument').onchange=()=>{
    const follow=tracks.some(t=>t.solo)&&el('Solo').getAttribute('aria-pressed')==='true'
    showSolo();if(follow&&!currentTrack()){for(const t of tracks)t.solo=false;levels()}
    if(follow&&currentTrack()&&!currentTrack().solo)el('Solo').click()
    clearEditor()
    const key=keyNow()
    refreshCount()
    el('Txt').hidden=!tuning(key)
    el('Listen').disabled=key==='drums'
    el('Listen').parentElement.hidden=key==='drums'
    if(key==='drums')stopCoach()
    resetCoach(audioAt());draw(audioAt(),true)
   }
   el('Txt').onclick=()=>{
    const key=keyNow(),groups=tabs[key],strings=tuning(key)||[]
    const lines=[key+' | '+tuneText(key),'弦序由高至低 · 数字为品位 · 橙色大跳请核对 · 时间单位秒','H 击弦 / P 勾弦 / B 推弦 / PM 闷音 / TH 右手点触泛音 / PH 人工泛音']
    for(let j=0;j<groups.length;j+=10){
     const part=groups.slice(j,j+10)
     lines.push('', '        '+part.map(g=>g[0].toFixed(3).padEnd(8)).join(''))
     Array.from(strings).forEach((name,i)=>lines.push((i+1)+' '+noteName(tuning(key)[i]).padEnd(4)+'|-'+part.map(g=>((r)=>r?String(r[4])+(r[5]||''):'')(g[2].find(r=>r[3]===i)).padEnd(8,'-')).join('')+'|'))
    }
    lines.push('','起音(s)  时长(s)  弦号  品位  音名  技巧')
    for(const r of metaNotes[key])lines.push([r[0].toFixed(3),r[1].toFixed(3),r[3]+1,r[4],noteName(r[2]),r[5]||'',r[6]==='auto'?'自动估计':'',jumps.has(r)?'大跳待核对':''].join('  '))
    const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/plain'}))
    urls.push(url);save(url,trackName(key)+'.txt')
   }
   async function exportMidi(ensemble){
    const key=keyNow(),parts=ensemble?scoreParts():[{key,rows:metaNotes[key]}]
    if(!parts[0]?.rows?.length)return fail(Error('没有可导出的音符'))
    try{
     const {transcribedMidi}=await import('/band-midi.mjs')
     const data=transcribedMidi(parts,levelsDB,changes,auto,bpm,ensemble)
     const url=URL.createObjectURL(new Blob([data],{type:'audio/midi'}))
     save(url,(ensemble?'EchoParty-'+parts.length+'声部':trackName(key))+'.mid')
     setTimeout(()=>URL.revokeObjectURL(url),60000)
    }catch{fail(Error('MIDI 导出失败，请核对拍号和声部'))}
   }
   el('Midi').onclick=()=>exportMidi(false)
   el('ScoreMidi').onclick=()=>exportMidi(true)
   el('Instrument').onchange()
   const animate=()=>{
    if(closed)return
    if(d.open){playClicks(main);draw(audioAt())}
    drawId=requestAnimationFrame(animate)
   }
   animate()
   timer=setInterval(()=>{
    if(playing||stream){if(run)pause();if(inputStream)stopCoach()}
    if(loopLoading)return
    if(!clockLoop&&run&&B!==null&&main.currentTime>=B){
     seek(A||0,true)
     if(main.paused||el('Seek').dataset.clock!=='media')startStems()
    }else if(!clockLoop&&main.ended&&run)pause()
    const at=audioAt()
    if(document.hidden)playClicks(main)
    if(run&&!clockLoop&&!main.seeking)for(const t of tracks.slice(1))if(!t.media.seeking&&Math.abs(t.media.currentTime-at)>.045)t.media.currentTime=at
    if(run&&!video.hidden&&!video.seeking){
     if(Math.abs(video.currentTime-at)>.09)video.currentTime=at
     if(!clockLoop||clickCtx.currentTime>=clockLoop.begins)playVideo()
    }
    if(Math.abs(+bar.value-at)>.005)bar.value=at
    const clock=fmt(at)+' / '+fmt(main.duration)
    if(el('Time').textContent!==clock)el('Time').textContent=clock
    // draw() is driven by requestAnimationFrame while the dialog is open.
   },40)
  }
  let chosen,retrySource
  const lockSources=locked=>{
   for(const id of ['Roles','GuitarCount','BassCount','Folder','Forget','Versions','Find','Current','ProjectOpen','Choose'])el(id).disabled=locked
  }
  function restoreIntro(){
   if(d.classList.contains('stand'))stand(false)
   pause();loopEngine?.clear()
   for(const t of tracks.splice(0)){t.media.removeAttribute('src');t.media.load();t.row.remove()}
   video.hidden=true;video.removeAttribute('src');video.load()
   for(const url of urls.splice(0))URL.revokeObjectURL(url)
   for(const k of Object.keys(assets))delete assets[k]
   el('Mix').prepend(d.querySelector('.bandProjectBar'))
   el('Intro').hidden=false;el('Mix').hidden=el('Progress').hidden=el('Steps').hidden=true
   busy=false;lockSources(false)
  }
  function showSteps(stage){
   const steps=el('Steps')
   steps.hidden=false
   if(steps.dataset.stage===String(stage))return
   steps.dataset.stage=String(stage)
   Array.from(steps.children).forEach((step,i)=>step.className=i<stage?'done':i===stage?'active':'')
  }
  function alternatives(choices=[]){
   const list=el('Alternatives')
   list.replaceChildren();list.hidden=!choices.length
   let n=0
   function append(){
    const until=Math.min(n+6,choices.length)
    for(;n<until;n++){
     const {handle,album,file}=choices[n],b=document.createElement('button')
     b.textContent=[handle.name,album,file&&(file.size/1e6).toFixed(1)+' MB'].filter(Boolean).join(' · ')
     b.onclick=()=>{if(processing||busy)return;selectedFiles.set(item,handle);acquire()}
     list.append(b)
    }
    if(n<choices.length){
     const more=document.createElement('button');more.textContent='更多版本'
     more.onclick=()=>{more.remove();append()};list.append(more)
    }
   }
   append()
  }
  el('File').onchange=()=>{
   const file=el('File').files[0]
   el('File').value=''
   if(!file)return
   if(el('Choose').disabled){chosen=file;el('Selected').textContent=file.name;return}
   analyze(file)
  }
  // OS drag-and-drop never supplies a local path to the room or its guests.
  d.addEventListener('dragover',e=>{
   if(!e.dataTransfer.types.includes('Files'))return
   e.preventDefault()
   e.dataTransfer.dropEffect=busy||processing?'none':'copy'
   if(!busy&&!processing)d.classList.add('dropReady')
  })
  d.addEventListener('dragleave',e=>{if(!d.contains(e.relatedTarget))d.classList.remove('dropReady')})
  d.addEventListener('drop',e=>{
   e.preventDefault();e.stopPropagation();d.classList.remove('dropReady')
   if(busy||processing)return
   const files=e.dataTransfer.files
   if(files.length!==1)return fail(Error('请一次拖入一个音频、MP4 或 .echoband 工程。'))
   const project=/\.echoband$/i.test(files[0].name)
   if(!project&&!/\.(mp3|flac|wav|m4a|mp4)$/i.test(files[0].name))return fail(Error('支持 WAV、FLAC、MP3、M4A、MP4 和 .echoband。'))
   const field=el(project?'ProjectFile':'File')
   field.files=files;field.onchange({target:field})
  })
  if(pick)el('File').click()
  async function analyze(src){
   if(!src||busy||closed||processing)return
   if(!src.size||src.size>300000000)return fail(Error('音轨为空或超过 300 MB'))
   retrySource=null;chosen=null;alternatives()
   el('Selected').textContent=item?.title||src.name||'练习音轨'
   showSteps(0);el('Progress').value=0;el('Hint').textContent='正在读取音轨…'
   if(src.type.startsWith('video/')||/\.mp4$/i.test(src.name||'')){
    assets.video=src;video.src=URL.createObjectURL(src);urls.push(video.src);video.muted=true;video.hidden=false
    video.onerror=()=>{video.hidden=true}
   }
   processing=true;el('Background').hidden=false;el('Exit').textContent='取消任务'
   lockSources(true)
   el('Retry').hidden=true;busy=true;el('Error').textContent=''
   el('Progress').hidden=false;el('Name').textContent=item?.title||src.name||'练习音轨'
   try{
    const data=new FormData();data.append('guitars',el('Roles').value);data.append('guitarCount',el('GuitarCount').value);data.append('bassCount',el('BassCount').value);data.append('audio',src)
    job=(await (await call('start','POST',data,abort.signal)).json()).id
    if(closed)return release()
    while(!closed){
     const {progress,error,levels:db,engine,reason,pitchDone,pitchTotal,pitchRetry,pitchFallback}=await (await call(job,'GET',null,abort.signal)).json()
     if(closed)return
     showSteps(progress<5?0:progress<65?1:progress<94?2:3)
     if(error)throw Error(error)
     const processor=engine==='cuda'?'GPU':engine==='cpu'?({busy:'显卡繁忙 · 使用 CPU',slow:'显卡等待过久 · 已切到 CPU',retry:'显卡不可用 · 已切到 CPU'}[reason]||'CPU'):''
     const phase=progress<5?'解码音频':progress<55?'六轨分离'+(processor?' · '+processor:' · 正在加载模型'):progress<60?'区分两把吉他':progress<65?'分析和声、弦乐与合成器':progress<94?'识别音符'+(pitchTotal?' · '+pitchDone+'/'+pitchTotal+' 声部':'')+(pitchRetry?' · 串行重试':''):progress<100?(pitchFallback?'单模型分析与编排指法':'融合音符与编排指法'):'整理谱面'
     badge(progress+'%');el('Progress').value=progress;el('Hint').textContent=phase+'　'+progress+'%'
     if(progress===100){Object.assign(levelsDB,{extendedMix:false,guitars:null,dual:false,tuning:null,fusion:null,rawBpm:null},db);break}
     await wait(500)
    }
    if(closed)return
    await Promise.all(scoreKeys.map(async k=>{
     unfiltered[k]=await (await call(job+'/'+k+'.tab.json','GET',null,abort.signal)).json()
     selectNotes(k)
    }))
    if(closed)return
    await mount()
    // All media and notation are now resident as local blobs and parsed notes.
    release()
    if(!closed)badge('已完成')
   }catch(e){
    await release()
    if(closed)return
    restoreIntro();retrySource=src
    fail(e);badge('待重试')
    el('Retry').textContent='重试分析';el('Retry').hidden=false
    el('Hint').textContent='已保留所选音轨，可直接重试或更换文件。'
   }
   finally{processing=false;el('Background').hidden=true;el('Exit').textContent='返回 KTV　×'}
  }
  el('Folder').hidden=!window.showDirectoryPicker
  library('get',folderKey()).then(dir=>{if(dir)el('Forget').hidden=false}).catch(()=>{})
  el('Versions').hidden=!hasVersions()
  el('Versions').onclick=()=>{
   forgetVersions();el('Versions').hidden=true
   el('Hint').textContent='已清除本次的版本选择，下次遇到同名文件会重新询问。'
  }
  el('Forget').onclick=async()=>{
   await library('delete',folderKey());forgetVersions();el('Versions').hidden=el('Forget').hidden=true;el('Hint').textContent='已断开曲库，原文件保留'
  }
  el('Folder').onclick=async()=>{
   try{
    await connectLibrary();el('Forget').hidden=false;el('Versions').hidden=true
    el('Hint').textContent='已连接曲库 · 包含子目录，在线文件由同步盘按需下载'
    if(item&&!busy&&!el('Choose').disabled)await acquire()
   }catch(e){if(e.name!=='AbortError')el('Hint').textContent='无法连接目录，请选择本机音频'}
  }
  el('Retry').onclick=()=>retrySource?analyze(retrySource):acquire(true)
  async function acquire(requestRead=false){
   if(processing||closed||busy)return
   retrySource=null;alternatives()
   el('Retry').textContent='重新获取'
   const controls=['Choose','Folder','ProjectOpen','Find','Forget','Versions','Current']
   const report=(text,pct)=>{
    if(closed)return
    el('Progress').hidden=pct==null
    if(pct!=null)el('Progress').value=pct
    el('Hint').textContent=text+(pct==null?'':' · '+pct+'%')
    badge(pct==null?'匹配中':'取回 '+pct+'%')
   }
   processing=true;el('Background').hidden=false;el('Exit').textContent='取消任务'
   el('Retry').hidden=true;el('Error').textContent=''
   controls.forEach(k=>el(k).disabled=true)
   showSteps(0);report('正在匹配已授权曲库和当前缓存…')
   let src
   try{
    if(requestRead){
     try{
      const dir=await library('get',folderKey())
      if(!closed&&dir&&await dir.queryPermission({mode:'read'})!=='granted')await dir.requestPermission({mode:'read'})
     }catch{}
    }
    if(closed)return
    src=await resolve(item,abort.signal,report)
    if(!src)throw new TrackIssue('没有找到这版的完整音轨。只有在线播放信息时，请连接存放音频的本机或同步盘文件夹，连接后会自动继续。')
    if(!src.size||src.size>300000000)throw new TrackIssue('音轨为空或超过 300 MB。')
   }catch(e){
    if(closed)return
    el('Steps').hidden=true
    report(e instanceof TrackIssue?e.message:'无法取回文件，请检查同步盘连接和读取权限后重试。')
    if(e instanceof TrackIssue)alternatives(e.choices)
    if(item&&(e instanceof TrackIssue||e.name==='NotFoundError'))selectedFiles.delete(item)
    el('Retry').hidden=false;badge('需处理')
    return
   }finally{
    processing=false;el('Background').hidden=true;el('Exit').textContent='返回 KTV　×'
    controls.forEach(k=>el(k).disabled=false)
   }
   if(!closed&&!busy){
    el('Progress').value=0;report('音轨已就绪，正在开始分轨…')
    const task=analyze(src)
    if((playing||stream)&&processing&&d.open)el('Background').click()
    return task
   }
  }
  async function setup(){
   try{
    while(!closed){
     const st=await (await call('status')).json()
     if(closed||busy)return
     el('Install').hidden=st.installing||st.available||!st.supported
     if(!st.supported&&!st.available){
      el('Hint').textContent='本机可打开已保存的练习工程。新音频分析请使用 Windows x64 桌面版。'
      el('Current').hidden=el('Folder').hidden=el('Find').hidden=el('Roles').disabled=true
      return
     }
     if(st.available){
      el('Current').disabled=el('Choose').disabled=false;el('Hint').textContent='可拖入音频、MP4 或练习工程 · 音视频最长 10 分钟，最大 300 MB'
      if(chosen)await analyze(chosen)
      else if(item)await acquire()
      return
     }
     if(!st.installing){el('Hint').textContent=st.issue||'首次安装下载约 410 MB，建议预留 3 GB 空间。仅需一次。';return}
     el('Hint').textContent='正在下载、校验并测试 CPU 模型　'+st.progress+'%'
     await wait(1000)
    }
   }catch(e){fail(e)}
  }
  el('Install').onclick=async()=>{try{await call('install','POST');setup()}catch(e){fail(e)}}
  setup()
 }
})()
