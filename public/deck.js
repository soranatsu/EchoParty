// Shared transport. A seek is committed once, on release, so a drag never reloads the MV.
let dragging=false,deckReady=false
function seekTo(seconds){
 dragging=false
 if(!t?.duration||!can()||!s.connected)return
 if(!Number.isFinite(seconds))return
 const target=seekPreview.begin(Math.max(0,Math.min(t.duration-.05,seconds)))
 control('seek',target)
 wakeVideo()
}
function introTarget(plan){
 if(!t?.duration||!can()||!s.connected||a.autoStart||plan?.entry==null||plan.entry>=t.duration)return null
 const goal=plan.entry-4-(plan.rows.length?offset:0)
 return goal>1&&goal<t.duration?goal:null
}
function showPosition(clock,end,plan){
 const intro=$('skipIntro'),goal=introTarget(plan)
 if(intro)intro.hidden=goal==null||dragging||goal<=(seekPreview.target??clock)+.35
 const value=dragging?Number($('seek').value):seekPreview.target??clock
 const bar=$('seek')
 if(!dragging){
 if(Number(bar.max)!==(end||1))bar.max=end||1
 bar.value=value
 }
 const progress=end?Math.min(100,value/end*100):0
 bar.style.setProperty('--played',progress+'%')
 $('elapsed').textContent=time(value)
 $('duration').textContent=time(end)
 bar.setAttribute('aria-valuetext',time(value)+' / '+time(end))
}
function resetDrag(){
 dragging=false;seekPreview.clear()
}
function placeTransport(){
 const desktop=matchMedia('(min-width:851px)').matches&&!document.fullscreenElement&&!$('stage').classList.contains('theater')
 const parent=desktop?$('transport'):$('controls')
 if($('play').parentElement!==parent)parent.prepend($('reset'),$('play'),$('skip'))
 document.body.classList.toggle('sideDeck',desktop)
}
function initDeck(){
 const skip=document.createElement('button')
 skip.id='skipIntro';skip.hidden=true
 skip.innerHTML=label('skip-forward',L('跳过前奏','跳過前奏','イントロをスキップ','Skip intro'))
 skip.onclick=()=>{
  const target=introTarget(lyricTimeline())
  if(target!=null&&target>mediaClock()+.35)seekTo(target)
 }
 $('stage').append(skip)
 const bar=$('seek')
 const mirror=()=>{
 const b=$('stagePlay')
 b.disabled=$('play').disabled
 b.title=playing?L('暂停','暫停','一時停止','Pause'):L('播放','播放','再生','Play')
 b.setAttribute('aria-label',b.title)
 b.innerHTML=icon(playing?'pause':'play');icons()
 }
 $('stagePlay').onclick=()=>$('play').click()
 $('play').refreshMirror=mirror
 new MutationObserver(mirror).observe($('play'),{attributes:true,attributeFilter:['disabled']})
 mirror()
 bar.setAttribute('aria-label',L('播放进度','播放進度','シーク','Seek'))
 bar.oninput=()=>{dragging=true;wakeVideo()}
 bar.onchange=()=>seekTo(Number(bar.value))
 bar.onpointercancel=bar.onblur=()=>{dragging=false}
 document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||!t||!can()||e.altKey||e.metaKey||e.ctrlKey||dialog.open||e.target.closest('dialog,input,select,textarea,button,[contenteditable]'))return
 if(e.repeat&&e.code==='Space')return
 if(e.code==='Space'){e.preventDefault();$('play').click()}
 if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();seekTo((seekPreview.target??mediaClock())+(e.key==='ArrowRight'?5:-5))}
 })
 $('deck').innerHTML='<div id="transport"></div><div id="tools"><button id="mix"></button><button id="ears"></button><button id="changeMV"></button></div><div id="stemStatus" role="status"></div>'
 for(const [name,by,ic] of [['rewind',-5,'rewind'],['forward',5,'fast-forward']]){
 const b=document.createElement('button')
 b.id=name;b.innerHTML=icon(ic);b.title=(by>0?'+':'')+by+' s';b.setAttribute('aria-label',b.title)
 b.onclick=()=>seekTo((seekPreview.target??mediaClock())+by)
 if(by<0)$('elapsed').before(b);else $('duration').after(b)
 }
 $('reset').append(document.createElement('span'))
 $('reset').lastChild.textContent=L('重唱','再唱','やり直す','Restart')
 $('skip').append(document.createElement('span'))
 $('skip').lastChild.textContent=L('切歌','切歌','次の曲','Next')
 set('changeMV',label('film',L('换 MV','換 MV','映像','MV')),chooseFilm)
 set('ears',label('headphones',L('耳返','耳返','モニター','Monitor')),monitorSettings)
 $('mix').onclick=switchMix
 initKeyPanel()
 initParts()
 for(let [id,ic] of [['ears','headphones'],['mix','audio-lines']]){
 const b=document.createElement('button');b.id=id+'Mini';b.innerHTML=icon(ic)
 b.onclick=()=>$(id).click();$('record').after(b)
 }
 placeTransport()
 window.addEventListener('resize',placeTransport)
 document.addEventListener('fullscreenchange',placeTransport)
 new MutationObserver(placeTransport).observe($('stage'),{attributes:true,attributeFilter:['class']})
 s.on('stemProgress',(uid,percent,lane)=>{
 const song=a?.lineup?.find(x=>x.uid===uid)
 if(!song||song.back)return
 song.percent=percent;song.lane=lane;stemRow(song)
 if(song===t)paintStatus()
 })
 s.on('stems',(uid,percent,notes,back,lane)=>{
 const song=a?.lineup?.find(x=>x.uid===uid)
 if(!song)return
 if(!song.suppliedGuide)notes=cleanGuide(notes)
 Object.assign(song,{percent,notes,back,lane});stemRow(song)
 if(back||percent<0){prepareQueue(false);scheduleStems()}
 if(song===t){noteRange=rangeFor(t.notes||[]);prepareBack();renderDeck()}
 })
 deckReady=true
 icons()
}
function renderDeck(){
 if(!deckReady)return
 $('play').refreshMirror();renderKey()
 const ok=!!t&&can()
 $('forward').disabled=$('rewind').disabled=$('seek').disabled=!ok||!t.duration
 $('changeMV').disabled=!ok||!!(t.bv||t.video||t.mv)
 const hasMix=t?.demo||t?.back
 const caption=t?.backing?L('原唱','原唱','原曲','Original'):L('伴奏','伴奏','伴奏','Backing')
 set('mix',label(t?.backing?'mic-2':'audio-lines',caption))
 $('mix').disabled=!ok
 $('mixMini').disabled=!ok
 const monitor=L('耳返','耳返','モニター','Monitor')
 $('earsMini').title=monitor
 $('mixMini').title=caption
 for(const id of ['mix','mixMini']){$(id).classList.toggle('on',!!t?.backing);$(id).title=caption}
 for(const id of ['ears','earsMini'])$(id).classList.toggle('on',!!earBus)
 paintStatus()
 icons()
}
function stemRow(song){
 const el=$('job-'+song.uid)
 if(!el)return
 el.textContent=song!==t&&song.percent>0?(song.back?L('伴奏已就绪','伴奏就緒','伴奏準備完了','Backing ready'):L('分离人声','分離人聲','分離中','Separating')+' '+song.percent+'%'):''
 if(song!==t&&!song.back){
  if(song.lane==='queued')el.textContent=L('等待分析','等候分析','解析待ち','Waiting for analysis')
  else if(song.lane==='cpu')el.textContent=L('后台分析','背景分析','並列解析','Background')+' '+song.percent+'%'
  else if(song.percent<0)el.textContent=L('分析未完成','未完成','未完了','Analysis unavailable')
  else if(a.hasSeparator&&canSeparate(song)&&!song.percent)el.textContent=L('待分析','等候中','待機','Pending')
 }
 el.hidden=!el.textContent
}
function paintStatus(){
 paintParts()
 const hasMix=t?.demo||t?.back
 let info=''
 if(t?.bv)info=L('B 站播放器 · 配对音频可分离人声','B站 · 配對音訊可分離人聲','音声を追加して解析','Add matching audio to separate vocals')
 else if(t&&!hasMix){
 info=t.lane==='queued'?L('等待分析','等候分析','解析待ち','Waiting for analysis'):t.percent>0?L('正在分离人声','分離人聲中','ボーカル分離中','Separating vocals')+'  '+t.percent+'%':
 t.percent===-1?({gpu:'显卡分离失败 · 点伴奏重试',disk:'分离空间不足 · 请检查磁盘',model:'分离组件缺失 · 请检查模型',decode:'无法解码音轨 · 请更换音源',media:'音源未加载 · 点伴奏重试'}[t.lane]||L('分离失败 · 点伴奏重试','分離失敗 · 按伴奏重試','分離失敗 · 再試行','Separation failed · retry')):
 (!a.hasSeparator||t.percent===-2)?L('点伴奏可配对本地文件','按伴奏配對檔案','伴奏ファイルを追加','Tap Backing to add a track'):
 L('准备分析人声','準備分析人聲','解析準備中','Preparing analysis')
 }else if(t){
 info=(t.backing?L('伴奏中','伴奏中','伴奏','Backing'):L('原唱中','原唱中','原曲','Original'))+' · '+(t.demo||t.suppliedGuide?L('参考旋律','參考旋律','ガイド','Guide'):t.notes?.length?L('AI 人声音高','AI 人聲音高','AI ボーカル音高','AI vocal pitch'):L('未检测到主唱','未檢出主唱','歌声なし','No vocals detected'))
 }
 if(t?.estimatedGuide&&!hasMix)info=L('混音旋律估计 · 可配对人声轨','混音旋律估計 · 可配對人聲','ミックスから推定','Estimated from the mix')
 if(t?.backing&&!hasMix&&t?.percent>=0)info=L('伴奏就绪后切换','伴奏就緒後切換','準備後に切替','Switch when ready')+' · '+(t.percent||0)+'%'
 if(t?.backing&&t.back&&!backBuffer)info=L('正在加载伴奏','載入伴奏中','伴奏読込中','Loading backing')
 $('stemStatus').textContent=info
 $('stemStatus').hidden=!info
 $('stemStatus').classList.toggle('busy',!!t&&!hasMix&&t.percent>0)
 $('stemStatus').style.setProperty('--done',(t?.percent||0)+'%')
}
function chooseFilm(){
 const song=t
 if(!song||!can())return
 modal(L('更换 MV','更換 MV','映像の選択','Choose MV'),'<form id="pickMV"><input id="newFilm" required><button class="primary" id="applyFilm">'+icon('search')+L('搜索','搜尋','検索','Search')+'</button></form><div id="filmList"></div><button id="noFilm">'+L('仅音频','只播音訊','音声のみ','Audio only')+'</button>')
 const box=$('filmList'),input=$('newFilm')
 input.value=song.title
 input.placeholder=L('歌名、歌手或 BV 号','歌名、歌手或 BV','タイトル / BV','Title, artist or BV')
 const apply=bv=>{if(song.uid===t?.uid)control('film',bv);dialog.close()}
 $('pickMV').onsubmit=e=>{
  e.preventDefault()
  const q=input.value.trim()
  if(q)songVideoSearch(box,q,{select:apply,artist:q===song.title?song.artist:'',duration:song.duration})
 }
 $('noFilm').onclick=()=>apply('')
 $('pickMV').requestSubmit()
}
// Only the host performs separation. Participants receive the same timing and backing track.
const separating=new Set()
const canSeparate=x=>x&&!x.loading&&!x.demo&&!x.bv&&!x.back&&!(x.percent<0)
function stemWindow(){
 if(!a?.hasSeparator||!hostMode||a.people[0]!==me)return []
 return (a.lineup||a.queue).filter(canSeparate).slice(0,3)
}
async function prepareStems(song,entry){
 if(!entry||song.percent>0||separating.has(song.uid))return
 const uid=song.uid,room=a.code
 separating.add(uid)
 try{
  const signal=entry.abort.signal,headers={'x-echo':'host','content-type':'application/octet-stream'}
  let blob
  if(song.file)headers['x-echo-source']='stored'
  else{
   await entry.promise
   if(signal.aborted||!stemWindow().some(x=>x.uid===uid))return
   const res=await fetch(entry.urls[0],{signal})
   if(!res.ok)throw Error('media')
   blob=await res.blob()
  }
  const r=await fetch('/separate/'+room+'/'+uid,{method:'POST',body:blob,headers,signal})
  if(r.status===409){setTimeout(scheduleStems,1200);return}
  if(!r.ok)throw Error(String(r.status))
 }catch(e){
  if(entry.abort.signal.aborted)return
  const current=(a?.lineup||[]).find(q=>q.uid===uid)
  if(current&&!current.back){
   current.percent=e.message==='501'?-2:-1;current.lane=e.message==='media'?'media':'failed';stemRow(current)
   if(t===current)renderDeck()
  }
 }finally{separating.delete(uid)}
}
// Estimate from the song mix only when separated vocals are unavailable.
let estimatingBili=false
const attemptedBiliGuides=new Set()
const canEstimateBili=song=>song&&!song.loading&&!song.notes?.length&&
 (song.biliAudio||song.biliMV&&song.id)&&song.duration>0&&song.duration<=600
