// Timing is local to each listener. Never use the pitch calibration offset as network latency.
const network=(()=>{
 const lanes=new Map(),remote=new Map(),sources=new Set()
 function schedule(name,now,duration,stamp,direct,mix){
  const timing=a?.mode==='ktv'?audience.observe(name,mix,duration,direct):null
  if(timing?.drop)return null
  let lane=lanes.get(name)
  if(!lane||now-lane.arrival>.65){
   lane={arrival:now,duration,jitter:0,next:0}
   lanes.set(name,lane)
  }else{
   const variation=Math.min(.15,Math.abs(now-lane.arrival-lane.duration))
   lane.jitter+=(variation-lane.jitter)*.12
  }
  lane.arrival=now;lane.duration=duration;lane.direct=direct;lane.last=performance.now()
  lane.target=Math.min(.115,.024+lane.jitter*2.3)
  // Do not queue old speech indefinitely after a stalled WebSocket or suspended audio device.
  if(timing){
   const {wait,rate,profile}=timing,wanted=now+wait
   // Every speaker uses the same musical playhead. Keep adjacent blocks
   // contiguous across callback jitter; release a late packet instead of
   // overlapping a newer one or replaying a pre-switch backlog.
   if(lane.next>now+1.46||lane.next>wanted+.052&&lane.next>now+.042)return null
   if(lane.next<now+.002||wanted>lane.next+.026){
    lane.next=Math.max(wanted,now+(wait<.003?Math.min(.035,lane.target):.002))
   }
   const residual=(lane.next-wanted)*rate
   profile.error=profile.error==null?residual:profile.error*.86+residual*.14
   profile.held=lane.next-now
  }else{
   if(lane.next>now+Math.max(.145,lane.target+.085))return null
   if(lane.next<now+.002)lane.next=now+lane.target
  }
  const at=lane.next
  if(stamp&&Number.isFinite(roomTime.rtt())){
   const latency=roomTime.clock()-stamp+1000*(timing?0:at-now)
   if(latency>0&&latency<4000){
    lane.transit=lane.transit==null?latency:lane.transit*.87+latency*.13
    lane.updated=performance.now()
   }
  }
  lane.next+=duration
  return at
 }
 function track(src){sources.add(src);src.onended=()=>sources.delete(src)}
 function reset(){lanes.clear();for(const src of sources)try{src.stop()}catch{}sources.clear()}
 function delta(){
  if(!playing)return null
  if(a.mode==='watch'){
   if(a.film?.size?movie.readyState<2||movie.seeking:!bridge||performance.now()-bridge.now>1200)return null
   return Math.round((movieTime()-pos())*1000)
  }
  if(!t||(t.bv?!videoBridge||!lastVideoTime||performance.now()-lastVideoTime.at>1200:music.readyState<2||music.seeking))return null
  return Math.round((mediaClock()-roomClock())*1000)
 }
 function playbackStatus(){
  const watch=a.mode==='watch'
  const selected=watch?a.film:t
  if(!selected)return L('尚未选择媒体','尚未選擇媒體','未選択','No media selected')
  if(watch&&!a.available)return L('等待媒体共享','等待媒體共享','共有待ち','Waiting for media')
  const external=!!selected.bv
  const player=watch?movie:music
  const data=watch?bridge:lastVideoTime
  if(external&&(!data||performance.now()-(data.now??data.at)>1200)){
   return L('B 站外链播放器 · 未提供实时进度回报','B 站外鏈播放器 · 無進度回報','Bilibili 埋め込み · 進捗未取得','Bilibili embed · live position unavailable')
  }
  if(!playing)return L('房间已暂停','房間已暫停','一時停止中','Room paused')
  if(!external&&(player.readyState<2||player.seeking))return L('本机正在缓冲或定位','本機緩衝或定位中','読み込み中','Buffering or seeking on this device')
  if(!external&&player.paused)return L('本机尚未开始播放','本機尚未開始播放','再生待ち','This device has not started playback')
  return L('本机播放器进度可测','可量度本機進度','再生位置を計測中','Measuring this device’s playback')
 }
 function delay(name){
  const lane=lanes.get(name)
  return lane?.updated&&performance.now()-lane.updated<1500?Math.round(lane.transit):null
 }
 function measure(){
  const audio=a.mode==='watch'?voiceCtx:ctx
  const active=[...lanes.values()].filter(l=>audio&&audio.currentTime-l.arrival<.7)
  return {...roomTime.metrics(),mode:a.mode,delta:delta(),buffer:active.length?Math.round(Math.max(...active.map(l=>l.target))*1000):null}
 }
 const ms=v=>Number.isFinite(v)?v+' ms':'—'
 const title=()=>L('联机自检','連線自檢','接続チェック','Connection check')
 function paint(){
  if(!hall.active()||!s)return
  const status=$('status'),online=s.connected&&!!a
  const m=online?measure():{}
  status.className=online?'on':''
  status.textContent=online?L('联机','連線','接続','Online'):L('重连中','重連中','再接続中','Offline')
  status.dataset.rtt=online?ms(m.rtt):'…'
  const detail=[title(),L('房间往返','房間往返','往復','Room RTT')+' '+status.dataset.rtt]
  if(online)for(const [name,lane] of lanes){
   const value=delay(name)
   if(value!=null)detail.push(name+' · '+(lane.direct?L('人声直连','人聲直連','直接','Direct voice'):L('人声中继','人聲中繼','中継','Relayed voice'))+' ≈ '+ms(value))
  }
  status.title=detail.join(' · ');status.setAttribute('aria-label',status.title)
  status.classList.toggle('slow',m.rtt>160||m.jitter>45||m.timeouts>0)
  const panel=$('networkReadings')
  if(!panel||!dialog.open||!a)return
  if(!online){panel.textContent=L('连接中断，正在重新连接','正在重連','再接続中','Reconnecting');return}
  const direct=L('直连','直連','直接','Direct'),relay=L('中继','中繼','中継','Relay')
  const metrics=[
   ['rtt',L('往返','來回','往復','RTT')],['jitter',L('波动','波動','揺らぎ','Variation')],
   ['delta',L('播放偏差','播放偏差','再生ずれ','Drift')],['buffer',L('语音缓冲','語音緩衝','バッファ','Buffer')]]
  const render=(name,info,label)=>'<div class="linkUser"><div><strong>'+esc(name)+'</strong><small>'+esc(label)+'</small></div><dl>'+metrics.map(([k,key])=>'<div><dt>'+key+'</dt><dd>'+((k==='delta'&&info?.[k]>0)?'+':'')+ms(info?.[k])+'</dd></div>').join('')+'</dl></div>'
  const pcm=voiceRelay.enabled()?'Opus':'PCM'
  const directPath=name=>{
   const lane=lanes.get(name)
   if(lane&&performance.now()-lane.last<1500)return lane.direct
   return peers.get(name)?.mic?.readyState==='open'&&peers.get(name).pc.connectionState==='connected'
  }
  const route=name=>directPath(name)?direct+' · PCM':(a.remote?.includes(name)||a.remote?.includes(me)?relay:L('房主转发','房主轉發','ホスト','Host'))+' · '+pcm
  const ktv=a.mode==='ktv'
  const summary=$('ensembleState')
  if(summary&&ktv){
   const text=!audience.enabled()?L('已关闭','已關閉','オフ','Off'):
    mine()||stream?L('演唱中 · 不额外等待','演唱中 · 不額外等候','歌唱側 · 遅延なし','Performer · live'):
    t?.bv&&!videoBridge?L('外部播放器无法精确同步','外部播放器未能精準同步','外部プレーヤー','External player'):
    audience.offset()?L('伴奏预留 ','伴奏預留 ','伴奏バッファ ','Accompaniment ')+ms(Math.round(1000*audience.offset())):
    L('等待人声','等待人聲','歌声待ち','Waiting for vocals')
   summary.textContent=text
  }
  const cards=[render(me,m,L('我','我','自分','You')+' · '+s.io.engine.transport.name),'<small class="voiceTransit">'+esc(playbackStatus())+'</small>']
  for(const name of a.people)if(name!==me){
   const entry=remote.get(name)
   const fresh=entry?.mode===a.mode&&performance.now()-entry.at<8500
   const latency=delay(name)
   const timing=ktv?audience.info(name):null
   const observed=performance.now()-(lanes.get(name)?.last??-Infinity)<1500
   const path=observed?route(name):directPath(name)?L('直连已就绪','直連就緒','直接接続準備完了','Direct path ready'):L('等待人声采样','等候人聲採樣','音声の計測待ち','Awaiting voice sample')
   const row=render(name,fresh?entry:null,path+(fresh?'':' · '+L('房间数据待测','房間數據待測','ルームデータの計測待ち','Room data pending')))
   const extra=[]
   if(latency!=null)extra.push(L('人声延迟','人聲延遲','音声遅延','Voice')+' ≈ '+ms(latency))
   if(Number.isFinite(timing?.held))extra.push(L('等拍','等拍','待機','Hold')+' '+ms(Math.round(1000*timing.held)))
   if(Number.isFinite(timing?.error))extra.push(L('对齐偏差','對齊偏差','同期誤差','Mix drift')+' '+ms(Math.round(1000*timing.error)))
   cards.push(row+(extra.length?'<small class="voiceTransit">'+extra.join('　')+'</small>':''))
  }
  const message=m.timeouts?L('最近校时超时','最近校時逾時','タイムアウト','Sync timeouts')+' × '+m.timeouts:
   Math.abs(m.delta)>120?L('本机播放偏差较大，可重新对齐','可以重新同步','再同期をお試しください','Try resyncing this device'):
   m.jitter>45||m.rtt>160?L('网络波动或延迟偏高，建议使用有线网络或靠近路由器','建議使用有線網絡','有線接続を推奨します','High latency or jitter. Try Ethernet'):
   m.rtt==null?L('正在采样','採樣中','測定中','Measuring'):L('房间连接正常','連線正常','接続中','Connected to room')
  panel.innerHTML='<div class="linkNote">'+message+'</div>'+cards.join('')
  $('realign').disabled=a.mode==='watch'?!a.film||!a.available:!t
 }
 function open(){
  modal(title(),'<section id="networkReadings"></section><p class="linkHelp">'+L('播放偏差为播放器进度减去房间时钟。缓冲是接收目标。人声延迟按采集帧到本机排期估算，不含耳机硬件延迟。未测得时显示 —。','偏差係播放進度減房間時間。人聲延遲為估算，唔包括耳機硬件延遲。無數據顯示 —。','再生ずれはルーム時刻との差です。音声遅延は機器遅延を除く推定値です。未測定は —。','Drift is playback minus room time. Voice delay estimates capture to scheduled playback, excluding device latency. A dash means no measurement.')+'</p><div class="row"><button id="recheck">'+L('重新校时','重新校時','再計測','Check again')+'</button><button id="realign" class="primary">'+L('仅本机对齐','本機對齊','この端末を同期','Resync device')+'</button></div>')
  if(a?.mode==='ktv'){
   const label=document.createElement('label')
   label.className='audienceMode'
   label.innerHTML='<input type="checkbox" id="audienceSync"><strong>'+L('听众自动对齐','聽眾自動對齊','リスナー自動同期','Listener sync')+'</strong><small id="ensembleState"></small>'
   $('networkReadings').before(label)
   $('audienceSync').checked=audience.enabled()
   $('audienceSync').onchange=e=>{audience.set(e.target.checked);paint()}
   body.querySelector('.linkHelp').textContent=L('只在听歌时预留伴奏时间。人声延迟按采集到接收估算，等拍为本机等待时间。对齐偏差为人声相对伴奏的排期误差，正数表示晚。','聽歌時先等齊人聲。正數表示人聲較遲。','聴取時のみ伴奏を遅らせます。同期誤差の正値は歌声の遅れです。','Only listeners buffer music. Voice estimates capture to arrival. Hold is local wait. Positive mix drift means the vocal is scheduled late.')
  }
  $('recheck').onclick=()=>{roomTime.start();paint()}
  $('realign').onclick=()=>{
   if(a.mode==='watch')align()
   else{
    syncMusic(true)
    if(t?.bv||t?.biliMV){
     if(videoBridge)driveVideo(roomClock(),true)
     else if($('video'))$('video').src=videoURL(t,playing)
    }
   }
   $('realign').textContent=L('已请求本机对齐','已要求本機對齊','この端末の再同期を要求','Device resync requested')
   paint()
  }
  roomTime.ping();paint()
 }
 function init(){
  $('status').onclick=open
  s.on('linkStats',(n,x)=>{if(hall.active()&&a?.people.includes(n))remote.set(n,{...x,at:performance.now()})})
  setInterval(()=>{
   if(!hall.active()||!a||!s.connected)return
   for(const map of [remote,lanes])for(const n of map.keys())if(!a.people.includes(n))map.delete(n)
   if(a.people.length>1)s.volatile.emit('linkStats',measure())
  },2000)
  document.addEventListener('visibilitychange',()=>{if(hall.active()&&!document.hidden)roomTime.ping()})
  setInterval(paint,850);paint()
 }
 return {init,reset,track,schedule,measure,delay,rtt:name=>remote.get(name)?.rtt}
})()
