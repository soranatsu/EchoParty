let albumUid,albumLines,albumRow,readings=new Map()
function updateAlbum(){
 syncCantonese()
 const album=!!t&&!$('stage').classList.contains('cinema')
 $('stage').classList.toggle('albumMode',album)
 $('albumSide').hidden=!album
 if(albumUid!==t?.uid||albumLines!==lines){
  albumUid=t?.uid;albumLines=lines;albumRow=null
  readings=new Map(parse(t?.reading||''))
 }
 if(!album)return
 $('albumTitle').textContent=t.title
 $('albumBy').textContent=t.artist||songSource(t)
 const img=$('albumArt').querySelector('img')
 if(img.dataset.url!==(t.pic||'')){
  img.hidden=true;img.dataset.url=t.pic||''
  img.onload=()=>img.hidden=false;img.onerror=()=>img.hidden=true
  if(t.pic)img.src=t.pic;else img.removeAttribute('src')
 }
}
let albumMotion=[],albumClock
function paintAlbum(j,tag,clock){
 const advance=clock-albumClock
 albumClock=clock
 for(const anim of albumMotion){
  if(Math.abs(advance)>.45||!$('stage').classList.contains('albumMode'))anim.cancel()
  else if(!playing&&anim.playState==='running')anim.pause()
  else if(playing&&anim.playState==='paused')anim.play()
 }
 albumMotion=albumMotion.filter(a=>a.playState==='running'||a.playState==='paused')
 const stack=$('wordStack'),mode=$('stage').classList.contains('cinema')
 const key=j+':'+mode
 if(albumRow===key)return
 const step=playing&&advance>=0&&advance<.35&&albumRow===(j-1)+':false'
 for(const anim of albumMotion)anim.cancel()
 albumMotion=[]
 albumRow=key
 const clean=i=>(lines[i]?.[1]||'').replace(tag,'')
 for(const [id,i] of [['prior2',j-2],['prior',j-1],['following',j+2]])$(id).textContent=clean(i)
 stack.classList.toggle('swap',mode&&!!(j%2))
 stack.classList.toggle('duo',mode&&lines.length>0)
 if(!mode&&!cantoneseOn){
  for(const el of stack.querySelectorAll('[data-sound]'))el.removeAttribute('data-sound')
 }
 if(!mode||!lines.length){
  for(const id of ['line','next']){$(id).classList.remove('withKana');$(id).scrollLeft=0}
 }
 if((mode||cantoneseOn)&&lines.length){
  annotateRow($('line'),clean(j),readings.get(lines[j]?.[0]))
  annotateRow($('next'),clean(j+1),readings.get(lines[j+1]?.[0]))
 }
 if(step&&!mode&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
  slideAlbumRows(j)
}
function slideAlbumRows(j){
 // Map each phrase back to its previous slot, using actual responsive row heights.
 const rows=['prior2','prior','line','next','following'].map(id=>{
  const node=$(id),rect=node.getBoundingClientRect(),css=getComputedStyle(node)
  return {node,y:rect.top+rect.height/2,size:parseFloat(css.fontSize),opacity:Number(css.opacity),visible:rect.height>0&&css.visibility!=='hidden'}
 }).filter(r=>r.visible)
 if(rows.length<2)return
 const duration=Math.max(100,Math.min(420,((lines[j+1]?.[0]??Infinity)-lines[j][0])*650))
 albumMotion=rows.map((r,i)=>{
  const from=rows[i+1],dy=from?from.y-r.y:r.y-rows[i-1].y
  return r.node.animate([
   {transform:'translateY('+dy+'px) scale('+(from?from.size/r.size:1)+')',opacity:from?.opacity??0},
   {transform:'translateY(0) scale(1)',opacity:r.opacity}
  ],{duration,easing:'cubic-bezier(.22,.68,.26,1)'})
 })
}
function initParts(){
 const bar=document.createElement('div')
 bar.id='songParts';bar.hidden=true
 bar.innerHTML='<button id="wordsBtn"></button><button id="notesBtn"></button><button id="cantoneseSong"></button>'
 $('keyBar').after(bar)
 $('cantoneseSong').onclick=toggleCantonese
 $('wordsBtn').onclick=completeSong
 $('notesBtn').onclick=completeSong
}
function paintParts(){
 if(!$('songParts'))return
 $('songParts').hidden=!t||t.demo
 if(!t||t.demo)return
 const words=lines.some(x=>x[1])
 const active=!!t.notes?.length
 const running=!active&&a.hasSeparator&&canSeparate(t)
 const w=words&&t.cc?captionName(t.cc==='ai')+' ✓':words?L('歌词','歌詞','歌詞','Lyrics')+(t.lyricId?L(' · 网易云',' · 網易雲',' · NetEase',' · NetEase'):'')+' ✓':L('＋ 补歌词','＋ 歌詞','＋ 歌詞','＋ Lyrics')
 const n=active?(t.suppliedGuide?L('标准音高','標準音高','ガイド','Guide'):L('人声参考','人聲參考','AI ガイド','AI guide'))+' ✓':running?L('音高分析中','音高分析中','解析中','Analyzing'):t.bv?L('＋ 配音轨','＋ 配音軌','＋ 音声','＋ Audio'):L('＋ 补音高','＋ 補音高','＋ ガイド','＋ Guide')
 for(const [id,text,ok] of [['wordsBtn',w,words],['notesBtn',n,active||running]]){
  const b=$(id);b.textContent=text;b.disabled=!can();b.classList.toggle('missing',!ok)
 }
}
function completeSong(){
 if(!t||!can())return
 const song=t
 modal(song.title,'<form id="findWords"><input id="wordsTerm" required maxlength="100"><button class="primary">'+L('搜网易云歌词','搵網易雲歌詞','歌詞検索','Find lyrics')+'</button></form><div id="picks"></div><div id="repair"><label>'+L('同步歌词 · LRC','同步歌詞 · LRC','歌詞 · LRC','Timed lyrics · LRC')+'<input type="file" accept=".lrc,.txt" id="importWords"></label><label>'+L('同版本独唱干声 · 提取参考音高','同版清唱 · 分析音高','同じ長さのボーカル音声','Aligned solo vocal for guide notes')+'<input type="file" accept="audio/*" id="importGuide"></label><p id="partStatus"></p><button id="addTrack"></button></div>')
 if(song.bv||song.biliMV||song.biliAudio){
  const button=document.createElement('button')
  button.id='useCaptions'
  const language=captionSelector(['fr','ru'])
  button.textContent=L('改用 B 站字幕','改用 B 站字幕','Bilibili 字幕を使う','Use Bilibili subtitles')
  button.onclick=async()=>{button.disabled=language.disabled=true;await loadSongCaptions(song,true,language.value);button.disabled=language.disabled=false}
  $('picks').before(language,button)
 }
 $('wordsTerm').value=songTerm(song)
 const status=$('partStatus'),box=$('picks'),abort=new AbortController(),signal=abort.signal
 dialog.addEventListener('close',()=>abort.abort(),{once:true})
 const current=()=>t?.uid===song.uid&&status.isConnected&&dialog.open&&can()
 const apply=(op,value)=>{if(current()){control(op,value);dialog.close()}}
 const problem=L('没有找到可用的同步歌词','未有同步歌詞','同期歌詞なし','No timed lyrics found')
 $('addTrack').hidden=!song.bv
 $('addTrack').textContent=L('配对本地歌曲音频','配對本機音訊','音声を追加','Pair local audio')
 $('addTrack').onclick=()=>{if(current())pairAudio()}
 $('findWords').onsubmit=async e=>{
  e.preventDefault();box.textContent='…'
  const query=$('wordsTerm').value
  const rows=await get('/find?q='+encodeURIComponent(query)).catch(()=>[])
  if(!current()||$('wordsTerm').value!==query)return
  box.textContent=''
  for(const x of rows.filter(x=>x.id).sort((x,y)=>Math.abs(x.duration-song.duration)-Math.abs(y.duration-song.duration))){
   const b=document.createElement('button')
   b.textContent=x.title+' · '+x.artist+' · '+time(x.duration)
   b.onclick=async()=>{
    status.textContent='…'
    const data=await getWords(x.id,signal).catch(()=>({}))
    if(data.lrc)apply('words',data);else status.textContent=problem
   }
   box.append(b)
  }
  if(!box.children.length)box.textContent=problem
 }
 $('importWords').onchange=async e=>{
  const f=e.target.files[0];if(!f)return
  const lrc=f.size<=1000000?await f.text():''
  if(!parse(lrc).some(x=>x[1])){status.textContent=problem;return}
  apply('words',{lrc})
 }
 $('importGuide').onchange=async e=>{
  const f=e.target.files[0];if(!f)return
  try{
   if(f.size>80000000)throw Error()
   const decoded=await ctx.decodeAudioData(await f.arrayBuffer())
   if(decoded.duration>1200||Math.abs(decoded.duration-song.duration)>6)throw Error()
   const notes=await extract(decoded,p=>status.textContent='Basic Pitch · '+Math.round(100*p)+'%',signal)
   if(!notes.length)throw Error()
   apply('guide',notes)
  }catch{status.textContent=L('请使用同版本、等长的清晰人声','請用同版人聲','同じ長さの歌声が必要です','Choose aligned solo vocals')}
 }
}
