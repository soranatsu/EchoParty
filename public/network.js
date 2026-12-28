// Timing is local to each listener. Never use the pitch calibration offset as network latency.
const network=(()=>{
 const lanes=new Map(),remote=new Map(),sources=new Set()
 function schedule(name,now,duration,stamp,direct,mix){
  let lane=lanes.get(name)
  const gap=lane?now-lane.arrival:0
  // A slower relay can still deliver queued packets after a newer direct block.
  // Do not let those packets rewind playout, delay estimates or audience sync.
  if(lane&&gap<.4&&lane.direct!==direct){
   if(mix&&lane.mix&&mix[0]===lane.mix[0]?mix[1]<lane.mix[1]-.004:
      stamp&&lane.stamp&&stamp<lane.stamp-4)return null
  }
  const timing=a?.mode==='ktv'?audience.observe(name,mix,duration,direct):null
  if(!lane||gap>1.5||lane.direct!==direct){
   // Do not overlap the tail that is already scheduled on the previous path.
   lane={arrival:now,duration,jitter:0,next:gap<=1.5&&lane?lane.next:0,skips:lane?.skips}
   lanes.set(name,lane)
  }else{
   const variation=Math.min(.15,Math.abs(now-lane.arrival-lane.duration))
   lane.jitter+=(variation-lane.jitter)*.12
  }
  lane.arrival=now;lane.duration=duration;lane.direct=direct;lane.last=performance.now()
  // Sample the incoming route before playout decisions. Otherwise a congested
  // link can appear healthy precisely because the late frames were discarded.
  if(stamp&&Number.isFinite(roomTime.rtt())){
   const latency=roomTime.clock()-stamp
   if(latency>0&&latency<4000){
    lane.transit=lane.transit==null?latency:lane.transit*.87+latency*.13
    lane.updated=lane.last
   }
  }
  const skip=()=>{
   lane.skips??=[]
   lane.skips.push([lane.last,duration])
   while(lane.skips.length>600||lane.skips[0][0]<lane.last-10000)lane.skips.shift()
   return null
  }
  if(timing?.drop)return timing.expired?skip():null
  const goal=Math.min(.115,(direct ? .012 : .020)+lane.jitter*2.3)
  lane.target=Math.max(goal,(lane.target||0)-duration*.07)
  // Do not queue old speech indefinitely after a stalled WebSocket or suspended audio device.
  if(timing){
   const {wait,rate,profile}=timing,wanted=now+wait
   // Every speaker uses the same musical playhead. Keep adjacent blocks
   // contiguous across callback jitter; release a late packet instead of
   // overlapping a newer one or replaying a pre-switch backlog.
   if(lane.next>now+1.46||lane.next>wanted+Math.max(.022,duration*1.1)&&lane.next>now+Math.max(.018,duration*.95))return skip()
   if(lane.next<now+.002||wanted>lane.next+.026){
    // The accompaniment already supplies the jitter buffer. Adding a second
    // buffer after a late packet creates a persistent offset for this singer.
    lane.next=Math.max(wanted,now+(wait<.003 ? .006 : .002))
   }
   const residual=(lane.next-wanted)*rate
   profile.error=profile.error==null?residual:profile.error*.86+residual*.14
   profile.held=lane.next-now
  }else{
   // A singing peer still needs the other voices, but the performer's own
   // backing and monitor must remain live. Absorb a finite relay burst on
   // this remote lane only. After a gap, play its oldest block promptly.
   const cap=direct?Math.max(.145,lane.target+.085):a.mode==='watch'?.235:.345
   if(lane.next>now+cap)return skip()
   if(lane.next<now+.002)lane.next=now+(!direct&&gap>.075?.009:lane.target)
  }
  const at=lane.next
  lane.stamp=stamp;lane.mix=mix
  lane.next+=duration
  return at
 }
 function skipped(name){
  const since=performance.now()-10000
  return Math.round(1000*(lanes.get(name)?.skips||[]).reduce((sum,[time,len])=>time>since?sum+len:sum,0))
 }
 function track(src){sources.add(src);src.onended=()=>sources.delete(src)}
 function reset(){lanes.clear();remote.clear();for(const src of sources)try{src.stop()}catch{}sources.clear()}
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
  const heard=Object.create(null)
  for(const name of a.people){
   const v=delay(name)
   if(v!=null)heard[name]=v
  }
  return {...roomTime.metrics(),heard,mode:a.mode,delta:delta(),buffer:active.length?Math.round(Math.max(...active.map(l=>l.target))*1000):null}
 }
 const ms=v=>Number.isFinite(v)?v+' ms':'—'
 const title=()=>L('联机自检','連線自檢','接続チェック','Connection check')
 function voiceSummary(){
  const incoming=[],outgoing=[]
  for(const n of a.people){
   if(a.reconnecting?.includes(n))continue
   const sample=delay(n),sent=feedback(n)
   if(sample!=null)incoming.push(sample)
   if(sent!=null)outgoing.push(sent)
  }
  return {incoming:incoming.length?Math.max(...incoming):null,outgoing:outgoing.length?Math.max(...outgoing):null}
 }
 function feedback(n){
  const info=remote.get(n)
  if(info?.mode!==a.mode||performance.now()-info.at>3900||!Number.isFinite(info.voice))return null
  return info.voice
 }
 function paint(){
  if(!hall.active()||!s)return
  const status=$('status')
  const recovery=hall.shared.relay?.state==='retry'?hall.shared.relay:s.recovery
  const online=s.connected&&!!a&&(!recovery||recovery.state==='online')
  const solo=online&&typeof webRoom!=='undefined'&&!webRoom.number
  const m=online?measure():{}
  if(online&&a.privateLine){
   m.rtt=a.privateLine.rtt;m.jitter=a.privateLine.jitter;m.p90=null
  }
  const {incoming,outgoing}=online?voiceSummary():{}
  const vocal=incoming??outgoing
  const roomLabel=a?.privateLine?'私服':L('房间','房間','ルーム','Room'),voiceLabel=L('语音','語音','音声','Voice')
  const link=online?(solo?L('单人','單人','ソロ','Solo'):roomLabel):
    !a&&s.connected?L('连接中','連接中','接続中','Connecting'):
    recovery?.state==='host'?L('等待房主','等候房主','ホスト待ち','Waiting for host'):
    recovery?.state==='closed'?L('已断开','已斷開','切断','Offline'):L('重连中','重連中','再接続中','Reconnecting')
  status.className=online?'on':'reconnecting'
  status.dataset.rtt=solo?'':online?ms(m.rtt):'…'
  status.dataset.voice=ms(vocal)
  const label=online?status.dataset.rtt:recovery?.attempt?'×'+recovery.attempt:''
  const arrow=incoming!=null?'↓':outgoing!=null?'↑':''
  const html=online&&a.privateLine?'<b class="roomRtt">私服 <em>'+label+'</em></b><b class="voiceLag">语音 · 微信</b>':'<b class="roomRtt">'+link+' <em>'+label+'</em></b><b class="voiceLag">'+voiceLabel+arrow+' <em>'+ms(vocal)+'</em></b>'
  if(status.innerHTML!==html)status.innerHTML=html
  const detail=[title(),online&&!solo?L('房间往返','房間往返','往復','Room RTT')+' '+status.dataset.rtt:link,
   voiceLabel+arrow+' '+status.dataset.voice]
  if(online)for(const name of a.people){
   const value=delay(name),sent=feedback(name),lane=lanes.get(name)
   if(value!=null)detail.push(name+' · '+(lane.direct?L('人声直连','人聲直連','直接','Direct voice'):L('人声中继','人聲中繼','中継','Relayed voice'))+' ≈ '+ms(value))
   if(sent!=null)detail.push('↑ '+name+' ≈ '+ms(sent))
  }
  status.title=detail.join(' · ');status.setAttribute('aria-label',status.title)
  status.classList.toggle('slow',m.rtt>160||m.jitter>45||m.timeouts>0)
  status.classList.toggle('voiceSlow',vocal>200)
  const panel=$('networkReadings')
  if(!panel||!dialog.open||!a)return
  $('recheck').textContent=online?L('重新校时','重新校時','再計測','Check again'):L('立即重试','立即重試','再試行','Retry now')
  $('recheck').disabled=!online&&(recovery?.state==='host'||recovery?.state==='closed'||hall.shared.relay?.state==='retry')
  if(!online){
   $('realign').disabled=true
   panel.textContent=link+' '+label+' · '+L('请保留此页面，恢复连接后自动同步','請保留此頁面','この画面のままお待ちください','Keep this page open for automatic sync')
   return
  }
  const direct=L('直连','直連','直接','Direct'),relay=L('中继','中繼','中継','Relay')
  const metrics=[
   ['rtt',L('房间往返','房間往返','ルーム往復','Room RTT')],['voice',L('语音接收 ↓','語音接收 ↓','受信 ↓','Voice ↓')],['sent',L('语音发送 ↑','語音發送 ↑','送信 ↑','Voice ↑')],['p90',L('房间 P90','房間 P90','往復 P90','RTT P90')],['jitter',L('波动','波動','揺らぎ','Variation')],
   ['delta',L('播放偏差','播放偏差','再生ずれ','Drift')],['buffer',L('语音缓冲','語音緩衝','バッファ','Buffer')]]
  const render=(name,info,label)=>'<div class="linkUser"><div><strong>'+esc(name)+'</strong><small>'+esc(label)+'</small></div><dl>'+metrics.map(([k,key])=>'<div><dt>'+key+'</dt><dd>'+((k==='delta'&&info?.[k]>0)?'+':'')+ms(info?.[k])+'</dd></div>').join('')+'</dl></div>'
  if(a.privateLine){
   panel.innerHTML=render(me,m,'私服 · 指令往返')+'<small>私服仅同步播放控制，不传输麦克风声音。通话请用微信。</small>'
   return
  }
  const pcm=voiceRelay.enabled()?'Opus':'PCM'
  const directPath=name=>{
   const lane=lanes.get(name)
   if(lane&&performance.now()-lane.last<1500)return lane.direct
   const peer=peers.get(name)
   return peer?.mic?.readyState==='open'&&peer.pc.connectionState==='connected'&&!peer.voice?.blocked
  }
  const route=name=>directPath(name)?direct+' · PCM':(a.remote?.includes(name)||a.remote?.includes(me)?relay:L('房主转发','房主轉發','ホスト','Host'))+' · '+pcm
  const ktv=a.mode==='ktv'
  const summary=$('ensembleState')
  if(summary&&ktv){
   const text=!audience.enabled()?L('已关闭','已關閉','オフ','Off'):
    mine()||stream||a.choir?.includes(me)?L('演唱中 · 不额外等待','演唱中 · 不額外等候','歌唱側 · 遅延なし','Performer · live'):
    t?.bv&&!videoBridge?L('外部播放器无法精确同步','外部播放器未能精準同步','外部プレーヤー','External player'):
    audience.offset()?L('伴奏预留 ','伴奏預留 ','伴奏バッファ ','Accompaniment ')+ms(Math.round(1000*audience.offset())):
    L('等待人声','等待人聲','歌声待ち','Waiting for vocals')
   summary.textContent=text
  }
  const cards=[render(me,{...m,voice:incoming,sent:outgoing},L('我','我','自分','You')+' · '+(hall.shared.relay?'Relay / WebSocket':s.io.engine.transport.name)),'<small class="voiceTransit">'+esc(playbackStatus())+'</small>']
  if(Number.isFinite(m.directRtt))cards.push('<small class="voiceTransit">'+L('直连房主校时 · 往返 ','直連房主校時 · 往返 ','ホストと直接同期 · 往復 ','Direct host clock · RTT ')+ms(Math.round(m.directRtt))+'</small>')
  for(const name of a.people)if(name!==me){
   const entry=remote.get(name)
   const fresh=entry?.mode===a.mode&&performance.now()-entry.at<8500
   const latency=delay(name)
   const timing=ktv?audience.info(name):null
   const observed=performance.now()-(lanes.get(name)?.last??-Infinity)<1500
   const path=a.reconnecting?.includes(name)?L('重连中','重連中','再接続中','Reconnecting'):observed?route(name):directPath(name)?L('直连已就绪','直連就緒','直接接続準備完了','Direct path ready'):L('等待人声采样','等候人聲採樣','音声の計測待ち','Awaiting voice sample')
   const row=render(name,{...(fresh?entry:{}),voice:latency,sent:feedback(name)},path+(fresh?'':' · '+L('房间数据待测','房間數據待測','ルームデータの計測待ち','Room data pending')))
   const extra=[]
   const cut=skipped(name)
   if(cut)extra.push(L('近 10 秒跳过','近 10 秒略過','直近10秒のスキップ','Skipped in 10 s')+' '+ms(cut))
   const peer=peers.get(name),out=peer?.voice,ch=peer?.control
   if(out?.blocked)extra.push(L('语音发送已转中继，直连恢复后自动切回','語音傳送已轉中繼，直連恢復後自動切回','送信は中継中。復旧後に直接接続へ戻ります','Sending via relay until the direct link recovers'))
   else if(Number.isFinite(out?.rtt))extra.push(L('语音直连往返','語音直連往返','音声直結の往復','Direct media RTT')+' '+ms(out.rtt))
   if(out?.switches)extra.push(L('语音切换','語音切換','音声切替','Voice switches')+' × '+out.switches)
   if(ch?.readyState==='open'&&(name===a.owner||me===a.owner)&&!a.reconnecting?.includes(name)){
    const path=hall.shared.playbackPath
    const fast=name===a.owner&&Date.now()-path?.at<30000
    extra.push(fast?L('播放指令已直达','播放指令已直達','直接制御を受信','Control received directly'):L('播放控制直连就绪','播放控制直連就緒','直接制御の準備完了','Direct controls ready'))
   }
   if(Number.isFinite(timing?.held))extra.push(L('等拍','等拍','待機','Hold')+' '+ms(Math.round(1000*timing.held)))
   if(Number.isFinite(timing?.error))extra.push(L('对齐偏差','對齊偏差','同期誤差','Mix drift')+' '+ms(Math.round(1000*timing.error)))
   cards.push(row+(extra.length?'<small class="voiceTransit">'+extra.join('　')+'</small>':''))
  }
  const message=m.timeouts?L('最近校时超时','最近校時逾時','タイムアウト','Sync timeouts')+' × '+m.timeouts:
   Math.abs(m.delta)>120?L('本机播放偏差较大，可重新对齐','可以重新同步','再同期をお試しください','Try resyncing this device'):
   m.jitter>45||m.rtt>160?L('房间往返延迟较高，可查看下方语音路线和实际接收估计','建議使用有線網絡','有線接続を推奨します','High latency or jitter. Try Ethernet'):
   m.rtt==null?L('正在采样','採樣中','測定中','Measuring'):L('房间连接正常','連線正常','接続中','Connected to room')
  panel.innerHTML='<div class="linkNote">'+(solo?L('单人练习 · 邀请朋友后开始测量','單人練習','ソロ','Solo'):message)+'</div>'+cards.join('')
  $('realign').disabled=a.mode==='watch'?!a.film||!a.available:!t
 }
 function open(){
  modal(title(),'<section id="networkReadings"></section><p class="linkHelp"></p><div class="row"><button id="recheck">'+L('重新校时','重新校時','再計測','Check again')+'</button><button id="realign" class="primary">'+L('仅本机对齐','本機對齊','この端末を同期','Resync device')+'</button></div>')
  if(a?.mode==='ktv'){
   const label=document.createElement('label')
   label.className='audienceMode'
   label.innerHTML='<input type="checkbox" id="audienceSync"><strong>'+L('听众自动对齐','聽眾自動對齊','リスナー自動同期','Listener sync')+'</strong><small id="ensembleState"></small>'
   const padding=document.createElement('label')
   padding.className='audienceReserve'
   padding.textContent=L('听众缓冲','聽眾緩衝','リスナーバッファ','Listener buffer')
   const select=document.createElement('select')
   select.id='audienceReserve'
   select.add(new Option(L('自动','自動','自動','Auto'),'0'))
   select.add(new Option(L('稳定 +300 ms','穩定 +300 ms','安定 +300 ms','Stable +300 ms'),'300'))
   select.add(new Option(L('大波动 +750 ms','大波動 +750 ms','高ジッタ +750 ms','High jitter +750 ms'),'750'))
   select.value=String(audience.extra());select.disabled=!audience.enabled()
   select.onchange=()=>{audience.reserve(+select.value);paint()}
   padding.append(select)
   $('networkReadings').before(label,padding)
   $('audienceSync').checked=audience.enabled()
   $('audienceSync').onchange=e=>{audience.set(e.target.checked);select.disabled=!audience.enabled();paint()}
  }
  const help=body.querySelector('.linkHelp')
  help.textContent=L('房间显示最近 5 次有效往返的中位数，P90 反映近期较慢的往返。语音从采集到接收估算，不含耳机延迟。↓ 为本机收到，↑ 为对方反馈。顶部优先显示接收，多人取较慢的一路，暂无样本显示 —。','房間顯示往返中位數。↓ 收到人聲，↑ 對方回報，唔包括耳機延遲。','ルームは往復の中央値。音声は収録から受信までの推定値です。↓ 受信、↑ 送信。','Room is the median of five RTTs. Voice is estimated capture to arrival, excluding device latency. ↓ incoming, ↑ remote feedback. The header shows the slowest inbound voice, or outbound when alone speaking. No sample is —.')
  if(a?.mode==='ktv')help.textContent+=L(' 等拍是本机等待时间，正偏差代表人声排期偏晚。听到断续可调大听众缓冲，总预留上限 1.2 秒。开麦或主唱时自动关闭额外等待。',' 正偏差表示人聲較遲。',' 正は歌声が遅いことを示します。',' Positive mix drift means the vocal is scheduled late.')
  $('recheck').onclick=()=>{if(!s.connected||s.recovery?.state==='retry')s.retryLink?.();else roomTime.start();paint()}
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
  s.on('linkStatus',()=>{if(hall.active()){if(s.recovery?.state!=='online')reset();paint()}})
  s.on('disconnect',()=>{reset();paint()})
  s.on('linkStats',(n,x)=>{if(hall.active()&&a?.people.includes(n))remote.set(n,{...x,at:performance.now()})})
  setInterval(()=>{
   if(!hall.active()||!a||!s.connected)return
   for(const map of [remote,lanes])for(const n of map.keys())if(!a.people.includes(n))map.delete(n)
   if(a.people.length>1&&(a.start||a.mics?.length||a.choir?.length||$('networkReadings')||typeof webRoom==='undefined'))s.volatile.emit('linkStats',measure())
  },2000)
  document.addEventListener('visibilitychange',()=>{if(hall.active()&&!document.hidden)roomTime.ping()})
  setInterval(paint,850);paint()
 }
 return {init,reset,paint,track,schedule,measure,delay,skipped,feedback,rtt:name=>performance.now()-(remote.get(name)?.at??-Infinity)<8500?remote.get(name)?.rtt:undefined}
})()
