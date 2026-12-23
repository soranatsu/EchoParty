// Match the supplied romanization against kana anchors. Keep punctuation out of the timing indices.
const kanaMap=new Map()
for(const group of [
 'あいうえお a i u e o','かきくけこ ka ki ku ke ko','さしすせそ sa shi su se so','たちつてと ta chi tsu te to',
 'なにぬねの na ni nu ne no','はひふへほ ha hi fu he ho','まみむめも ma mi mu me mo','らりるれろ ra ri ru re ro',
 'やゆよわをん ya yu yo wa wo n','がぎぐげご ga gi gu ge go','ざじずぜぞ za ji zu ze zo',
 'だぢづでど da ji zu de do','ばびぶべぼ ba bi bu be bo','ぱぴぷぺぽ pa pi pu pe po','ぁぃぅぇぉゔ a i u e o vu'
]){
 const [chars,...sounds]=group.split(' ')
 Array.from(chars).forEach((ch,i)=>kanaMap.set(ch,sounds[i]))
}
function rubyLayout(text,reading){
 const chars=Array.from(text),parts=[]
 if(!/[\u3041-\u30ff]/.test(text)||chars.length>160)return []
 for(let i=0;i<chars.length;i++){
  const c=chars[i].replace(/[ァ-ヶ]/g,k=>String.fromCharCode(k.charCodeAt(0)-96))
  const prev=parts.at(-1)
  if(/[ゃゅょ]/.test(c)&&prev?.sound?.endsWith('i')){
   prev.sound=prev.sound.slice(0,-1)+(/^(shi|chi|ji)$/.test(prev.sound)?'':'y')+({ゃ:'a',ゅ:'u',ょ:'o'})[c]
   prev.width++;continue
  }
  if(/[\u3400-\u9fff々]/.test(c)){
   if(prev?.kanji&&prev.i+prev.width===i)prev.width++
   else parts.push({i,kanji:true,width:1})
  }else if(kanaMap.has(c)||c==='っ'||c==='ー')parts.push({i,width:1,sound:kanaMap.get(c)||c})
 }
 for(const [i,v] of parts.entries()){
  if(v.sound==='っ')v.sound=parts[i+1]?.sound==='chi'?'t':parts[i+1]?.sound?.[0]||''
  if(v.sound==='ー')v.sound=parts[i-1]?.sound?.slice(-1)||''
 }
 const source=String(reading||'').toLowerCase().normalize('NFD').replace(/[^a-z]/g,'').slice(0,520)
 if(!source)return parts
 const cache=new Map()
 function match(i,j){
  if(i===parts.length)return j===source.length?{cost:0}:null
  const key=i*1024+j
  if(cache.has(key))return cache.get(key)
  const v=parts[i]
  let best=null
  const trySound=(sound,extra)=>{
   if(!source.startsWith(sound,j))return
   const rest=match(i+1,j+sound.length)
   if(rest&&(!best||rest.cost+extra<best.cost))best={sound,cost:rest.cost+extra,next:rest}
  }
  if(v.kanji){
   for(let n=1;n<=Math.min(9*v.width,source.length-j);n++){
    const word=source.slice(j,j+n)
    trySound(word,Math.abs(n-3*v.width)*.04+(/[aeioun]$/.test(word)?0:.5))
   }
  }else{
   trySound(v.sound,0)
   const variant={wo:'o',ha:'wa',he:'e',shi:'si',chi:'ti',tsu:'tu',ji:'zi',fu:'hu',o:'wo',wa:'ha'}[v.sound]
   if(variant)trySound(variant,.05)
   if(v.sound==='t')trySound('c',.1)
   if(v.sound.length===1)trySound('',1)
  }
  cache.set(key,best)
  return best
 }
 let result=match(0,0)
 if(result)for(const part of parts){part.sound=result.sound;result=result.next}
 return parts
}
function annotateRow(row,text,reading){
 if(row.id==='next'){
  const nodes=Array.from(text,ch=>{const span=document.createElement('span');span.textContent=ch;return span})
  row.replaceChildren(...nodes)
 }
 for(const ch of row.children)if(ch.hasAttribute('data-sound'))ch.removeAttribute('data-sound')
 for(const {i,sound,width} of rubyLayout(text,reading)){
  const ch=row.children[i]
  if(!ch||!sound)continue
  ch.dataset.sound=sound
  ch.style.setProperty('--group',width)
  ch.style.setProperty('--rubySize',Math.min(.39,1.65*width/sound.length)+'em')
 }
 row.classList.toggle('withKana',!!row.querySelector('[data-sound]'))
 row.scrollLeft=0
}
function followPhrase(row,progress){
 const max=row.scrollWidth-row.clientWidth
 if(max<1)return
 const x=Math.min(max,Math.max(0,progress*row.scrollWidth-row.clientWidth*.55))
 if(Math.abs(row.scrollLeft-x)>1)row.scrollLeft=x
}
