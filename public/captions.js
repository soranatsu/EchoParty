// Shared Bilibili captions. Load apart from the video so toggling CC never reloads playback.
function captionSelector(options,selected=''){
 const select=document.createElement('select')
 select.setAttribute('aria-label',L('字幕语言','字幕語言','字幕言語','Subtitle language'))
 select.add(new Option(L('自动','自動','自動','Auto'),''))
 if(options.includes('fr'))select.add(new Option('Français','fr'))
 if(options.includes('ru'))select.add(new Option('Русский','ru'))
 select.value=selected
 return select
}
async function videoCaptions(bv,part=1,lang=''){
 try{
  const r=await fetch('/watch-captions/'+encodeURIComponent(bv)+'?p='+part+(lang?'&lang='+encodeURIComponent(lang):''),{signal:AbortSignal.timeout(15000)})
  if(r.ok)return await r.json()
 }catch{}
 return {}
}
function captionName(ai){
 return ai?L('B站 AI 字幕','B站 AI 字幕','Bilibili AI 字幕','Bilibili AI captions'):L('B站字幕','B站字幕','Bilibili 字幕','Bilibili CC')
}
function captionLyrics(data){
 const stamp=s=>Math.floor(s/60)+':'+(s%60).toFixed(3)
 const lrc=[]
 let total=0
 for(const [start,end,text] of data.cues||[]){
  const row='['+stamp(start)+']'+text.replace(/[\[\]<>]/g,'')+'<'+stamp(end)+'>'
  if(total+row.length>29995)break
  lrc.push(row);total+=row.length+1
 }
 return {lrc:lrc.join('\n'),cc:data.ai?'ai':'cc'}
}
const captionLayer=(()=>{
 let cues=[],enabled=localStorage.episodeCC!=='off',generation=0
 function tick(now){
  const el=$('watchText')
  if(!el)return
  let lo=0,hi=cues.length
  while(lo<hi){const mid=(lo+hi)>>1;if(cues[mid][0]<=now)lo=mid+1;else hi=mid}
  const cue=cues[lo-1],value=enabled&&cue&&now<cue[1]?cue[2]:''
  if(el.textContent!==value)el.textContent=value
 }
 async function mount(film){
  const gen=++generation,btn=$('toggleCC')
  $('ccLanguage')?.remove();btn.hidden=true;cues=[];tick(0)
  if(!film?.bv)return
  const initial=await videoCaptions(film.bv,film.part||1)
  if(gen!==generation)return
  const render=()=>{btn.setAttribute('aria-pressed',String(enabled));tick(movieTime())}
  function use(data){
   cues=data.cues;btn.hidden=false;btn.textContent=data.ai?'AI CC':'CC'
   btn.title=captionName(data.ai)+' · '+data.language
   btn.setAttribute('aria-label',btn.title)
   render()
  }
  if(initial.cues?.length)use(initial)
  if(initial.available?.length){
   const picker=captionSelector(initial.available)
   picker.id='ccLanguage';btn.after(picker)
   let active=''
   picker.onchange=async()=>{
    picker.disabled=true
    const data=picker.value?await videoCaptions(film.bv,film.part||1,picker.value):initial
    if(gen!==generation)return
    picker.disabled=false
    if(!data.cues?.length){picker.value=active;toast(L('字幕暂不可用','字幕暫不可用','字幕を取得できません','Captions unavailable'));return}
    active=picker.value;enabled=true;localStorage.episodeCC='on';use(data);wake()
   }
  }
  btn.onclick=()=>{enabled=!enabled;localStorage.episodeCC=enabled?'on':'off';render();wake()}
  render()
 }
 return {mount,tick}
})()
async function loadSongCaptions(song,manual=false,lang=''){
 if(!manual&&song?.skipLyrics)return
 const bv=song.bv||song.biliMV||song.biliAudio
 if(!bv)return
 const value=captionLyrics(await videoCaptions(bv,1,lang))
 if(song.uid!==t?.uid||!can()||(t.bv||t.biliMV||t.biliAudio)!==bv)return
 if(!manual&&lines.some(x=>x[1]))return
 if(!value.lrc){
  if(manual)toast(L('这个视频未提供可用字幕','呢條片未有可用字幕','利用可能な字幕なし','No available captions'))
  return
 }
 if(manual){
  if(!dialog.open||!$('useCaptions'))return
  dialog.close()
 }
 control('words',value)
}
