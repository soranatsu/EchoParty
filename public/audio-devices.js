// Shared by both modes. All routing is confined to this page.
const soundDevices=(()=>{
 const media=navigator.mediaDevices
 let config,devices=[],desiredMic=localStorage.mic||'',desiredOut=localStorage.speakerId||''
 let output='',inputId='',timer,running=false,pending=false,deviceVersion=0,inputBusy=false,outputJob=Promise.resolve(),notice=''
 const defaultName=()=>L('系统默认','系統預設','システム既定','System default')
 const rows=kind=>devices.filter(x=>x.kind===kind&&x.deviceId&&x.deviceId!=='default')
 const find=(kind,id)=>rows(kind).find(x=>x.deviceId===id)
 const outputTargets=()=>[config.player,config.context()].filter(Boolean)
 const supportsOutput=()=>outputTargets().every(item=>typeof item.setSinkId==='function')
 const source=()=>config.current()?.getAudioTracks()[0]
 const constraints=id=>({deviceId:id?{exact:id}:undefined,channelCount:1,echoCancellation:localStorage.speakerMode==='on',noiseSuppression:false,autoGainControl:false})
 function warn(msg){notice=msg;toast(msg)}
 async function capture(id=inputId){
  try{return await media.getUserMedia({audio:constraints(id)})}
  catch(e){
   if(!id||!['NotFoundError','OverconstrainedError'].includes(e.name))throw e
   inputId=''
   return media.getUserMedia({audio:constraints('')})
  }
 }
 function ended(active){
  if(config.current()!==active)return
  inputId=''
  switchMic('',true).finally(refresh)
 }
 function observe(active){
  active.getAudioTracks()[0].onended=()=>ended(active)
  refresh()
 }
 async function switchMic(id,emergency=false){
  const active=config.current()
  if(!active){inputId=id;return true}
  if(inputBusy)return false
  inputBusy=true;render()
  let next
  try{
   next=await capture(id)
   if(active!==config.current()){next.getTracks().forEach(t=>t.stop());return false}
   config.replace(next)
   inputId=id&&next.getAudioTracks()[0].getSettings().deviceId===id?id:''
   active.getTracks().forEach(t=>t.stop())
   observe(next)
   return true
  }catch{
   next?.getTracks().forEach(t=>t.stop())
   if(config.current()===active&&(emergency||source()?.readyState==='ended'))config.stop()
   warn(L('麦克风切换失败，请检查设备或权限','咪高峰切換失敗','マイクを確認してください','Could not switch microphone. Check the device and permission.'))
   return false
  }finally{inputBusy=false;render()}
 }
 function setOutput(id){
  outputJob=outputJob.then(async()=>{
   const old=output,targets=outputTargets()
   try{
    for(const el of targets){
     if((el.sinkId||'')===id)continue
     await el.setSinkId(id)
    }
    output=id
    return true
   }catch{
    const fallback=find('audiooutput',old)?old:''
    await Promise.allSettled(targets.map(async el=>{if(el.setSinkId)await el.setSinkId(fallback)}))
    output=fallback
    warn(L('此输出设备不可用，请检查扬声器权限','輸出裝置不可用','出力先を確認してください','Output unavailable. Check speaker permission.'))
    return false
   }
  })
  return outputJob
 }
 function headphoneAssist(track){
  const group=(kind,id)=>devices.find(d=>d.kind===kind&&d.deviceId===(id||'default'))
  const input=group('audioinput',track?.getSettings().deviceId||inputId)||group('audioinput',inputId)
  const out=group('audiooutput',output)
  const headset=/headset|hands[ -]?free|airpods|earbuds|headphones|bluetooth|耳机|耳機|免提|蓝牙|藍牙|ヘッド|イヤホン|\bHFP\b/i
  const handsfree=/hands[ -]?free|免提|\bHFP\b/i
  const same=!!(input?.groupId&&out?.groupId&&input.groupId===out.groupId)
  const likely=headset.test(input?.label||'')||same&&headset.test(out?.label||'')||handsfree.test(out?.label||'')
  const external=rows('audioinput').filter(d=>d.label&&d.deviceId!=='communications'&&d.deviceId!==input?.deviceId&&
   (!out?.groupId||d.groupId!==out.groupId)&&!headset.test(d.label)&&!/virtual|virtual cable|stereo mix|立体声混音|loopback/i.test(d.label))
  const better=external.find(d=>/array|built.in|internal|内置|內建|阵列|陣列|内蔵|マイク配列/i.test(d.label))||external.find(d=>/usb|mic|麦克风|話筒|マイク/i.test(d.label))
  const fix=$('keepStereo')
  $('stereoHelp').hidden=!likely&&!same
  $('stereoHint').textContent=L('如果是蓝牙耳机，耳机麦克风可能触发单声道通话模式。保留耳机播放，改用电脑或 USB 麦克风。','藍牙耳咪可能切換通話模式，建議保留耳機播放並改用獨立咪。','Bluetooth 通話モードを避けるには、出力はそのままで別のマイクを使用してください。','A Bluetooth headset mic can switch playback to mono call mode. Keep headphone output and use the built-in or a USB mic.')
  fix.hidden=!better;fix.disabled=inputBusy
  if(!better)return
  fix.textContent=L('保留输出，改用 ','保留輸出，改用 ','マイクを変更 · ','Keep output, use ')+better.label
  fix.onclick=async()=>{
   const field=$('devices');field.value=better.deviceId
   if(field.value===better.deviceId)await field.onchange({target:field})
  }
 }
 // Device IDs are scoped to this origin. Keep only a short local preference key.
 function route(){
  const key=(kind,id)=>id||devices.find(d=>d.kind===kind&&d.deviceId==='default')?.groupId||'default'
  const pair=[key('audioinput',inputId),key('audiooutput',output),localStorage.speakerMode||'off'].join('|')
  let n=0
  for(const c of pair)n=(Math.imul(31,n)+c.charCodeAt(0))|0
  return n.toString(36)
 }
 function render(){
  config?.changed?.()
  const ins=$('devices'),outs=$('outputs')
  if(!ins||!outs||!dialog.open)return
  function options(el,kind,id){
   const d=devices.find(x=>x.deviceId==='default'&&x.kind===kind)
   const initial=defaultName()+(d?.label?' · '+d.label:'')
   el.replaceChildren(new Option(initial,''))
   for(const x of rows(kind))el.add(new Option(x.label||(kind==='audioinput'?'Mic ':'Audio ')+el.length,x.deviceId))
   el.value=find(kind,id)?id:''
   el.title=el.selectedOptions[0]?.text||''
  }
  options(ins,'audioinput',inputId);options(outs,'audiooutput',output)
  ins.disabled=!media||inputBusy;outs.disabled=!media||!supportsOutput()
  $('allowDevices').hidden=!media||!!devices.find(d=>d.kind==='audioinput'&&d.label)
  const hint=!media?L('请使用 HTTPS 或桌面版','請用 HTTPS 或桌面版','HTTPS が必要です','Use HTTPS or the desktop app'):!supportsOutput()?L('当前浏览器由系统选择输出','輸出由系統控制','OS の出力を使用','This browser uses system output'):
   (notice||L('插拔时自动刷新，B 站内嵌播放器可能使用系统输出。','自動更新，B 站可能用系統輸出。','自動更新。埋め込み動画は既定の出力を使う場合があります。','Auto-refresh on connection changes. Embedded videos may use system output.'))
  $('routeHint').textContent=hint
  const track=source()
  headphoneAssist(track)
  $('routeNow').textContent=track?.label?L('正在使用 ','使用緊 ','使用中 ','Active mic · ')+track.label:''
 }
 async function refresh(){
  if(!media?.enumerateDevices||!config){render();return}
  if(running){pending=true;return}
  running=true
  try{
   const rev=deviceVersion
   const list=await media.enumerateDevices()
   if(rev!==deviceVersion){pending=true;return}
   devices=list.filter(d=>d.kind==='audioinput'||d.kind==='audiooutput')
   const mic=find('audioinput',desiredMic)?desiredMic:'',out=find('audiooutput',desiredOut)?desiredOut:''
   const missing=!!((desiredMic&&!mic)||(desiredOut&&!out))
   if(missing&&devices.some(d=>d.label))notice=L('首选设备已断开，临时使用系统默认，接回后自动恢复。','裝置斷線，暫用系統預設。','未接続のため一時的に既定のデバイスを使用。','Preferred device disconnected. Using system default until it returns.')
   else notice=''
   if(mic!==inputId&&!inputBusy)await switchMic(mic)
   if(out!==output||outputTargets().some(el=>(el.sinkId||'')!==out))await setOutput(out)
  }catch{notice=L('无法获取设备列表','無法讀取裝置','デバイス一覧を取得できません','Could not list devices')}
  finally{running=false;render();if(pending){pending=false;schedule()}}
 }
 function schedule(){clearTimeout(timer);timer=setTimeout(refresh,250)}
 function init(c){
  config=c
  media?.addEventListener?.('devicechange',schedule)
  window.addEventListener('focus',schedule)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()})
  setInterval(()=>{if(!document.hidden&&(source()||dialog.open&&$('outputs')||desiredOut||desiredMic))refresh()},6000)
  refresh()
 }
 function open(){
  const box=document.createElement('div');box.className='routes'
  box.innerHTML='<div><b>'+L('音频设备','音訊裝置','オーディオ','Audio devices')+'</b><button id="scanDevices">'+icon('refresh-cw')+L('刷新','刷新','更新','Refresh')+'</button></div>'+
  '<label for="devices">'+L('输入 · 麦克风','輸入 · 咪高峰','入力 · マイク','Input · microphone')+'</label><select id="devices"></select>'+
  '<label for="outputs">'+L('输出 · 耳机 / 扬声器','輸出 · 耳機 / 喇叭','出力 · スピーカー','Output · headphones / speakers')+'</label><select id="outputs"></select>'+
  '<div id="stereoHelp" hidden><small id="stereoHint"></small><button id="keepStereo" hidden></button></div><small id="routeNow"></small><small id="routeHint"></small><button id="allowDevices" hidden>'+L('授权麦克风以显示设备名称','授權咪高峰顯示名稱','マイク権限を許可して一覧を表示','Allow microphone to list device names')+'</button>'
  body.prepend(box);icons()
  $('devices').onchange=async e=>{
   const id=e.target.value
   deviceVersion++
   if(await switchMic(id)){desiredMic=localStorage.mic=id;notice=''}
   refresh()
  }
  $('outputs').onchange=async e=>{
   const id=e.target.value
   deviceVersion++;e.target.disabled=true
   if(await setOutput(id)){desiredOut=localStorage.speakerId=id;notice=''}
   render()
  }
  $('scanDevices').onclick=async e=>{
   const b=e.currentTarget;b.disabled=true
   await refresh();b.disabled=false
   b.animate([{opacity:.3},{opacity:1}],{duration:450})
  }
  $('allowDevices').onclick=async()=>{
   try{const brief=await media.getUserMedia({audio:true});brief.getTracks().forEach(t=>t.stop());await refresh()}
   catch{toast(L('未获得麦克风权限','未獲授權','マイクを許可してください','Microphone permission needed'))}
  }
  render();refresh()
 }
 return {init,open,observe,capture,refresh,route,contextReady:()=>{if(output)setOutput(output)}}
})()
