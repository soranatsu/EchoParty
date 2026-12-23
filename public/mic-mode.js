// Chromium can resolve applyConstraints() while leaving the old setting active.
function bindInputMode(select,current,reopen,recording=()=>false){
 select.value=localStorage.speakerMode||'off'
 select.onchange=async()=>{
  localStorage.speakerMode=select.value
  const active=current(),want=select.value==='on'
  if(!active)return
  if(recording())return toast(L('录音继续，设置将在下次开麦时生效','下次開咪時生效','次のマイク開始時に適用','Recording continues. Change applies next time you enable the mic.'))
  select.disabled=true
  try{
   const track=active.getAudioTracks()[0]
   try{await track.applyConstraints({echoCancellation:{exact:want},noiseSuppression:false,autoGainControl:false})}catch{}
   if(current()!==active||track.getSettings?.().echoCancellation===want)return
   if(!recording())await reopen()
   const applied=current()?.getAudioTracks()[0]?.getSettings?.().echoCancellation
   if(current()&&applied!==want)toast(L('设备未确认回声设置，请检查麦克风','裝置未確認回聲設定','エコー設定を確認してください','Echo setting not confirmed by the device'))
  }finally{select.disabled=false}
 }
}
