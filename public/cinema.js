let lastVideoTime=null,hideTimer=0
function videoSurface(){
 const stage=$('stage'),fit=$('fit')
 const layers=$('layers')
 function layerLabel(){
 layers.textContent=stage.classList.contains('clean')?L('显示歌词','顯示歌詞','歌詞表示','Lyrics'):L('纯 MV','純 MV','映像のみ','MV only')
 }
 layerLabel()
 layers.onclick=()=>{stage.classList.toggle('clean');layerLabel();wakeVideo()}
 $('listen').textContent=L('点击开启声音','撳一下開聲','タップで音声オン','Tap for sound')
 $('listen').hidden=!location.hash
 setInterval(checkPlayback,400)
 const labelFit=()=>{
 const contained=stage.classList.contains('contain')
 fit.textContent=contained?L('铺满画面','鋪滿','拡大','Fill'):L('完整画面','完整畫面','全体','Fit')
 fit.title=fit.textContent
 }
 stage.classList.toggle('contain',localStorage.movieFit!=='cover')
 labelFit()
 fit.onclick=()=>{
 localStorage.movieFit=stage.classList.toggle('contain')?'contain':'cover'
 labelFit();wakeVideo()
 }
 for(let name of ['pointermove','pointerdown','focusin','keydown'])stage.addEventListener(name,wakeVideo)
 function fullIcon(){
  const active=document.fullscreenElement||stage.classList.contains('theater')
  const b=$('full')
  b.title=active?L('退出全屏','退出全屏','全画面を終了','Exit fullscreen'):L('全屏','全屏','全画面','Fullscreen')
  b.setAttribute('aria-label',b.title)
  b.innerHTML=icon(active?'minimize':'maximize');icons();wakeVideo()
 }
 fullIcon()
 document.addEventListener('fullscreenchange',fullIcon)
 const changes=new MutationObserver(()=>{if(stage.classList.contains('theater')!==Boolean(stage.dataset.expanded)){
  stage.dataset.expanded=stage.classList.contains('theater')?'1':'';fullIcon()
 }})
 changes.observe(stage,{attributes:true,attributeFilter:['class']})
 stage.addEventListener('dblclick',e=>{if(!e.target.closest('button,input,select'))$('full').click()})
 window.addEventListener('message',e=>{
 if(e.origin!==playerOrigin($('video'))||!$('video')||e.source!==$('video').contentWindow)return
 const data=e.data
 if(data?.echo==='cache'&&data.bv===(t?.bv||t?.biliMV)){
  if(data.failed)toast(data.message)
  $('mvQuality').title=data.message||''
  return
 }
 if(data?.echo==='qualities'&&t&&data.bv===(t.bv||t.biliMV)){paintMvOptions(data);return}
 if(data?.echo==='hover'){wakeVideo();return}
 if(data?.echo!=='time'||!t||data.bv!==(t.bv||t.biliMV)||!Number.isFinite(data.seconds)||data.seconds<0||data.seconds>14400)return
 if(data.width>0&&data.height>0&&stage.style.getPropertyValue('--aspect')!==String(data.width/data.height))stage.style.setProperty('--aspect',data.width/data.height)
 if(!videoBridge){
 if(t.bv&&can()&&data.duration>0&&Math.abs(t.duration-data.duration)>.5)control('length',data.duration)
 videoBridge=true;$('stage').classList.add('managed');stageNextVideo()
 if(pendingSong===t.uid){pendingSong=null;if(!playing&&can())control('play')}
 restoreBiliQuality($('video'),data.bv)
 driveVideo(t.bv?(mine()||!playing?base:roomClock()):mediaClock(),true)
 }
 lastVideoTime={direct:data.direct,at:performance.now(),seconds:data.seconds,rate:data.running?1:0,paused:data.paused,muted:data.muted}
 if(data.ended&&playing&&mine()&&t.bv){playing=false;finish()}
 })
}
function wakeVideo(){
 const stage=$('stage')
 clearTimeout(hideTimer)
 stage.classList.remove('quiet')
 if(stage.classList.contains('cinema')&&playing)hideTimer=setTimeout(()=>{if(!dragging)stage.classList.add('quiet')},2700)
}
function readVideoClock(){
 if(!playing||!t?.bv||!videoBridge)return null
 if(!lastVideoTime)return base
 const age=(performance.now()-lastVideoTime.at)/1000
 return age>2?lastVideoTime.seconds:lastVideoTime.seconds+Math.min(.2,age)*lastVideoTime.rate
}
function movingWords(w,h,clock,x0,zoom){
 const words=[],plan=lyricTimeline()
 for(let j=Math.max(0,firstAt(plan.rows,clock-4)-1);j<plan.rows.length&&plan.rows[j][0]<=clock+7;j++){
  words.push(...timingFor(j,plan).words)
 }
 const size=Math.max(13,Math.min(21,Math.round(h*.117)))
 g.font='600 '+size+'px "Microsoft YaHei UI", sans-serif'
 g.save();g.textAlign='center';g.textBaseline='middle'
 for(let i=0;i<words.length;i++){
 let v=words[i],x=x0+(v.time-clock)*zoom
 if(x<-80||x>w+80)continue
 const gap=Math.min(v.time-(words[i-1]?.time??-Infinity),(words[i+1]?.time??Infinity)-v.time)
 const width=Math.max(7,Math.min(w*.24,gap*zoom-2))
 g.fillStyle=x<x0-2?'#cac5dd':'#fff'
 g.fillText(v.word,x,h-size*.65-2,width)
 }
 g.restore()
}

