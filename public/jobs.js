function prepareSong(x,opts,fb,signal){
 const task=prepareKtvSong(x,opts,fb,signal)
 window.trackPracticeSource?.(x,task)
 return task
}
async function prepareKtvSong(x,opts,fb,signal){
 let {file,stem,visual,lrc,ai,keep,matched,bvSelect}=opts
 const song={...x}
 if(x.id&&x.mvid&&!file&&!visual&&!bvSelect&&!matched){
  try{
   fb.textContent='网易云 MV …'
   const stop=AbortSignal.any([signal,AbortSignal.timeout(90000)])
   const info=await (await fetch('/net-mv/'+x.mvid,{signal:stop})).json()
   if(!info.url||info.size>300000000||!opts.official&&Math.abs(info.duration-x.duration)>5)throw Error()
   const response=await fetch(info.url,{signal:stop,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
   if(!response.ok||Number(response.headers.get('content-length'))>300000000)throw Error()
   const clip=await response.blob()
   if(!clip.size||clip.size>300000000||info.size&&clip.size!==info.size)throw Error()
   const video=new File([clip],'NetEase-MV.mp4',{type:'video/mp4'})
   const seconds=await durationOf(video)
   if(!(seconds>0)||Math.abs(seconds-info.duration)>3)throw Error()
   file=video;song.video=true;song.fromNet=true;bvSelect={value:''}
  }catch{
   signal.throwIfAborted()
   if(opts.official)throw Error(L('网易云 MV 不可用，请改选 B 站或纯音频','網易雲 MV 暫不可用','NetEase MV を取得できません','NetEase MV unavailable. Try Bilibili or audio only.'))
  }
 }
 const meta=x.id?Promise.all([
 !lrc&&!x.lrc?getWords(x.id,signal).then(words=>Object.assign(song,words).lrc).catch(()=>''):'',
 matched||(!bvSelect?matchingVideos(x):null),
 songArt(x,signal).then(pic=>{if(pic)song.pic=pic})
 ]).catch(()=>[]):null
 if(lrc){song.lrc=await lrc.text();delete song.lyricId;delete song.reading;delete song.cc}
 let download
 if(file?.type.startsWith('video/')){
 song.duration=await durationOf(file)
 if(!visual)window.rememberPracticeSource?.(x,file)
 if(visual)throw Error('Select one MV')
 
 }else if(file||x.id){
 try{
 if(!file){
 fb.textContent=L('下载歌曲…','下載緊…','ダウンロード中','Downloading…')
 let res=await fetch('/music/'+x.id,{priority:fb.priority||'auto',signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])})
 if(!res.ok)throw Error(noAudio)
 download=await res.blob()
 }else download=file
 signal.throwIfAborted()
 const duration=await durationOf(download)
 if(!file&&x.duration>60&&duration<x.duration*.7)throw Error(noAudio)
 song.duration=duration
 if(duration<=600)window.rememberPracticeSource?.(x,download)
 }catch(error){
 signal.throwIfAborted()
 if(file||!meta)throw error
 download=null
 fb.textContent=L('正在匹配 B 站音源…','配對 B 站音源…','動画を検索中…','Finding a video…')
 const [lyrics,match]=await meta
 signal.throwIfAborted()
 if(lyrics)song.lrc=lyrics
 const bv=bvSelect?bvSelect.value:match?.best?.bv
 const hit=match?.list?.find(v=>v.bv===bv)
 if(!bv||visual)throw Object.assign(Error(L('网易云无完整音频，请换源','網易雲無完整音訊','音源を変更してください','Try another source')),{track:song})
 delete song.id;delete song.biliMV
 song.bv=bv;song.duration=hit?.duration||song.duration
 }
 if(song.duration>3600)throw Error('60 min max')
 }
 if(meta&&!song.bv){
 let [lyrics,match]=await meta
 if(lyrics)song.lrc=lyrics
 if(!visual&&!file?.type.startsWith('video/'))song.biliMV=bvSelect?bvSelect.value:match?.best?.bv
 }
 if(song.bv){
  fb.textContent=song.skipLyrics||song.lrc?L('准备视频音轨…','準備影片音軌…','音声を準備中','Preparing video audio…'):L('匹配视频音轨和网易云歌词…','配對音軌同歌詞…','音声と歌詞を検索中','Matching audio and lyrics…')
  if(file){song.biliMV=song.bv}
  else download=await videoMaterials(song,fb,signal,false)
 }else if(file&&opts.lookup&&!song.lrc&&!song.id){
  song.duration=await durationOf(file)
  await videoMaterials(song,fb,signal,false)
 }
 if(visual){if(x.bv&&!file)throw Error('Bilibili + MV');await durationOf(visual)}
 signal.throwIfAborted()
 if(ai&&stem){
 try{
 let ref=await ctx.decodeAudioData(await stem.arrayBuffer())
 if(ref.duration>1200)throw Error('20 min max')
 song.vocalGuide=true;song.notes=await extract(ref,v=>fb.textContent=L('分析旋律 ','分析旋律 ','解析中 ','Melody ')+Math.round(v*100)+'%',signal)
 }catch(e){signal.throwIfAborted();if(stem)throw e}
 }
 signal.throwIfAborted()
 if(!file&&song.biliAudio&&keep){
  try{
   const response=await fetch('/audio/'+song.file,{signal})
   if(response.ok)file=new File([await response.blob()],song.title+'.m4a',{type:'audio/mp4'})
  }catch{signal.throwIfAborted()}
  if(file){try{await saveSong({...song,file:undefined},file,visual)}catch{statusCacheError(fb)};file=null}
 }
 if(!file&&download&&keep){song.fromNet=true;file=new File([download],song.title+'.mp3',{type:download.type.split(';')[0]})}
 if(keep&&(file||song.bv))try{await saveSong(song,file,visual)}catch{statusCacheError(fb)}
 if(file){if(song.fromNet&&song.id)song.catalogId=song.id;song.file=await uploadMedia(file,fb,signal);delete song.id;delete song.bv}
 if(visual)song.mv=await uploadMedia(visual,fb,signal)
 if(download&&song.id)onlineMedia.set(String(song.id),download)
 if(file||download)window.rememberPracticeSource?.(song.biliAudio||song.bv?song:x,file||download)
 return song
}
const onlineMedia=new Map()
function statusCacheError(fb){fb.textContent=L('缓存失败，继续点歌','儲存失敗','保存不可','Cache unavailable')}
async function matchingVideos(x){
 const params=new URLSearchParams({q:x.title+' '+x.artist,title:x.title,artist:x.artist,duration:x.duration})
 const videos=new Map()
 const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const title=normalize(x.title),artist=normalize(x.artist)
 function addRows(rows){
  if(Array.isArray(rows))for(const v of rows){
   if(!v?.bv||!v.title||videos.has(v.bv))continue
   videos.set(v.bv,{...v,rank:songRelevance(v,x.title,x.artist,x.duration)})
  }
  const list=[...videos.values()].sort((a,b)=>b.rank-a.rank)
  const best=list.find(v=>{
   const text=normalize(v.title)
   return title&&artist&&text.includes(title)&&(text.includes(artist)||normalize(v.author).includes(artist))&&x.duration>0&&Math.abs(v.duration-x.duration)<=5&&!/翻唱|改编|改編|混剪|remix|reaction|cover|伴奏|鼓谱|\blive\b|钢琴/i.test(v.title)
  })
  return {list,best}
 }
 let match=addRows(await get('/videos?'+params).catch(()=>[]))
 if(!match.best&&title){
  const fallback=await fetch('/watch-search?'+new URLSearchParams({q:x.title,page:1}),{signal:AbortSignal.timeout(4500)}).then(r=>r.json()).catch(()=>null)
  match=addRows(fallback?.items)
 }
 return match
}
function initLayout(){
 if((window.echoMac||window.chrome?.webview))document.documentElement.classList.add('native')
 $('panel').onclick=()=>document.body.classList.toggle('showPanel')
 $('closePanel').onclick=()=>document.body.classList.remove('showPanel')
 $('taskStatus').onclick=()=>{document.body.classList.add('showPanel');$('lineupScroll').scrollTop=0;document.querySelector('.songRow.loading')?.scrollIntoView({block:'nearest'})}
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open)document.body.classList.remove('showPanel')})
 $('quickAdd').onclick=songbook
}
