// The original LRC remains the lookup key for readings and for manual mode.
// Positions in this module use media seconds and Unicode code point indices.
let followVocals=true,lastLyricPlan
const hasWordStamps=raw=>/<\d+:\d+(?:\.\d+)?>/.test(raw)
const singingText=raw=>/[\p{L}\p{N}]/u.test(raw)&&!/^(?:间奏|間奏|前奏|纯音乐|instrumental|intro|interlude|solo|music)$/i.test(raw)
function firstAt(list,time){
 let i=0,j=list.length
 while(i<j){const m=(i+j)>>1;if(list[m][0]<time)i=m+1;else j=m}
 return i
}
function vocalAlignment(source,notes){
 if(!notes.length||source.some(x=>hasWordStamps(x[1])))return {rows:source,shift:0}
 // Long silent gaps provide much stronger evidence than changes in pitch.
 const attacks=[]
 let end=-Infinity
 for(const [at,len] of notes){
  if(len<.04)continue
  if(at-end>=.32)attacks.push([at])
  end=Math.max(end,at+len)
 }
 function closest(at){
  const i=firstAt(attacks,at)
  const l=attacks[i-1]?.[0]??-Infinity,r=attacks[i]?.[0]??Infinity
  return at-l<r-at?l:r
 }
 const starts=source.filter(([at,text])=>at<=end+.35&&singingText(text)).slice(0,180).map(x=>x[0])
 const candidates=new Set([0])
 for(const at of starts){
  for(let i=firstAt(attacks,at-6);i<attacks.length&&attacks[i][0]<=at+6;i++)
   candidates.add(Math.round((attacks[i][0]-at)*20)/20)
 }
 function score(shift){
  let value=0,prev=-1
  const deltas=[]
  for(const at of starts){
   const anchor=closest(at+shift),d=Math.abs(anchor-at-shift)
   if(d>.22||anchor===prev)continue
   value+=1-(d/.25)**2
   deltas.push(anchor-at);prev=anchor
  }
  return {value:value/(1+.04*Math.abs(shift)),deltas,shift}
 }
 const base=score(0)
 let best=base
 for(const candidate of candidates)if(candidate){
  const hit=score(candidate)
  if(hit.value>best.value)best=hit
 }
 let shift=0
 if(best.deltas.length>=Math.max(3,starts.length*.29)&&best.value>=base.value+1.1){
  const sorted=best.deltas.sort((a,b)=>a-b)
  shift=sorted[sorted.length>>1]
  if(Math.abs(shift)<.12)shift=0
 }
 const rows=source.map(([at,text],i)=>{
  const expected=at+shift,anchor=closest(expected)
  // Never reorder two close lyric lines or move empty end markers onto a vocal.
  const limit=Math.min(.32,(at-(source[i-1]?.[0]??-Infinity))*.45,((source[i+1]?.[0]??Infinity)-at)*.45)
  return [singingText(text)&&Math.abs(anchor-expected)<limit?anchor:expected,text]
 })
 return {rows,shift}
}
function lyricUnits(text,reading){
 const units=[],sounds=new Map()
 if(reading&&/[\u3041-\u30ff]/.test(text)){
  for(const part of rubyLayout(text,reading))if(part.kanji&&part.sound){
   const weight=Math.min(4,Math.max(1,(part.sound.match(/[aeiou]|n(?![aeiouy])/g)||[]).length/part.width))
   for(let i=0;i<part.width;i++)sounds.set(part.i+i,weight)
  }
 }
 let at=0
 for(const [word] of text.matchAll(/[\p{Script=Latin}\p{Script=Cyrillic}\p{M}0-9]+(?:['’\-][\p{Script=Latin}\p{Script=Cyrillic}\p{M}0-9]+)*|[ぁ-んァ-ヶ][ゃゅょャュョ]?|./gu)){
  const len=Array.from(word).length
  if(/[\p{L}\p{N}]/u.test(word)){
   const weight=sounds.get(at)??((/\p{Script=Cyrillic}/u.test(word)?Math.max(1,(word.match(/[аеёиоуыэюя]/giu)||[]).length):/\p{Script=Latin}/u.test(word)?Math.max(1,(word.normalize('NFD').replace(/\p{M}/gu,'').match(/[aeiouyœæ]+/gi)||[]).length):1))
   units.push({word,at,weight})
  }
  at+=len
 }
 return units
}
// Partition the longer sequence into ordered groups. When counts match this
// is exactly one onset per unit. A sustained pitch may carry multiple syllables.
function groupStarts(short,long,breaks){
 const a=[0],b=[0]
 for(const w of short)a.push(a.at(-1)+w)
 for(const w of long)b.push(b.at(-1)+w)
 const m=short.length,n=long.length
 const result=[0]
 for(let i=1;i<m;i++){
  const expected=a[i]/a[m]
  let best=result[i-1]+1,cost=Infinity
  for(let j=best;j<=n-(m-i);j++){
   const delta=b[j]/b[n]-expected
   const distance=Math.abs(delta)*m-(breaks?.[j]||0)
   if(distance<cost){cost=distance;best=j}
   if(delta*m>1.5)break
  }
  result.push(best)
 }
 result.push(n)
 return result
}
function sungPoints(units,n,spans){
 const k=units.length,m=spans.length,points=[]
 const weights=units.map(u=>u.weight),lengths=spans.map(([s,e])=>(e-s)**.82)
 const gaps=spans.map(([s],i)=>i?Math.min(.55,(s-spans[i-1][1])*2):0)
 const groups=m>=k?groupStarts(weights,lengths,gaps):groupStarts(lengths,weights)
 for(let i=0;i<Math.min(k,m);i++){
  const a=m>=k?i:groups[i],b=m>=k?i+1:groups[i+1]
  const x=m>=k?groups[i]:i,y=m>=k?groups[i+1]:i+1
  const start=spans[x][0],end=spans[y-1][1]
  if(m>=k){
   const from=a?units[a].at:0,to=units[b]?.at??n
   let total=0,elapsed=0
   for(let j=x;j<y;j++)total+=spans[j][1]-spans[j][0]
   // Hold the fill steady through silence even when the same syllable resumes.
   for(let j=x;j<y;j++){
    const [s,e]=spans[j]
    points.push([from+(to-from)*elapsed/total,s])
    elapsed+=e-s
    points.push([j===y-1?to:from+(to-from)*elapsed/total,e])
   }
  }else{
   const total=weights.slice(a,b).reduce((v,w)=>v+w,0)
   let elapsed=0
   for(let j=a;j<b;j++){
    points.push([j?units[j].at:0,start+(end-start)*elapsed/total])
    elapsed+=weights[j]
   }
   points.push([units[b]?.at??n,end])
  }
 }
 return points
}
function timingFor(index,plan){
 const cached=plan.cache.get(index)
 if(cached&&cached.raw===lines[index][1])return cached
 const start=plan.rows[index][0],raw=lines[index][1],notes=plan.notes
 const clean=raw.replace(/<[\d:.]+>/g,''),n=Array.from(clean).length
 const stop=plan.stops[index]??plan.rows[index+1]?.[0]??Math.min(plan.duration||Infinity,start+5)
 const units=lyricUnits(clean,readings.get(lines[index][0]))
 let points=lyricPoints(raw,start,stop,n),guided=false
 if(plan.align&&units.length&&singingText(clean)&&!hasWordStamps(raw)){
  const spans=[]
  let voiced=0
  for(let i=Math.max(0,firstAt(notes,start)-1);i<notes.length&&notes[i][0]<stop;i++){
   const [at,len]=notes[i],s=Math.max(start,at,spans.at(-1)?.[1]??-Infinity),end=Math.min(stop,at+len)
   if(end-s<.035)continue
   spans.push([s,end]);voiced+=end-s
  }
  // A partial extraction or isolated pitch artifact is not a whole phrase.
  if(spans.length&&voiced>=Math.min(.9,.045*units.length)&&spans[0][0]-start<.55&&
    (notes.at(-1)[0]+notes.at(-1)[1]>=stop-.5||!plan.rows[index+1]||!plan.rows[index+1][1]||plan.complete)){
   points=sungPoints(units,n,spans);guided=true
  }
 }
 const words=units.map(({word,at},i)=>{
  const char=guided&&!i?0:at
  const j=points.findLastIndex(q=>q[0]<=char),[x,s]=points[j],[y,e]=points[j+1]||[n,stop]
  return {word,time:s+(char-x)*(e-s)/Math.max(.001,y-x)}
 })
 const phrase={raw,points,words,guided}
 plan.cache.set(index,phrase)
 return phrase
}
function lyricTimeline(notes=t?.notes||emptyGuide){
 const old=lastLyricPlan,complete=!!(t?.back||t?.suppliedGuide||t?.percent===100)
 if(old&&old.source===lines&&old.notes===notes&&old.count===notes.length&&old.enabled===followVocals&&old.duration===t?.duration&&old.complete===complete)return old
 const align=!!(followVocals&&notes.length&&!t?.demo&&!t?.cc)
 const {rows,shift}=align?vocalAlignment(lines,notes):{rows:lines,shift:0}
 return lastLyricPlan={source:lines,notes,count:notes.length,enabled:followVocals,align,complete,rows,shift,
  duration:t?.duration,cache:new Map(),...cuePlan(rows,notes)}
}
function timingControl(){
 const btn=document.createElement('button')
 btn.id='followVocals'
 const render=()=>{
  const shift=lyricTimeline().shift
  btn.classList.toggle('primary',followVocals)
  btn.setAttribute('aria-pressed',String(followVocals))
  btn.textContent=followVocals?L('跟随人声音符','跟隨人聲音符','歌声に合わせる','Follow vocal notes')+(shift?' · '+(shift>0?'+':'')+shift.toFixed(2)+' s':''):L('原始歌词时间','原始歌詞時間','歌詞の元の時間','Original lyric timing')
 }
 btn.onclick=()=>{followVocals=!followVocals;render()}
 $('shift').parentNode.after(btn);render()
}
