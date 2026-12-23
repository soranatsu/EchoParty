// Measure the frame on the AudioContext clock. Hardware delay is a separate
// per-route estimate (or a local override). Neither adjusts the media timeline.
function alignedSecond(clock,now,midpoint,deviceMs,rate=1){
 return Math.max(0,clock-(Math.max(0,now-midpoint)+deviceMs/1000)*rate)
}
function tapOffset(beats,hits){
 const errors=[]
 for(const beat of beats.slice(2)){
  const hit=hits.find(t=>t>=beat-.075&&t<beat+.54)
  if(hit!=null)errors.push(1000*(hit-beat))
 }
 if(errors.length<5)return null
 const center=quant(errors),good=errors.filter(e=>Math.abs(e-center)<=65)
 if(good.length<5||quant(good,.85)-quant(good,.15)>95)return null
 return Math.max(0,Math.round(quant(good)/5)*5)
}
const voiceTiming=(()=>{
 let route='',manual=null,estimate=0,trial=null,boundary=-1,explicit=false
 const limit=n=>Math.round(Math.max(0,Math.min(600,n)))
 const amount=()=>manual??estimate
 // The local desktop's headphone mode has an explicit 250 ms preset.
 // Guests and speaker mode keep device estimates unless changed on this route.
 const defaultDelay=()=>['127.0.0.1','localhost'].includes(location.hostname)&&localStorage.speakerMode!=='on'?250:null
 const auto=()=>L('自动','自動','自動','Auto')
 const follow=()=>L('跟拍校准','跟拍校準','リズム調整','Tap calibration')
 function update(){
  if(!$('voiceDelay'))return
  $('voiceDelay').value=amount()
  $('voiceDelayValue').textContent=(manual==null?auto()+' ≈ ':'')+amount()+' ms'
  $('voiceDelayAuto').classList.toggle('primary',manual==null)
  $('delayHeadphones').classList.toggle('primary',manual===250)
 }
 function clearFrame(hold=false){
  boundary=ctx?.currentTime??-1
  if(!hold)trace=[]
  previewTrace=[];p=0
  if(autoTune){autoTune.last=-1;autoTune.samples=[];autoTune.next=null;autoTune.at=-1;autoTune.quiet=0;paintAuto()}
 }
 function refresh(){
  const id=soundDevices.route()
  const track=stream?.getAudioTracks()[0]
  const latency=Number(track?.getSettings().latency)||0
  const next=limit(1000*(latency+(ctx?.outputLatency||0)))
  if(route!==id){
   if(trial)stop()
   route=id
   const value=localStorage.getItem('voiceDelay.'+route)
   explicit=value!=null
   manual=value==null?defaultDelay():!Number.isFinite(+value)?null:limit(+value)
   if($('voiceDelayResult'))$('voiceDelayResult').replaceChildren()
   if(stream)clearFrame()
  }
  estimate=next
  update()
 }
 let announceTimer
 function change(ms){
  stop()
  explicit=true;manual=ms==null?null:limit(ms)
  const key='voiceDelay.'+route
  if(manual==null)localStorage.setItem(key,'auto')
  else localStorage.setItem(key,String(manual))
  clearFrame();update()
  clearTimeout(announceTimer)
  announceTimer=setTimeout(()=>{
   if(stream&&micSongId&&s.connected)s.emit('choir',micSongId,true,voiceTiming.mixDelay())
  },220)
 }
 function stop(){
  if(!trial)return
  clearTimeout(trial.timer)
  for(const osc of trial.tones){try{osc.stop()}catch{}}
  trial=null
  if($('tapDelay')){
   $('tapDelay').textContent=follow()
   $('voiceDelayResult').replaceChildren()
  }
 }
 function start(){
  if(trial)return stop()
  const result=$('voiceDelayResult')
  result.replaceChildren()
  if(playing||!stream||!processor||rec?.state==='recording'){
   result.textContent=L('请先暂停歌曲、停止录音并开麦。','請先暫停歌曲、停止錄音並開咪。','曲と録音を停止してマイクをオンにしてください。','Pause the song, stop recording and turn on your mic first.')
   return
  }
  refresh()
  const job=trial={beats:[],hits:[],tones:[],noise:0,peak:0}
  $('tapDelay').textContent=L('取消','取消','中止','Cancel')
  result.textContent=L('听两拍，从第三拍开始跟着节拍轻拍手 7 次。','聽兩拍，跟住節拍輕拍手 7 次。','2 拍聴いたら、7 回リズムに合わせて手を叩きます。','Listen for two beats, then clap along seven times.')
  const start=ctx.currentTime+.7
  for(let i=0;i<9;i++){
   const when=start+i*.68,osc=ctx.createOscillator(),gain=ctx.createGain()
   job.beats.push(when);job.tones.push(osc)
   osc.frequency.value=i<2?660:880
   gain.gain.setValueAtTime(0,when);gain.gain.linearRampToValueAtTime(.09,when+.004);gain.gain.exponentialRampToValueAtTime(.0001,when+.07)
   osc.connect(gain).connect(ctx.destination);osc.start(when);osc.stop(when+.08)
  }
  job.timer=setTimeout(()=>{
   if(trial!==job)return
   const offset=tapOffset(job.beats,job.hits)
   stop()
   if(!result.isConnected)return
   if(offset==null){result.textContent=L('拍点不够稳定，保留原设置。','拍子未夠穩定，保留原設定。','リズムが不安定です。設定を維持します。','Inconsistent taps. Previous setting kept.');return}
   const apply=document.createElement('button')
   apply.textContent=L('采用估计值','採用估計值','推定値を使う','Apply estimate')+' · '+offset+' ms'
   apply.onclick=()=>{change(offset);result.replaceChildren()}
   result.append(apply)
  },6950)
 }
 function taps(samples,midpoint,rate){
  if(!trial)return
  if(playing||!dialog.open||!$('tapDelay')||!stream){stop();return}
  const job=trial
  for(let i=0;i<samples.length;i++){
   const t=midpoint+(i-samples.length/2)/rate,x=Math.abs(samples[i])
   job.noise+=.001*(x-job.noise)
   job.peak=Math.max(job.peak*.999,x)
   if(t>job.beats[0]-.15&&x>Math.max(.018,job.noise*7,job.peak*.48)&&t-(job.hits.at(-1)??-1)>.32)job.hits.push(t)
  }
 }
 function panel(){
  const el=document.createElement('div')
  el.id='voiceDelayPanel'
  el.innerHTML='<div><b>'+L('人声延迟补偿','人聲延遲補償','歌声の遅延補正','Vocal delay compensation')+'</b><output id="voiceDelayValue"></output></div>'+
   '<div><button id="delayLess">−10</button><input id="voiceDelay" type="range" aria-label="'+L('人声补偿毫秒','人聲補償毫秒','歌声補正 ms','Vocal offset ms')+'" min="0" max="600" step="1"><button id="delayMore">+10</button></div>'+
   '<small>'+L('绿线偏晚可加大数值。手动或跟拍校准也会调整听众收到的人声时间，按设备组合保存。','手動同跟拍校準亦會調整聽眾收到嘅人聲時間。','手動・タップ調整はリスナーへの歌声の時刻にも反映されます。','Manual and tap calibration also adjust vocal timing for listeners. Saved per audio route.')+'</small>'+
   '<div><button id="voiceDelayAuto">'+auto()+'</button><button id="delayHeadphones">'+L('耳机','耳機','イヤホン','Headset')+' 250 ms</button><button id="tapDelay">'+follow()+'</button></div><small role="status" id="voiceDelayResult"></small>'
  body.querySelector('.routes').after(el)
  $('voiceDelay').oninput=e=>change(+e.target.value)
  $('delayLess').onclick=()=>change(amount()-10)
  $('delayMore').onclick=()=>change(amount()+10)
  $('voiceDelayAuto').onclick=()=>change(null)
  $('delayHeadphones').onclick=()=>change(250)
  $('tapDelay').onclick=start
  dialog.addEventListener('close',stop,{once:true})
  refresh()
 }
 // The desktop's initial 250 ms guide preset is not a hardware measurement.
 // Use reported device timing for listeners until the singer calibrates this route.
 return {panel,refresh,stop,taps,amount,clearFrame,mixDelay:()=>explicit?amount():estimate,
  second:(midpoint)=>midpoint<boundary?null:alignedSecond(mediaClock(),ctx.currentTime,midpoint,amount(),t?.bv?1:music.playbackRate)}
})()
// Never infer a note from the guide. Keep raw accepted pitches for scoring,
// smooth only the plotted trace. Require confirmation for an abrupt leap.
function voiceTracker(){
 let last=0,smooth=0,candidate=0,at=-Infinity
 return (hz,confidence,frame,time)=>{
  let energy=0
  for(const x of frame)energy+=x*x
  const rms=Math.sqrt(energy/frame.length)
  const fresh=time>=at&&time-at<.095
  const raw=hz>68&&hz<1100?69+12*Math.log2(hz/440):0
  const near=fresh&&Math.abs(raw-last)<2
  if(!raw||!(confidence>=(near?.66:.78))||!(rms>=(near?.00095:.0018))){
   candidate=0;return [0,0]
  }
  if(fresh&&Math.abs(raw-last)>5&&Math.abs(raw-candidate)>1.3){
   candidate=raw;return [0,0]
  }
  candidate=0
  smooth=near?smooth+(raw-smooth)*.58:raw
  at=time;last=raw
  return [raw,smooth]
 }
}
// Before play, show a live preview. At pause, retain the song trace.
let previewTrace=[]
function previewPitch(midpoint,note){
 if(!note&&!previewTrace.length)return
 previewTrace.push([midpoint,note])
 while(previewTrace.length>180||previewTrace[0][0]<midpoint-3)previewTrace.shift()
}
function trackPitch(second,note){
 const last=trace.at(-1)
 if(last&&second<last[0]-.06)return
 if(last&&second<=last[0]){last[1]=note;return}
 trace.push([second,note])
 while(trace.length>180||trace[0][0]<second-3)trace.shift()
}