let videoBridge=false,repairAt=0,repairs=0
async function toggleStage(){
 const el=$('stage')
 if(document.fullscreenElement)return document.exitFullscreen()
 if(el.classList.contains('theater'))return el.classList.remove('theater')
 if(el.requestFullscreen)try{await el.requestFullscreen();return}catch{}
 el.classList.add('theater')
 wakeVideo()
}
function driveVideo(seconds,seek,rate=1){
 $('video')?.contentWindow.postMessage({echo:'transport',bv:t.bv||t.biliMV,play:playing,volume:t.bv?music.volume:0,seconds:Math.max(0,seconds),seek,rate},playerOrigin($('video')))
}
function waitingForMedia(){
 if(!t)return true
 if(t.bv)return videoBridge&&(!lastVideoTime?.rate||performance.now()-lastVideoTime.at>1800)
 return music.paused||music.readyState<3||music.seeking
}
function mountCheck(){
 $('shift').parentElement.insertAdjacentHTML('afterend','<h3>'+L('播放自检','播放自檢','再生チェック','Playback check')+'</h3><p id="health" style="white-space:pre-line"></p><button id="align">'+L('重新同步','重新同步','再同期','Resync')+'</button>')
 $('align').onclick=()=>{
 if(!t)return
 if(t.bv||t.biliMV){
 if(videoBridge)driveVideo(roomClock(),true)
 else $('video').src=videoURL(t,playing)
 }
 syncMusic();repairs++;showHealth()
 }
 showHealth()
}
function showHealth(){
 const box=$('health')
 if(!box)return
 const delta=n=>Math.round(n*1000)+' ms'
 let rows=[s.connected?L('房间已连接','房間已連接','接続済み','Connected'):L('正在重连','重新連線','再接続','Offline')]
 if(roomTime.rtt()!=null)rows.push(L('往返延迟','來回延遲','往復時間','Round trip')+'  '+Math.round(roomTime.rtt())+' ms')
 if(t){
 rows.push((playing?waitingForMedia()?L('等待媒体','等候媒體','読込中','Buffering'):L('播放中','播放中','再生中','Playing'):L('已暂停','已暫停','一時停止','Paused'))+' · '+time(mediaClock()))
 if(!t.bv||videoBridge)rows.push(L('与房间偏差','同房間偏差','ルームとの差','Room offset')+'  '+delta(mediaClock()-roomClock()))
 if(t.mv)rows.push('MV  '+delta(mv.currentTime-music.currentTime))
 if(t.bv||t.biliMV)rows.push(lastVideoTime&&performance.now()-lastVideoTime.at<1800?'Bilibili  '+delta(lastVideoTime.seconds-mediaClock())+(t.bv&&lastVideoTime.muted?' · 🔇':''):L('B 站播放器时间不可读，按房间时间跟播','未能讀取影片時間','動画時刻を取得できません','Player time unavailable · room clock'))
 }
 rows.push(L('校正次数','校正次數','補正回数','Corrections')+'  '+repairs)
 box.textContent=rows.join('\n')
}
function checkPlayback(){
 showHealth()
 if(!playing||!t||audience.remaining()>0)return
 if(!t.bv&&music.paused&&!music.ended&&music.readyState>=2&&performance.now()-repairAt>1800){
 repairAt=performance.now()
 music.play().then(()=>{repairs++;$('listen').hidden=true}).catch(()=>{$('listen').hidden=false})
 }
 const now=performance.now(),clock=mediaClock()
 if(mine()&&s.connected&&(!t.bv||videoBridge&&lastVideoTime&&now-lastVideoTime.at<1500)&& (t.bv||music.readyState>=1))s.volatile.emit('clock',t.uid,clock,t.revision||0,roomTime.clock())
 if(videoBridge&&lastVideoTime?.direct&&now-lastVideoTime.at<600&&(t.biliMV||!mine())){
  const target=t.biliMV?clock:roomClock()
  const delta=target-lastVideoTime.seconds-lastVideoTime.rate*(now-lastVideoTime.at)/1000
  const jump=Math.abs(delta)>.32&&now-repairAt>1000
  driveVideo(target,jump,jump||Math.abs(delta)<.025?1:1+Math.max(-.035,Math.min(.035,delta*.4)))
  if(jump){repairs++;repairAt=now}
  return
 }
 if(now-repairAt<1800)return
 if(t.mv&&mv.paused&&!mv.ended&&!music.paused&&mv.readyState>=2){
 mv.currentTime=clock;mv.play().catch(()=>{});repairs++;repairAt=now
 }
 if(videoBridge&&lastVideoTime){
 const target=t.biliMV?clock:roomClock()
 const drift=Math.abs(lastVideoTime.seconds-target)
 const seek=t.biliMV?drift>.20:!mine()&&drift>(audience.offset() ? .12 : .85)
 if(seek||lastVideoTime.paused){
 driveVideo(target,seek);repairs++;repairAt=now
 }
 }
}
let bulletLane=0
function ktvFly(text){
 if(document.hidden||$('stage').classList.contains('clean')||document.querySelectorAll('.ktvBullet').length>14)return
 const el=document.createElement('span')
 el.className='ktvBullet';el.textContent=Array.from(text).slice(0,54).join('')
 el.style.top=(32+bulletLane++%3*7)+'%'
 el.onanimationend=()=>el.remove()
 $('stage').append(el)
}
function bulletSettings(){
 const panel=document.createElement('div')
 panel.innerHTML='<h3>'+L('弹幕与互动','彈幕與互動','コメント','Comments')+'</h3>'
 for(const [key,title,defaultOn] of [
 ['ktvFly',L('房间聊天弹幕','聊天室彈幕','ルームコメント','Room chat overlay'),false],
 ['ktvReactions',L('表情特效','表情特效','リアクション','Reactions'),true],
 ['biliFly',L('B 站弹幕 · 按当前进度重载视频','B 站彈幕 · 重新載入影片','Bilibili コメント・再読込','Bilibili comments · reload video'),false]
 ]){
 const row=document.createElement('label'),b=document.createElement('input')
 b.type='checkbox';b.id=key;b.checked=defaultOn?localStorage[key]!=='off':localStorage[key]==='on'
 row.append(b,' '+title);row.style.display='block';panel.append(row)
 b.onchange=()=>{
 localStorage[key]=b.checked?'on':'off'
 if(key==='ktvFly'&&!b.checked)document.querySelectorAll('.ktvBullet').forEach(el=>el.remove())
 if(key==='biliFly'&&$('video')&&t){
 lastVideoTime=null;videoBridge=false;$('stage').classList.remove('managed')
 $('video').src=videoURL(t,playing)
 }
 }
 }
 $('body').append(panel)
}
