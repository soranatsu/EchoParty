function videoURL(song,play){
 return biliPlayerURL()+'?danmaku='+Number(localStorage.biliFly==='on')+'&autoplay='+Number(play)+'&muted='+Number(!!song.biliMV)+'&t='+Math.max(0,pos()).toFixed(2)+'&bvid='+(song.biliMV||song.bv)+biliDeviceOptions()
}
async function findMV(x){
 let box=document.createElement('div');$('title').after(box)
 box.innerHTML='<p>Bilibili MV</p><select id="biliMV"><option value="">'+L('正在匹配 MV…','配對緊…','検索中…','Matching…')+'</option></select>'
 let select=box.querySelector('select')
 const match=await matchingVideos(x),{list,best}=match
 select.options[0].text=L('只播音频','只播音訊','音声のみ','Audio only')
 const sort=document.createElement('select')
 sort.id='mvOrder'
 sort.add(new Option(L('按相关性','按相關度','関連順','Relevance'),'rank'))
 sort.add(new Option(L('按播放量','按播放量','再生数順','Views'),'views'))
 select.before(sort)
 const refill=()=>{
  const old=select.value
  while(select.options.length>1)select.remove(1)
  const sorted=[...list].sort((a,b)=>sort.value==='views'?b.views-a.views||b.rank-a.rank:b.rank-a.rank||b.views-a.views)
  for(const v of sorted)select.add(new Option(time(v.duration)+' · '+v.title+' · '+viewCount(v.views)+' '+L('播放','播放','再生','views')+' · '+publishedAt(v.published),v.bv))
  select.value=old
 }
 sort.onchange=refill;refill()
 
 if(best)select.value=best.bv
 let other=document.createElement('input')
 other.placeholder=L('或粘贴 B 站 MV 链接 / BV 号','貼上 BV 號','MV の BV 番号','Or paste a Bilibili MV link')
 other.onchange=()=>{let bv=other.value.match(/BV[\da-zA-Z]{10}/)?.[0];if(bv){select.add(new Option(bv,bv));select.value=bv}}
 box.append(other)
 let hint=document.createElement('small');hint.textContent=L('网易云无完整音频时，选中的视频将作为音源。也可在下方导入本地歌曲。','MV 靜音跟播，必要時手動播放。','必要なら動画をタップ。','Muted embed. Tap the video if autoplay is blocked.');box.append(hint);return match
}
function roomClock(){return audience.clock()}
function mediaClock(){return readVideoClock()??(t&&!t.bv&&music.readyState>=1?music.currentTime:pos())}
function correctDrift(){
 if(!playing||music.paused||music.seeking||music.readyState<3||performance.now()-lastCorrection<180)return
 if(t?.bv)return
 audience.plan()
 lastCorrection=performance.now()
 let error=roomClock()-music.currentTime
 if(mine()){music.playbackRate=1;return}
 const buffered=audience.offset()>0
 // Build or release the local listener buffer by small, pitch-preserving tempo
 // changes. A true transport seek is handled separately in state().
 if(Math.abs(error)>(buffered?1.45:.28)){
  music.currentTime=roomClock();music.playbackRate=1;repairs++
 }else{
  const max=buffered?(t.backing ? .018 : .06):.027
  music.playbackRate=Math.abs(error)<(buffered ? .012 : .022)?1:1+Math.min(max,Math.max(-max,error*(buffered ? .65 : .32)))
 }
 if(t.mv)mv.playbackRate=music.playbackRate
}
function rangeFor(notes){
 if(!notes.length)return [49,69]
 const values=notes.map(n=>n[2]).sort((a,b)=>a-b)
 const lo=values[Math.floor(values.length*.04)],hi=values[Math.floor(values.length*.96)]
 const span=Math.min(24,Math.max(12,hi-lo+4))
 return [(lo+hi-span)/2,(lo+hi+span)/2]
}
function pitchName(n){n=Math.round(n);return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1)}
function drawGuide(w,h,clock,notes,wordTime=clock){
 const transpose=guideKey(),[low,high]=visiblePitchBounds(noteRange,transpose,notes,clock),x0=Math.round(w*.32),zoom=w/(w<500?5.5:7.4),X=v=>x0+(v-clock)*zoom,Y=n=>28+(high-n)*(h-57)/(high-low)
 let target
 if(!stream&&!mine()&&performance.now()-lastVoice>260)p=0
 const preview=!playing&&stream,trail=preview&&base===0?previewTrace:trace
 const actual=playing||preview?p:0
 g.font='12px "Segoe UI",sans-serif'
 for(let k=Math.ceil(low);k<=high;k++)if(k%3===0){
 g.fillStyle='#ffffff13';g.fillRect(0,Y(k),w,1)
 }
 g.fillStyle='#ffffff6b';g.fillRect(x0-1,23,2,h-24)
 for(let [start,dur,n] of notes){
 n+=transpose
 if(start+dur<clock-3||start>clock+6)continue
 if(clock>=start&&clock<start+dur)target=n
 const y=Y(Math.max(low,Math.min(high,n)))
 g.fillStyle='#c3b5e5';g.beginPath();g.roundRect(X(start),y-3.8,Math.max(4,dur*zoom-1),7.6,4);g.fill()
 if(n<low||n>high){g.fillStyle='#fff';g.fillText(n>high?'↑':'↓',X(start),y+3)}
 }
 // Compare the latest measured point to the note *at its timestamp*.
 const sampledAt=playing&&actual&&trace.length?trace.at(-1)[0]:clock
 const measured=actual?notes[noteIndex(notes,sampledAt)]?.[2]:null
 const delta=actual&&measured!=null?actual-(measured+transpose):null
 if(playing&&mine()){
  // Sample missed notes at the same cadence as live singing, independent of display FPS.
  const rate=ctx?.sampleRate||48000,hop=rate<=102400&&rate%50===0?.020:(rate>60000?2048:1024)/rate
  if(stream||lastSample<0||lastSample>clock||clock-lastSample>.3)lastSample=clock
  while(clock-lastSample>=hop){
   lastSample+=hop
   if(noteIndex(notes,lastSample)>=0)stats.push(null)
  }
 }
 if(trail.length||actual){
 const shift=trail===previewTrace&&trail.length?clock-trail.at(-1)[0]:0
 g.save();g.beginPath();g.rect(0,23,x0+7,h-44);g.clip()
 g.strokeStyle='#62ffed';g.lineWidth=3;g.lineCap='round';g.shadowColor='#14fbe7';g.shadowBlur=9
 g.beginPath();let on=false,last=-1
 for(const [x,y] of trail){
  if(!y)continue
  // Bridge only brief gaps in the drawing, never add notes to the score.
  g[on&&x-last<.095?'lineTo':'moveTo'](X(x+shift),Math.max(26,Math.min(h-24,Y(y))))
  on=true;last=x
 }
 g.stroke()
 if(trail.length===1&&trail[0][1]){
  g.fillStyle='#62ffed';g.beginPath();g.arc(X(trail[0][0]+shift),Math.max(26,Math.min(h-24,Y(trail[0][1]))),2,0,7);g.fill()
 }
 if(actual){g.fillStyle='#e2fff9';g.beginPath();g.arc(Math.min(x0,X(sampledAt)),Math.max(26,Math.min(h-24,Y(actual))),4.4,0,7);g.fill()}
 g.restore()
 }
 movingWords(w,h,wordTime,x0,zoom)
 $('legend').textContent=notes.length?(t.demo||t.suppliedGuide?L('标准','標準','ガイド','Guide'):t.estimatedGuide?L('估计','估計','推定','Estimate'):L('参考','參考','AI','AI'))+' '+(target?pitchName(target):'—'):t&&a.hasSeparator&&canSeparate(t)?L('分析中','分析中','解析中','Analyzing'):(t?L('待配音高','未有音高','ガイドなし','No guide'):'—')
 $('frequency').textContent=(preview?L('试唱','試唱','練習','Practice')+' · ':'')+(actual?(actual<low?'↓ ':actual>high?'↑ ':'')+pitchName(actual)+' · '+Math.round(440*2**((actual-69)/12))+' Hz':L('人声','人聲','歌声','Vocal'))
 $('grade').textContent=delta==null?'':Math.abs(delta)<.35?'✓ '+L('音准','音準','ぴったり','In tune'):(delta>0?'↑ ':'↓ ')+Math.round(Math.abs(delta)*100)+' ¢'
}
function lyricPoints(raw,start,stop,n){
 if(!raw.includes('<')&&t?.demo&&n===7&&Number.isFinite(start))return [...Array.from({length:7},(_,i)=>[i,start+i*.5]),[n,start+4]]
 let points=[[0,start]]
 for(let m of raw.matchAll(/<(\d+):(\d+(?:\.\d+)?)>/g))points.push([Array.from(raw.slice(0,m.index).replace(/<[\d:.]+>/g,'')).length,60*+m[1]+ +m[2]])
 if(points.at(-1)[0]!==n)points.push([n,stop]);return points
}



