// Use the same media time as the lyric highlights, including after pause and seek.
const emptyGuide=[]
function cuePlan(lyrics,notes){
 const cues=[],stops=[]
 let entry=null
 const gap=5.5
 if(!lyrics.length){
  let last=null
  for(const [start,duration] of notes){
   if((last==null&&start>=3.95)||(last!=null&&start-last>=gap))cues.push({at:start,index:-1})
   last=Math.max(last||0,start+duration)
  }
  return {cues,stops,entry:notes[0]?.[0]??null}
 }
 let k=0,lastEnd=0
 const coverage=notes.length?notes.at(-1)[0]+notes.at(-1)[1]:0
 let marker=false
 for(let i=0;i<lyrics.length;i++){
  const [line,raw]=lyrics[i]
  if(/^\s*[\[【(（]?\s*(?:前奏|间奏|間奏|音乐|音樂|演奏|纯音乐|instrumental|intro|interlude|music|solo|♪+|♫+)\s*[\]】)）]?\s*$/i.test(raw)){marker=true;continue}
  if(!raw.replace(/<[^>]*>/g,'').trim())continue
  const first=raw.match(/^\s*<(\d+):(\d+(?:\.\d+)?)>/)
  const at=first?Math.max(line,60*+first[1]+ +first[2]):line
  while(k<notes.length&&notes[k][0]<at-.45){
   lastEnd=Math.max(lastEnd,notes[k][0]+notes[k][1]);k++
  }
  let should=at>=3.95&&(entry==null||marker&&line-lyrics[i-1][0]>=4)
  if(entry==null)entry=at
  if(i){
   const [prev,text]=lyrics[i-1],distance=at-prev
   const end=text.match(/<(\d+):(\d+(?:\.\d+)?)>\s*$/)
   const tail=end?60*+end[1]+ +end[2]:null
   const guided=coverage>=at-.3&&lastEnd>prev+.05
   // A line-level LRC gives no end. Reserve a conservative sung portion in a long gap.
   const stop=tail??(guided?lastEnd:prev+Math.min(6,Math.max(2.5,Array.from(text).length*.33)))
   if(distance>=gap&&at-stop>=gap){
    should=true;stops[i-1]=Math.min(at,Math.max(prev+.25,stop))
   }
  }
  if(should)cues.push({at,index:i})
  marker=false
 }
 return {cues,stops,entry}
}
function showEntry(index,clock,plan){
 const cue=plan.cues.find(c=>clock<c.at&&clock>=c.at-4)
 const remaining=cue?Math.min(4,Math.ceil(cue.at-clock)):0
 const el=$('countIn')
 if(el.dataset.remaining!==String(remaining)){
  el.dataset.remaining=remaining;el.hidden=!remaining
  for(let i=0;i<4;i++)el.children[i].classList.toggle('lit',i<remaining)
 }
 if(remaining)el.style.setProperty('--pulse',String(Math.max(0,(cue.at-clock-remaining+.3)/.3)))
 return cue&&cue.index>=0?cue.index:index
}
