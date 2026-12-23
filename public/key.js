// Keep the room music bus separate from each listener's pitch guide.
let keyInput,keyProcessor,keyLoader,appliedKey=0,requestedKey=0
const keyName=n=>n>0?'+'+n:String(n||0)
function initKeyPanel(){
 const box=document.createElement('div');box.id='keyBar'
 const label=L('演唱标准','演唱標準','ガイド','My guide')
 box.innerHTML='<span>'+label+'</span><button id="keyDown" aria-label="'+label+' −1">−</button><button id="keyValue"></button><button id="keyUp" aria-label="'+label+' +1">+</button><button id="keyReset">'+L('还原','還原','戻す','Reset')+'</button>'
 const status=document.createElement('small');status.id='keyStatus';status.hidden=true;status.setAttribute('role','status')
 const automatic=document.createElement('button');automatic.id='autoKey'
 automatic.textContent=L('自动适配','自動適配','自動','Auto fit')
 automatic.title=L('根据你的音域降低音符和评分标准，原唱与伴奏不变','按你嘅音域調低評分基準，原唱同伴奏不變','ガイドと採点のみ調整します','Fit the guide and scoring to your range. Music stays unchanged.')
 automatic.onclick=autoSelect
 box.append(automatic)
 $('tools').after(box,status)
 $('keyUp').onclick=()=>setGuideShift(guideShift+1)
 $('keyDown').onclick=()=>setGuideShift(guideShift-1)
 $('keyReset').onclick=()=>setGuideShift(0)
 $('keyValue').title=L('选择演唱标准或歌曲移调','選擇演唱標準或歌曲移調','ガイドと原曲キー','My guide and room music key')
 $('keyValue').onclick=()=>{
  if(!t)return
  const uid=t.uid
  const audio=L('歌曲移调 · 全房间','歌曲移調 · 全房','曲のキー · 全員','Music · whole room')
  modal(L('音高设置','音高設定','音程設定','Pitch settings'),'<div id="keyTabs"><button id="personalTab">'+label+'</button><button id="songKeyTab">'+audio+'</button></div><p id="keyInfo"></p><div id="keyChoices"></div>')
  $('songKeyTab').disabled=!can()||!!t.bv
  const show=song=>{
   $('personalTab').classList.toggle('primary',!song)
   $('songKeyTab').classList.toggle('primary',song)
   $('keyInfo').textContent=song?
    L('调整全房间的原唱、伴奏和参考旋律。0 为原调。','調整全房嘅原唱、伴奏同旋律。0 係原調。','全員の原曲、伴奏とガイドを移調します。','Changes the original, backing and guide for everyone. 0 restores the original key.'):
    L('仅调整本机音符和评分基准，原唱、伴奏与麦克风不变。低八度唱可选 −12。','只改本機音符同評分。低八度唱可選 −12。','自分のガイドと採点だけを変更。1 オクターブ下は −12。','Only your guide and scoring change. Choose −12 to sing an octave lower.')
   const choices=$('keyChoices');choices.replaceChildren()
   for(let i=-12;i<=12;i++){
    const b=document.createElement('button');b.textContent=keyName(i)
    b.classList.toggle('primary',i===(song?requestedKey:guideShift))
    b.onclick=()=>{
     dialog.close()
     if(t?.uid!==uid)return
     if(!song)return setGuideShift(i)
     if(can()&&!t.bv)control('key',i)
    }
    choices.append(b)
   }
  }
  $('personalTab').onclick=()=>show(false)
  $('songKeyTab').onclick=()=>show(true)
  show(false)
 }
}
function renderKey(){
 requestedKey=t?.key||0
 if(autoTune&&autoTune.key!==guideKey())resetAuto()
 paintAuto()
 $('keyValue').textContent=keyName(guideShift)
 for(const id of ['keyDown','keyUp','keyReset','keyValue'])$(id).disabled=!t||id==='keyDown'&&guideShift<=-12||id==='keyUp'&&guideShift>=12
 if(ctx)updateKey()
}
function loadShifter(){
 if(!keyLoader)keyLoader=new Promise((resolve,reject)=>{
 const el=document.createElement('script')
 el.src='/stretch.js';el.onerror=reject
 el.onload=()=>resolve(window.SignalsmithStretch(ctx))
 document.head.append(el)
 }).then(async node=>{
 await node.configure({blockMs:52,intervalMs:13,splitComputation:true})
 await node.schedule({active:true,semitones:requestedKey})
 keyInput=ctx.createGain()
 const src=ctx.createMediaElementSource(music)
 src.connect(keyInput);keyInput.connect(ctx.destination)
 if(monitorGain){monitorGain.disconnect();monitorGain.connect(keyInput)}
 node.connect(ctx.destination)
 keyProcessor=node
 })
 return keyLoader
}
async function updateKey(){
 if(!ctx||appliedKey===requestedKey)return
 try{
 if(!keyProcessor)await loadShifter()
 const n=requestedKey
 if(n===appliedKey)return
 if(!n||!appliedKey){keyInput.disconnect();keyInput.connect(n?keyProcessor:ctx.destination)}
 if(n)keyProcessor.schedule({active:true,semitones:n})
 appliedKey=n
 }catch{
 if(requestedKey){
 toast(L('当前设备无法移调，已保留原调','此裝置無法移調','キー変更に失敗','Pitch shift unavailable'))
 if(can())control('key',0)
 }
 }
}
function inputSettings(){
 const wrap=document.createElement('div')
 wrap.innerHTML='<h3>'+L('麦克风处理','咪高峰處理','マイク入力','Mic processing')+'</h3><select id="inputMode"><option value="off">'+L('耳机直通 · 保留轻声','耳機直通','ヘッドホン','Headphones · raw')+'</option><option value="on">'+L('扬声器 · 开启回声消除','外放防回音','スピーカー','Speakers · echo cancellation')+'</option></select><p>'+L('两种模式都关闭软件降噪和自动增益。使用外放时请开启回声消除。','兩種模式都關閉降噪，外放建議防回音。','スピーカー使用時はエコー除去を選択。','Noise suppression and automatic gain are off. Use echo cancellation with speakers.')+'</p>'
 const keep=document.createElement('label')
 keep.className='keepLeadMic'
 keep.innerHTML='<input type="checkbox" id="keepLeadMic"><span>'+L('连续主唱时保持开麦','連續主唱時保持開咪','自分の曲が続くときはマイクを維持','Keep mic on between my songs')+'</span>'
 const box=keep.querySelector('input')
 box.checked=localStorage.keepLeadMic!=='off'
 box.onchange=()=>{
  localStorage.keepLeadMic=box.checked?'on':'off'
  if(!box.checked&&!t&&stream)stopMic()
 }
 wrap.append(keep)
 body.querySelector('.routes').after(wrap)
 $('inputMode').addEventListener('change',()=>queueMicrotask(()=>voiceTiming.refresh()))
 bindInputMode($('inputMode'),()=>stream,async()=>{
  const mode=earMode
  stopMic();await toggleMic()
  if(stream&&mode!=='off')setMonitor(mode)
 },()=>rec?.state==='recording')
}