async function scheduleBiliGuide(){
 if(!hostMode||a?.people[0]!==me||!ctx||estimatingBili)return
 for(const uid of attemptedBiliGuides)if(!a.queue.some(song=>song.uid===uid))attemptedBiliGuides.delete(uid)
 const song=a.queue.slice(0,2).find(x=>canEstimateBili(x)&&(!a.hasSeparator||x.percent<0)&&!attemptedBiliGuides.has(x.uid))
 const entry=song&&readyMedia.get(song.uid)
 if(!entry)return
 attemptedBiliGuides.add(song.uid)
 estimatingBili=true
 try{
  await entry.promise
  const {signal}=entry.abort
  signal.throwIfAborted()
  const response=await fetch(entry.urls[0],{signal})
  if(!response.ok)return
  const buffer=await ctx.decodeAudioData(await response.arrayBuffer())
  if(buffer.duration>600)return
  const notes=await extract(buffer,()=>{},signal)
  if(!signal.aborted&&notes.length&&a?.queue.some(x=>x.uid===song.uid))s.emit('estimatedGuide',song.uid,notes)
 }catch{}finally{
  estimatingBili=false
  scheduleBiliGuide()
 }
}
function scheduleStems(){
 if(!hostMode||!a)return
 for(const song of stemWindow())prepareStems(song,readyMedia.get(song.uid))
 scheduleBiliGuide()
}
let backBuffer=null,backNode=null,backAt=0,backOffset=0,backRate=1,backLoading='',monitorGain=null
function stopBacking(){
 if(backNode){backNode.stop();backNode.disconnect();backNode=null}
 music.muted=false
}
function clearBacking(){
 stopBacking();backBuffer=null;backLoading=''
}
async function prepareBack(){
 if(!ctx||!t||(!t.back&&!t.demo)||backLoading===t.uid)return
 const uid=backLoading=t.uid
 try{
 let blob
 if(t.demo)blob=practiceBlob([])
 else{
 const r=await fetch('/audio/'+t.back)
 if(!r.ok)throw Error()
 blob=await r.blob()
 }
 const decoded=await ctx.decodeAudioData(await blob.arrayBuffer())
 if(t?.uid!==uid)return
 backBuffer=decoded
 syncBacking();renderDeck()
 }catch{
 if(t?.uid===uid){
 backLoading=''
 if(t.backing)toast(L('伴奏加载失败，继续原唱','伴奏載入失敗','伴奏を読み込めません','Backing unavailable, keeping original'))
 }
 }
}
function syncBacking(){
 if(!t?.backing||!backBuffer||!playing||music.paused||music.ended||music.seeking||music.readyState<3||ctx.state!=='running'){
 if(backNode)stopBacking()
 return
 }
 const at=music.currentTime,now=ctx.currentTime
 if(at>=backBuffer.duration){stopBacking();return}
 if(!monitorGain){monitorGain=ctx.createGain();monitorGain.connect(keyInput||ctx.destination)}
 if(monitorGain.gain.value!==music.volume)monitorGain.gain.value=music.volume
 const elapsed=backOffset+(now-backAt)*backRate
 if(backNode&&Math.abs(elapsed-at)<.085){
 if(music.playbackRate!==backRate){backOffset=elapsed;backAt=now;backNode.playbackRate.value=backRate=music.playbackRate}
 return
 }
 if(backNode){backNode.stop();backNode.disconnect()}
 backNode=ctx.createBufferSource();backNode.buffer=backBuffer;backNode.connect(monitorGain)
 backNode.playbackRate.value=backRate=music.playbackRate
 backOffset=at;backAt=now
 backNode.start(0,at);music.muted=true
}
function switchMix(){
 if(!t||!can())return
 if(t.bv)return pairAudio()
 if(!t.demo&&!t.back&&(!a.hasSeparator||t.percent===-2))return pairAudio(true)
 if(t.demo||t.back||t.percent>=0||t.percent==null){prepareBack();control('backing',!t.backing);return}
 if(t.percent<0&&hostMode){separating.delete(t.uid);t.percent=0;scheduleStems();renderDeck()}
 toast($('stemStatus').textContent)
}
function pairAudio(instrumental=false){
 const song=t
 modal(instrumental?L('添加伴奏','加入伴奏','伴奏追加','Add backing'):L('配对歌曲音频','配對音訊','音声を追加','Pair audio'),'<p>'+(instrumental?L('选择与原唱版本和起始位置一致的伴奏音频。','請揀時間一致嘅伴奏。','同じ長さの伴奏を選択。','Choose a matching instrumental with the same start time.'):L('B 站播放器不提供可分离的音轨。选择同版本的完整音频，可保留视频和歌词并分析人声。','揀同版完整音訊，保留影片同歌詞。','同じバージョンの音声を選択してください。','Choose matching audio to retain the MV and analyze vocals.'))+'</p><input id="pairFile" type="file" accept="audio/*"><button id="pairGo" class="primary">'+L('配对','配對','適用','Apply')+'</button><p id="pairStatus"></p>')
 $('pairGo').onclick=async()=>{
 const file=$('pairFile').files[0],status=$('pairStatus')
 if(!file||t?.uid!==song.uid)return
 $('pairGo').disabled=true
 try{
 const duration=await durationOf(file)
 if(song.duration&&Math.abs(duration-song.duration)>6)throw Error(L('时长不符','時長唔符','長さが違います','Duration mismatch'))
 const id=await uploadMedia(file,status,new AbortController().signal)
 if(t?.uid===song.uid){control(instrumental?'backFile':'pair',id);dialog.close()}
 }catch(e){status.textContent=e.message;if($('pairGo'))$('pairGo').disabled=false}
 }
}

