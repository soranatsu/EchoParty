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
// Display fallbacks only. Never use inferred readings to move lyric timestamps.
const knownCompounds=new Map(Object.entries({
 今日:'kyou',明日:'ashita',昨日:'kinou',世界:'sekai',未来:'mirai',時間:'jikan',言葉:'kotoba',笑顔:'egao',涙:'namida',
 呼吸:'kokyuu',約束:'yakusoku',記憶:'kioku',季節:'kisetsu',奇跡:'kiseki',心臓:'shinzou',時計:'tokei',永遠:'eien',
 一緒:'issho',何度:'nando',最後:'saigo',最初:'saisho',本当:'hontou',大切:'taisetsu',大丈夫:'daijoubu',夜空:'yozora',
 星座:'seiza',景色:'keshiki',光景:'koukei',孤独:'kodoku',希望:'kibou',音楽:'ongaku',感情:'kanjou',
 太陽:'taiyou',青空:'aozora',太鼓:'taiko',夢中:'muchuu',運命:'unmei',秘密:'himitsu',理由:'riyuu',自由:'jiyuu',
 銀河:'ginga',彼女:'kanojo',僕:'boku',君:'kimi',息:'iki',嘘:'uso',夢:'yume',愛:'ai',声:'koe',
 朝:'asa',夜:'yoru',星:'hoshi',雨:'ame',雪:'yuki',春:'haru',夏:'natsu',秋:'aki',冬:'fuyu',海:'umi',
 風:'kaze',花:'hana',道:'michi',街:'machi',肩:'kata',胸:'mune',指:'yubi',手:'te'
}))
const stems=[
 [/^吐(?:い|く|き|け|か|こ)/,'ha'],[/^白(?:い|く|さ|か|け)/,'shiro'],[/^消(?:し|す|さ|せ|そ)/,'ke'],[/^消え/,'ki'],
 [/^押(?:し|す|せ|さ|そ)/,'o'],[/^殺(?:し|す|せ|さ|そ)/,'koro'],[/^深(?:く|い|さ|め|か)/,'fuka'],[/^沈(?:ん|み|む|め|ま)/,'shizu'],
 [/^青(?:い|く|さ|か)/,'ao'],[/^赤(?:い|く|さ|か)/,'aka'],[/^黒(?:い|く|さ|か)/,'kuro'],[/^優(?:し)/,'yasa'],
 [/^泣[いくきけかこ]/,'na'],[/^笑[っいうえわお]/,'wara'],[/^歌[っいうえわお]/,'uta'],[/^見[るたてえなれよま]/,'mi'],
 [/^聞[いくきけかこ]/,'ki'],[/^抱きしめ/,'da'],[/^忘れ/,'wasu'],[/^溢れ/,'afu'],[/^触れ/,'fu'],[/^壊れ/,'kowa'],
 [/^帰[っるりれらろ]/,'kae'],[/^戻[っるりれらろ]/,'modo'],[/^進[んむみめまも]/,'susu'],[/^叫[んぶびべばぼ]/,'sake'],
 [/^走[っるりれらろ]/,'hashi'],[/^飛[んぶびべばぼ]/,'to'],[/^届[いくきけかこ]/,'todo'],[/^強[いくさか]/,'tsuyo'],
 [/^小さ/,'chii'],[/^大き/,'oo'],[/^愛[しすさ]/,'ai'],[/^変わ/,'ka'],[/^輝[いくきけかこ]/,'kagaya']
]
function displayRuby(text,reading){
 const chars=Array.from(text)
 const japanese=/[ぁ-ゖァ-ヺ]/.test(text)
 if(/^[ぁ-ゖァ-ヺー\s、。]+$/.test(reading||'')&&/[ぁ-ゖァ-ヺ]/.test(reading)){
  reading=rubyLayout(reading,'').map(p=>p.sound).join('')
 }
 if(!japanese&&/^[一-龯々]+$/.test(text)&&/^[a-zA-Z '\-]+$/.test(reading||'')){
  const sound=reading.trim().toLowerCase()
  if(sound&&sound.length<=9*chars.length)return [{i:0,width:chars.length,sound}]
 }
 const parts=rubyLayout(text,reading)
 if(!japanese)return parts
 for(const part of parts){
  if(!part.kanji||part.sound)continue
  const word=chars.slice(part.i,part.i+part.width).join('')
  const tail=chars.slice(part.i).join('')
  part.sound=knownCompounds.get(word)||(part.width===1?stems.find(([pattern])=>pattern.test(tail))?.[1]:null)
 }
 return parts
}
// Per-viewer song preference. Keep the room lyric text and timing unchanged.
let cantoneseKey='',cantoneseOn=false
function syncCantonese(){
 const key=t&&!t.demo?'echoJyut:'+(t.id||t.biliAudio||t.bv||t.lyricId||[t.title,t.artist].join('|')):''
 if(key!==cantoneseKey){
  cantoneseKey=key
  const saved=key&&localStorage.getItem(key)
  cantoneseOn=!!key&&(saved==null?/粤语|粵語|廣東話|广东话|cantonese/i.test(t.title):saved==='on')
  albumRow=null
 }
 const button=$('cantoneseSong')
 if(button){
  button.setAttribute('aria-pressed',String(cantoneseOn))
  button.textContent=L('粤语注音','粵語注音','広東語読み','Jyutping')+(cantoneseOn?' ✓':'')
 }
}
function toggleCantonese(){
 if(!cantoneseKey)return
 cantoneseOn=!cantoneseOn
 localStorage.setItem(cantoneseKey,cantoneseOn?'on':'off')
 albumRow=null
 syncCantonese()
}
function cantoneseRuby(text){
 const result=[]
 let i=0
 for(const [word,sound] of ToJyutping.getJyutpingList(text)){
  const width=Array.from(word).length
  if(sound&&/\p{Script=Han}/u.test(word))result.push({i,width,sound})
  i+=width
 }
 return result
}
function annotateRow(row,text,reading){
 if(row.id==='next'){
  const nodes=Array.from(text,ch=>{const span=document.createElement('span');span.textContent=ch;return span})
  row.replaceChildren(...nodes)
 }
 for(const ch of row.children)if(ch.hasAttribute('data-sound'))ch.removeAttribute('data-sound')
 for(const {i,sound,width} of (cantoneseOn?cantoneseRuby(text):displayRuby(text,reading))){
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
