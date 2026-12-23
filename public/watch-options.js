// The room selects a page. Each device controls its own official player quality.
const filmOptions=(()=>{
 let meta=null,qualityInfo=null,mode='',request=0,probe,tries=0
 const partsLabel=()=>L('选集','選集','パート','Parts')
 const qLabel=()=>L('画质','畫質','画質','Quality')
 const again=()=>L('暂时读不到分 P，请重试','未能讀取分 P','パートを再読込','Retry loading parts')
 const action=(text,fn,cls='')=>{
  const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=text;b.onclick=fn;return b
 }
 const text=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el}
 function close(){
  clearTimeout(probe);mode=''
  if($('filmSheet').hasAttribute('popover')){
   $('filmSheet').hidePopover();$('filmSheet').removeAttribute('popover')
  }
  $('filmSheet').hidden=true;$('filmSheet').replaceChildren()
  $('nativeDone').hidden=true;screenBox.classList.remove('nativeMenu')
  $('choosePart').setAttribute('aria-expanded','false')
  $('chooseQuality').setAttribute('aria-expanded','false')
  wake()
 }
 function sheet(next,title){
  mode=next
  const panel=$('filmSheet'),header=document.createElement('header')
  const done=action('×',close,'closeOptions')
  done.setAttribute('aria-label',L('关闭','關閉','閉じる','Close'))
  header.append(text('strong',title),done)
  panel.replaceChildren(header);panel.hidden=false
  if(panel.showPopover&&matchMedia('(max-width:640px) and (orientation:portrait)').matches){
   panel.setAttribute('popover','manual')
   if(!panel.matches(':popover-open'))panel.showPopover()
  }
  $('chooseQuality').setAttribute('aria-expanded',String(mode==='quality'))
  $('choosePart').setAttribute('aria-expanded',String(mode==='parts'))
  wake()
  return panel
 }
 async function read(x){
  const r=await fetch('/watch-info/'+x.bv+'?p='+(x.part||1))
  if(!r.ok)throw Error()
  const data=await r.json()
  if(!data.parts?.length)throw Error()
  return data
 }
 function selection(data,p){
  const {parts,baseTitle,...item}=data
  return {...item,kind:'bili',part:p.part,duration:p.duration,title:baseTitle+(parts.length===1?'':' · P'+p.part+' '+p.name)}
 }
 function list(panel,data,live){
  const parts=data.parts,film=a.film
  const area=document.createElement('div')
  area.className='partChoices'
  const current=film?.bv===data.bv?film.part:0
  const locked=!queueAllowed()
  if(locked)panel.append(text('small',L('仅房主可选集','只限房主選集','ホストのみ','Host controls the playlist')))
  if(live&&!locked&&current<parts.length){
   const series=action(L('后续分 P 加入待播','加入之後嘅分 P','続きも追加','Queue remaining parts'),()=>{
    series.disabled=true
    s.timeout(9000).emit('screenPart',film.uid,current+1,true,(err,n)=>{
     if(!series.isConnected)return
     series.disabled=false
     series.textContent=err||n===false?again():n?L('已加入待播','已加入待播','追加済み','Queued')+' · '+n:L('已在队列中或队列已满','已加入或已滿','追加済みまたは満杯','Already queued or full')
    })
   },'series')
   panel.append(series)
  }
  const filter=document.createElement('input')
  filter.type='search';filter.placeholder=L('搜分 P 标题或序号','搜尋標題或編號','タイトル・番号を検索','Find by title or number')
  if(parts.length>10)panel.append(filter)
  panel.append(area)
  let pageSize=60
  function draw(){
   const value=filter.value.trim().toLowerCase()
   const rows=parts.filter(p=>!value||('p'+p.part+' '+p.name).toLowerCase().includes(value))
   const start=!value&&current>pageSize?Math.max(0,current-5):0
   area.replaceChildren()
   if(!rows.length)area.append(text('small',L('没有匹配的分 P','搵唔到','該当なし','No matching parts')))
   if(start)area.append(action(L('显示之前的分 P','之前嘅分 P','前を表示','Show earlier parts'),()=>{pageSize=current+60;draw()}))
   for(const p of rows.slice(start,start+pageSize)){
    const item=selection(data,p),row=document.createElement('div'),active=current===p.part
    const b=action('',()=>{
     if(!live){
      if(owner())return sendFilm({...item,playNow:true})
      return addToQueue(item,add)
     }
     if(!can()||film.uid!==a.film.uid)return
     b.disabled=true
     s.timeout(9000).emit('screenPart',film.uid,p.part,false,(err,ok)=>{
      if(!b.isConnected)return
      if(err||!ok){b.disabled=false;return toast(again())}
      close()
     })
    },'partPick')
    b.dataset.part=p.part
    b.disabled=active||locked
    b.title=p.name
    b.append(text('em','P'+p.part),text('span',p.name),text('time',time(p.duration)))
    if(active)b.setAttribute('aria-current','true')
    const queued=inRoom(item)
    const add=action(queued?'✓':'＋',()=>addToQueue(item,add),'partQueue')
    add.disabled=locked||queued;add.setAttribute('aria-label',L('加入待播','加入待播','追加','Queue')+' P'+p.part)
    row.append(b,add);area.append(row)
   }
   if(rows.length>start+pageSize)area.append(action(L('加载更多','載入更多','もっと見る','More'),()=>{pageSize=start+pageSize+60;draw()}))
   if(!value&&current)area.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
  }
  filter.oninput=()=>{pageSize=60;draw()};draw()
 }
 async function browse(x,known){
  const back=L('返回搜索','返回搜尋','検索に戻る','Back to results')
  modal(partsLabel(),'<div id="partBrowser"></div>')
  const root=$('partBrowser')
  root.append(action('‹ '+back,openBili),text('p',x.title))
  const wait=text('small',L('正在读取分 P…','讀取中…','読込中…','Loading parts…'));root.append(wait)
  try{
   const data=known||await read(x)
   if(!root.isConnected||!dialog.open)return
   wait.remove();$('heading').textContent=partsLabel()+' · '+data.parts.length
   list(root,data,false)
  }catch{
   wait.remove()
   root.append(action(again(),()=>browse(x)))
  }
 }
 function query(code){
  setBiliQuality($('biliPlayer'),a.film?.bv,code)
 }
 function resetQuality(){
  qualityInfo=null;$('chooseQuality').textContent=qLabel()
  if(mode==='quality'||mode==='native')close()
 }
 function native(){
  close();mode='native';screenBox.classList.add('nativeMenu')
  $('nativeDone').hidden=false;wake()
 }
 function quality(d){
  if(!Array.isArray(d.items))return
  qualityInfo={...d,items:d.items.slice(0,24).filter(x=>typeof x?.label==='string'&&typeof x.code==='string')}
  $('chooseQuality').textContent=d.selected&&typeof d.selected==='string'?qLabel()+' · '+d.selected.slice(0,10):qLabel()
  if(mode==='quality'){
   showQuality()
   clearTimeout(probe)
   if(!qualityInfo.items.length&&tries++<8)probe=setTimeout(()=>query(),450)
  }
 }
 function showQuality(){
  const panel=sheet('quality',qLabel()+' · '+L('仅本机','只限本機','この端末のみ','This device'))
  const opts=qualityInfo?.items||[]
  if(bridge?.width)panel.append(text('small',playbackLabel(qualityInfo)+L('当前解码','目前解碼','再生中','Playing')+' '+bridge.width+' × '+bridge.height))
  if(opts.length){
   const box=document.createElement('div');box.className='qualityList'
   for(const x of opts){
    const b=action('',()=>{query(x.code);close()})
    b.append(text('span',x.label),text('small',x.badge||''))
    b.disabled=!!x.badge||x.disabled===true;b.dataset.code=x.code
    b.setAttribute('aria-pressed',String(x.label===qualityInfo.selected||!!qualityInfo.selected&&x.label.startsWith(qualityInfo.selected+'(')))
    box.append(b)
   }
   panel.append(box)
  }else panel.append(text('small',L('在 B 站播放器右下角选择清晰度，选好后返回。可选画质由 B 站提供。','喺 B 站播放器右下角揀畫質。','Bilibili の画質メニューで選択してください。','Choose quality at the bottom right of the Bilibili player.')))
  addBiliLogin(panel)
  if(!qualityInfo?.direct)panel.append(action(L('打开原生播放器控件','打開原生控制','プレイヤーで選択','Show player controls'),native,'nativeToggle'))
 }
 async function mount(film){
  const seq=++request
  close();resetQuality();meta=null
  $('filmOptions').hidden=!film?.bv
  $('choosePart').hidden=true
  $('choosePart').textContent=partsLabel()
  if(!film?.bv)return
  try{
   const data=await read(film)
   if(seq!==request||a?.film?.uid!==film.uid)return
   meta=data
   if(!bridge?.width)setRatio(data.width,data.height)
   if(owner()&&data.duration&&!bridge?.duration&&Math.abs(film.duration-data.duration)>.25)s.emit('screenDuration',film.uid,data.duration)
   $('choosePart').hidden=data.parts.length<2
   $('choosePart').textContent=partsLabel()+' '+film.part+'/'+data.parts.length
  }catch{if(seq===request){$('choosePart').hidden=false;$('choosePart').textContent=partsLabel()+' ↻'}}
 }
 function init(){
  $('choosePart').onclick=()=>{
   if(mode==='parts')return close()
   if(!meta)return mount(a.film).then(()=>{if(meta?.parts.length>1)$('choosePart').click();else if(!meta)toast(again())})
   list(sheet('parts',partsLabel()+' · '+meta.parts.length),meta,true)
  }
  $('chooseQuality').onclick=()=>{
   if(mode==='quality')return close()
   tries=0;showQuality();query()
  }
  $('nativeDone').textContent=L('返回观影厅','返回觀影廳','戻る','Back to cinema')
  $('nativeDone').onclick=()=>{close();if(bridge){query();sendFrame(true)}}
  document.addEventListener('pointerdown',e=>{
   if(mode&&mode!=='native'&&!e.target.closest('#filmSheet,#filmOptions'))close()
  },true)
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode){e.stopImmediatePropagation();close()}},true)
 }
 return {init,mount,browse,quality,query,resetQuality,close}
})()