function chooseNetMV(x){
 modal(x.title,'<p>'+esc(x.artist)+' · '+time(x.duration)+' · NetEase / Bilibili MV</p><form id="pairSearch"><input required maxlength="120"><button class="primary">'+L('搜索','搜尋','検索','Search')+'</button></form><button id="audioOnly">'+L('只播网易云音频','只播網易雲音訊','音声のみ','Audio only')+'</button><div id="pairResults"></div>')
 const form=$('pairSearch'),input=form.querySelector('input'),box=$('pairResults')
 input.value=x.title
 const select=(bv,item)=>{
  if(!box.isConnected||!dialog.open)return
  box.searchAbort?.abort()
  enqueue(x.title,(fb,signal)=>prepareSong(x,{ai:true,bvSelect:{value:bv},matched:Promise.resolve({list:item?[item]:[]})},fb,signal))
 }
 if(x.mvid){
  const button=document.createElement('button')
  button.className='primary';button.id='netOfficial'
  button.textContent=L('网易云官方 MV','網易雲官方 MV','NetEase 公式 MV','NetEase MV')+' · '+time(x.duration)
  button.onclick=()=>{
   box.searchAbort?.abort()
   enqueue(x.title,(fb,signal)=>prepareSong(x,{official:true},fb,signal))
  }
  form.before(button)
 }
 $('audioOnly').onclick=()=>select('')
 form.onsubmit=e=>{e.preventDefault();songVideoSearch(box,input.value,{duration:x.duration,select})}
 form.requestSubmit()
}
