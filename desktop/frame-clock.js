// WebView2 bridge for this room's visible official embed only.
(()=>{
 if(window.top===window||location.origin!=='https://player.bilibili.com'||location.pathname!=='/player.html')return
 const bv=new URLSearchParams(location.search).get('bvid')
 if(!/^BV[0-9A-Za-z]{10}$/.test(bv))return
 const target='__HOST__'
 let last=0,wanted=null,pending=false
 function wake(){if(performance.now()-last>180){last=performance.now();parent.postMessage({echo:'hover'},target)}}
 document.addEventListener('pointermove',wake,true)
 document.addEventListener('pointerdown',wake,true)
 function apply(el){
 if(!wanted||!el?.readyState)return
 if(wanted.seek&&Math.abs(el.currentTime-wanted.seconds)>.075)el.currentTime=wanted.seconds
 wanted.seek=false
 if(!wanted.play){el.pause();return}
 if(Number.isFinite(wanted.volume)&&wanted.volume>=0&&wanted.volume<=1){
 el.volume=wanted.volume;el.muted=wanted.volume===0
 }
 if(el.paused&&!el.ended&&!pending){
 pending=true
 el.play().catch(()=>{}).finally(()=>{pending=false})
 }
 }
 // Report only official menu items. Leave login and membership restrictions to the player.
 const choices=()=>Array.from(document.querySelectorAll('.bpx-player-ctrl-quality-menu-item[data-value]'))
 function qualities(){
  const selected=document.querySelector('.bpx-player-ctrl-quality-result')?.textContent.trim()
  const items=choices().map(el=>({code:el.dataset.value,disabled:el.getAttribute('aria-disabled')==='true',label:el.querySelector('.bpx-player-ctrl-quality-text')?.textContent.trim()||el.textContent.trim(),badge:el.querySelector('.bpx-player-ctrl-quality-badge')?.textContent.trim()||''}))
  const video=document.querySelector('video')
  parent.postMessage({echo:'qualities',bv,selected,items,width:video?.videoWidth,height:video?.videoHeight},target)
 }
 let selection=0
 function selectQuality(code,seq,attempt=0){
  if(seq!==selection)return
  const menu=choices()
  if(!menu.length&&attempt<7){setTimeout(()=>selectQuality(code,seq,attempt+1),250);return}
  const available=menu.filter(el=>!el.querySelector('.bpx-player-ctrl-quality-badge')&&el.getAttribute('aria-disabled')!=='true'&&!el.hasAttribute('disabled'))
  const resolution=el=>Number(el.textContent.match(/(\d{3,4})\s*p/i)?.[1]||0)
  // Only select freely available entries exposed by this official player.
  const item=code==='hd'?available.filter(el=>el.dataset.value!=='0'&&resolution(el)>=720).sort((x,y)=>resolution(y)-resolution(x))[0]:available.find(el=>el.dataset.value===code)
  if(item&&!item.classList.contains('bpx-state-active')){
   item.click()
   for(const ms of [300,1500,4000])setTimeout(qualities,ms)
  }else qualities()
 }
 addEventListener('message',e=>{
 const d=e.data
 if(e.source!==parent||e.origin!==target||d?.bv!==bv)return
 if(d.echo==='quality'){
  if(typeof d.code==='string'&&/^(hd|\d{1,4})$/.test(d.code))selectQuality(d.code,++selection)
  else qualities()
  return
 }
 if(d.echo!=='transport'||!Number.isFinite(d.seconds)||d.seconds<0||d.seconds>86400)return
 wanted=d
 apply(document.querySelector('video'))
 })
 setInterval(()=>{
 const el=document.querySelector('video')
 if(!el||!el.readyState)return
 if(wanted&&!wanted.play&&!el.paused)el.pause()
 parent.postMessage({echo:'time',bv,width:el.videoWidth,height:el.videoHeight,duration:el.duration,seconds:el.currentTime,running:!el.paused&&el.readyState>=3,paused:el.paused,ended:el.ended,muted:el.muted},target)
 },80)
})()