// The ear mix is a parallel, local output only. Capture, recording and uplink remain dry.
let earBus=null,earMode='off',earLevel=.22,earNodes=[]
function stopMonitor(){
 if(earNodes.length){
 try{input.disconnect(earNodes[0])}catch{}
 for(const node of earNodes)node.disconnect()
 }
 earNodes=[];earBus=null;earMode='off'
 for(const id of ['ears','earsMini'])$(id)?.classList.remove('on')
}
function setMonitor(mode){
 stopMonitor()
 if(mode==='off'||!stream||!input)return
 const source=ctx.createGain(),out=ctx.createGain()
 earNodes=[source,out]
 source.connect(out)
 if(mode==='echo'){
 const delay=ctx.createDelay(),feedback=ctx.createGain(),wet=ctx.createGain()
 delay.delayTime.value=.205;feedback.gain.value=.28;wet.gain.value=.33
 source.connect(delay);delay.connect(feedback).connect(delay);delay.connect(wet).connect(out)
 earNodes.push(delay,feedback,wet)
 }else if(mode==='room'||mode==='hall'){
 const hall=mode==='hall',verb=ctx.createConvolver(),wet=ctx.createGain()
 const size=Math.round(ctx.sampleRate*(hall?2.3:.74)),ir=ctx.createBuffer(2,size,ctx.sampleRate)
 for(let ch=0;ch<2;ch++){
 const samples=ir.getChannelData(ch)
 for(let i=Math.round(ctx.sampleRate*.017);i<size;i++)samples[i]=(2*Math.random()-1)*(1-i/size)**3
 }
 verb.buffer=ir;wet.gain.value=hall?.44:.25
 source.connect(verb).connect(wet).connect(out)
 earNodes.push(verb,wet)
 }
 out.gain.value=earLevel
 input.connect(source);out.connect(ctx.destination)
 earBus=out;earMode=mode
 renderDeck()
}
function monitorSettings(){
 const opts=[['off',L('关闭','關閉','オフ','Off')],['dry',L('干声','乾聲','ドライ','Dry')],['room',L('小房间','小房間','ルーム','Room')],['hall',L('音乐厅','音樂廳','ホール','Hall')],['echo',L('舞台回声','舞台回音','エコー','Echo')]]
 modal(L('耳返监听','耳返監聽','モニター','Monitor'),'<p>'+L('请戴上耳机后开启。效果仅在本机播放，录音和好友听到的都是干声。','請戴耳機，效果只喺自己部機播放。','ヘッドホンを使用。効果は自分だけに聞こえます。','Use headphones. Effects are local only, shared and recorded audio stays dry.')+'</p><div id="presets"></div><p><label for="earLevel">'+L('耳返音量','耳返音量','音量','Monitor level')+'</label>　<output id="levelValue"></output></p><input id="earLevel" type="range" min="0" max="0.75" step=".01"><p id="earHint"></p>')
 const presets=$('presets')
 function refresh(){
 for(const b of presets.children)b.setAttribute('aria-pressed',String(b.dataset.mode===earMode))
 $('earHint').textContent=stream?'':L('请先在舞台开麦。播放时，麦克风干声将发送到房间。','先開咪，播放時傳送乾聲到房間。','先にマイクをオンにしてください。再生中は歌声が共有されます。','Enable the mic first. Your voice is shared during playback.')
 }
 for(const [mode,text] of opts){
 const b=document.createElement('button');b.textContent=text;b.dataset.mode=mode
 b.onclick=()=>{setMonitor(mode);refresh()};presets.append(b)
 }
 const level=$('earLevel');level.value=earLevel
 level.oninput=()=>{
 earLevel=Number(level.value)
 $('levelValue').textContent=Math.round(earLevel*100)+'%'
 if(earBus)earBus.gain.setTargetAtTime(earLevel,ctx.currentTime,.015)
 }
 level.oninput();refresh()
}
