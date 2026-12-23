// The guide is a pitch ruler. Only reference notes can choose its vertical range.
let autoTune=null,guideShift=0
const guideKey=()=>(t?.key||0)+guideShift
// Keep the raw detector output intact. Apply the same monophonic guide to
// drawing, syllable alignment and scoring. Never alter a supplied score.
const cleanedGuides=new WeakMap()
function cleanGuide(raw){
 if(!raw?.length)return raw
 if(cleanedGuides.has(raw))return cleanedGuides.get(raw)
 const end=n=>n[0]+n[1],near=(l,r)=>l&&r&&r[0]-end(l)<=.055001
 const result=[]
 for(let i=0;i<raw.length;i++){
  const n=raw[i],prev=result.at(-1),next=raw[i+1]
  const left=near(prev,n),right=near(n,next)
  const dl=left?Math.abs(prev[2]-n[2]):Infinity
  const dr=right?Math.abs(next[2]-n[2]):Infinity
  if(n[1]<.105){
   // A fast run between two different notes may be intentional.
   const step=left&&right&&(prev[2]-n[2])*(next[2]-n[2])<0
   if(!step&&left&&right&&prev[2]===next[2]&&(dl<=1||dl>=8)&&prev[1]>=.115&&next[1]>=.115){
    prev[1]=end(next)-prev[0];i++;continue
   }
   if(!step&&dl===1&&prev[1]>=.14&&dr>1){prev[1]=end(n)-prev[0];continue}
   if(!step&&dr===1&&next[1]>=.14&&dl>1){result.push([n[0],end(next)-n[0],next[2]]);i++;continue}
   if(dl>=8&&dr>=8&&n[1]<.095)continue
  }
  if(left&&dl===0&&(n[0]-end(prev)<.025||Math.min(prev[1],n[1])<.12)){
   prev[1]=Math.max(end(n),end(prev))-prev[0]
  }else result.push(n.slice())
 }
 const guide=result.length?result:raw
 cleanedGuides.set(raw,guide);cleanedGuides.set(guide,guide)
 return guide
}
const pitchPlans=new WeakMap()
function planPitch(notes){
 const stable=notes.filter(n=>n[1]>=.12)
 const melody=stable.length?stable:notes
 const values=melody.map(n=>n[2])
 const a=Math.min(...values),b=Math.max(...values)
 const span=Math.max(12,Math.min(24,Math.ceil(b-a+4)))
 if(b-a<=22)return {span,segments:[{time:0,center:(a+b)/2}]}
 // In wider songs keep one register until a sustained phrase no longer fits.
 // Ignore brief outliers and pan only over a preceding rest.
 const segments=[]
 for(let i=0;i<melody.length;i++){
  const [start,len,note]=melody[i],prev=segments.at(-1)
  if(prev&&Math.abs(note-prev.center)<=11)continue
  if(prev&&len<.32&&!melody.slice(i+1,i+4).some(([on,,n])=>on-start<1.3&&Math.abs(n-prev.center)>11))continue
  let low=note,high=note
  for(let j=i+1;j<melody.length&&melody[j][0]-start<9;j++){
   const n=melody[j][2]
   if(Math.max(n,high)-Math.min(n,low)>22)break
   low=Math.min(n,low);high=Math.max(n,high)
  }
  const rest=i?Math.max(0,start-melody[i-1][0]-melody[i-1][1]):0
  segments.push({time:i?start:0,center:(low+high)/2,pan:rest>.3?Math.min(rest,.9):0})
 }
 return {span,segments}
}
function visiblePitchBounds(range,key,notes=[],at=0){
 if(!notes.length){
  const center=(range[0]+range[1])/2+key,half=Math.min(12,Math.max(6,(range[1]-range[0])/2))
  return [center-half,center+half]
 }
 if(!pitchPlans.has(notes))pitchPlans.set(notes,planPitch(notes))
 const {span,segments}=pitchPlans.get(notes)
 let left=0,right=segments.length
 while(left+1<right){const mid=(left+right)>>1;if(segments[mid].time<=at)left=mid;else right=mid}
 let center=segments[left].center+key
 const next=segments[left+1]
 if(next?.pan&&at>next.time-next.pan){
  const u=1-(next.time-at)/next.pan
  center+=(next.center-segments[left].center)*u*u*(3-2*u)
 }
 return [center-span/2,center+span/2]
}
function noteIndex(notes,at){
 let left=0,right=notes.length
 while(left<right){const m=(left+right)>>1;if(notes[m][0]<=at)left=m+1;else right=m}
 for(let i=left-1;i>=Math.max(0,left-4);i--)if(at<notes[i][0]+notes[i][1])return i
 return -1
}
function lowerKeyFor(rows,key,minimum=-12){
 const groups=new Map()
 for(const f of rows){
  if(!f.hz||f.ref==null||f.key!==key||f.confidence<.86||f.elapsed<.065||f.remaining<.035)continue
  if(!groups.has(f.note))groups.set(f.note,[])
  groups.get(f.note).push(f)
 }
 const valid=[]
 for(const group of groups.values()){
  if(group.length<4)continue
  const errors=group.map(f=>f.midi-f.ref)
  if(quant(errors,.8)-quant(errors,.2)>1.5)continue
  valid.push({ref:group[0].ref,err:quant(errors),duration:group.at(-1).second-group[0].second})
 }
 if(valid.length<4||valid.reduce((sum,x)=>sum+x.duration,0)<1.45)return null
 const middle=quant(valid.map(n=>n.err))
 if(middle>-1.65||middle< -12.6)return null
 const match=valid.filter(n=>Math.abs(n.err-middle)<1)
 if(match.length<Math.max(4,.75*valid.length)||new Set(match.map(n=>Math.round(n.ref))).size<3)return null
 const next=Math.max(minimum,key+Math.round(middle))
 return next<key?next:null
}
function paintAuto(){
 const b=$('autoKey')
 if(!b)return
 const status=$('keyStatus')
 b.disabled=!t||guideShift<=-12
 b.setAttribute('aria-pressed',String(!!autoTune))
 let text=''
 if(autoTune){
  text=!t?.notes?.length?L('等待参考人声旋律','等候旋律','ガイド待ち','Waiting for a guide'):!stream?L('请开麦，唱一小段','開咪唱一段','マイクをオンに','Enable mic and sing'):autoTune.next!=null?L('下句标准','下句標準','次のガイド','Next guide')+' '+keyName(autoTune.next):L('聆听中 · 只调整你的标准','聆聽中 · 只改你嘅標準','ガイドのみ調整中','Listening · personal guide only')
 }else if(guideShift)text=L('仅调整我的音符和评分','只改我嘅音符同評分','ガイドと採点のみ','Only my guide and scoring')
 if(t?.key)text+=(text?' · ':'')+L('歌曲移调','歌曲移調','原曲キー','Music key')+' '+keyName(t.key)
 status.textContent=text;status.hidden=!text
}
function resetAuto(){autoTune=null;paintAuto()}
function setGuideShift(value){
 if(!t||!Number.isInteger(value)||Math.abs(value)>12)return
 guideShift=value;autoTune=null
 renderKey()
}
function autoSelect(){
 if(!t)return
 if(autoTune)return resetAuto()
 autoTune={uid:t.uid,key:guideKey(),samples:[],last:-1,at:-1,next:null,quiet:0}
 paintAuto()
}
function trackAuto(f){
 const job=autoTune
 if(!job||!playing)return
 if(job.uid!==t.uid||job.key!==f.key){resetAuto();return}
 if(f.second<job.last-.1||job.last>=0&&f.second-job.last>.4){job.samples=[];job.next=null;job.at=-1;job.quiet=0}
 job.last=f.second
 f.scoreIndex=stats.length
 job.samples.push(f)
 while(job.samples[0]?.second<f.second-10||job.samples.length>450)job.samples.shift()
 if(job.next==null&&f.second-job.at>.28){
  job.at=f.second
  const song=t.key||0,next=lowerKeyFor(job.samples,job.key,song-12)
  if(next!=null){job.next=next-song;job.detected=f.second;paintAuto()}
 }
 if(job.next==null)return
 job.quiet=f.hz?0:job.quiet+1
 const breakHere=job.quiet>=4&&f.ref==null
 const lineStart=lyricTimeline().rows.some(([begin])=>begin>job.detected+.15&&f.second>=begin-.08&&f.second<begin+.04)
 if(!breakHere&&!lineStart&&f.second-job.detected<5)return
 // Re-grade only this calibration window, preserving prior phrases and measured pitch.
 const shift=job.next-guideShift
 for(let i=job.samples[0].scoreIndex;i<stats.length;i++){
  if(stats[i]!=null)stats[i]-=shift
 }
 for(const sample of job.samples){
  sample.key+=shift
  if(sample.ref!=null)sample.ref+=shift
 }
 setGuideShift(job.next)
 toast(L('演唱标准','演唱標準','ガイド','My guide')+' '+keyName(job.next)+L(' · 歌曲未变调',' · 歌曲無變調',' · 曲は変更なし',' · Music unchanged'))
}
// Match the exact transposed guide. Octave changes are explicit personal shifts.
function observeSinging(samples,hz,confidence,rate,second){
 const f=measureVoice(samples,hz,rate,second)
 f.confidence=confidence;f.key=guideKey();f.midi=hz?69+12*Math.log2(hz/440):null
 const notes=t.notes||[],index=noteIndex(notes,second)
 if(index>=0){
  const [on,duration,note]=notes[index]
  Object.assign(f,{note:index,ref:note+f.key,elapsed:second-on,remaining:on+duration-second})
 }
 features.push(f)
 if(autoTune)trackAuto(f)
 if(mine()&&f.ref!=null)stats.push(f.midi==null?null:f.midi-f.ref)
}

// Compare one continuous pass at a time. A seek or key change separates passes.
function techniqueReview(rows,lyrics=[]){
 const voiced=f=>f.hz>0&&Number.isFinite(f.midi)&&f.confidence>=.80
 const groups=[]
 let prev,group,pass=0
 for(const f of rows){
  if(prev&&(f.second<prev.second-.02||f.second-prev.second>.16||f.key!==prev.key))pass++
  prev=f
  if(f.ref==null){group=null;continue}
  if(!group||group.pass!==pass||group.id!==f.note){
   group={id:f.note,pass,ref:f.ref,on:f.second-f.elapsed,dur:f.elapsed+f.remaining,frames:[]}
   groups.push(group)
  }
  group.frames.push(f)
 }
 const observations=[],attacks=[],sustains=[],offsets=[]
 const median=frames=>quant(frames.map(f=>f.midi))
 const rounded=(v,digits=0)=>+v.toFixed(digits)
 function mark(kind,g,amount,at=g.on){
  const lyric=lyrics.findLast(x=>x[0]<=at+.05)
  const words=lyric&&at-lyric[0]<14?lyric[1].replace(/<[^>]*>/g,'').slice(0,45):''
  observations.push({kind,amount,at:rounded(at,2),words})
 }
 let last
 for(const g of groups){
  const all=g.frames,v=all.filter(voiced)
  if(g.dur<.24||v.length<4||all[0].elapsed>.12||all.at(-1).remaining>.13)continue
  let gap=false
  for(let i=1;i<v.length;i++){
   const dt=v[i].second-v[i-1].second
   if(dt>.29&&dt<1.5&&i>=3&&v.length-i>=3){
    mark('break',g,rounded(dt,2),v[i-1].second);gap=true;break
   }
  }
  if(v[0].elapsed>.19&&v[0].elapsed<.65&&g.dur>.5)mark('late',g,rounded(v[0].elapsed*1000))
  if(v.length<.55*all.length||gap)continue
  const head=v.filter(f=>f.elapsed<.21),core=v.filter(f=>f.elapsed>=g.dur*.27&&f.remaining>=g.dur*.22)
  if(core.length<3)continue
  const middle=median(core),ref=g.ref
  const centerError=rounded(100*(middle-ref))
  offsets.push(centerError)
  if(head.length>=3&&g.dur>=.36){
   const e=rounded(100*(median(head)-ref));attacks.push(Math.abs(e))
   if(Math.abs(e)>45&&Math.abs(e)<350&&Math.abs(centerError)+20<Math.abs(e))mark('attack',g,e)
  }
  if(last&&last.pass===g.pass&&g.on-last.end>=-.06&&g.on-last.end<.35&&Math.abs(g.ref-last.ref)>=4&&Math.abs(last.err)<45&&Math.abs(centerError)>55&&Math.abs(centerError)<350)mark('leap',g,centerError)
  last={pass:g.pass,end:g.on+g.dur,ref:g.ref,err:centerError}
  if(g.dur<.78||core.length<6)continue
  const tail=v.filter(f=>f.remaining>.035&&f.remaining<g.dur*.24)
  if(tail.length<3)continue
  const drift=rounded((median(tail)-middle)*100),db=rounded(quant(tail.map(f=>f.db))-quant(core.map(f=>f.db)),1)
  sustains.push(Math.abs(drift))
  if(Math.abs(drift)>38&&Math.abs(drift)<350)mark('drift',g,drift,g.on+g.dur*.76)
  else if(db< -7)mark('fade',g,db,g.on+g.dur*.76)
  else if(Math.abs(drift)<20&&Math.abs(centerError)<30&&Math.abs(db)<4&&head.length>=3&&Math.abs(median(head)-ref)<.35)mark('steady',g,drift)
 }
 const cards=[]
 for(const kind of ['drift','attack','leap','break','late','fade','steady']){
  const candidates=observations.filter(x=>x.kind===kind).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount))
  if(candidates.length)cards.push(candidates[0])
 }
 if(!cards.length&&offsets.length>=4){
  const offset=quant(offsets)
  if(Math.abs(offset)>40&&offsets.filter(n=>n*Math.sign(offset)>30).length>=.7*offsets.length)
   cards.push({kind:'bias',amount:offset})
 }
 return {matched:offsets.length,attacks:attacks.length,attack:attacks.length?quant(attacks):null,holds:sustains.length,drift:sustains.length?quant(sustains):null,cards}
}
function techniqueReport(report){
 if(!report)return ''
 const cents=n=>(n>0?'+':'')+n+' ¢'
 const label=L('演唱技巧复盘','演唱技巧重溫','歌唱テクニック','Technique review')
 let out='<div class="techReview"><h3>'+label+'</h3>'
 const metric=(label,value,count)=>'<div><small>'+label+' · '+count+L(' 音',' 音',' 音',' notes')+'</small><strong>'+(value==null?'—':value+' ¢')+'</strong></div>'
 out+='<div class="techStats">'+metric(L('起音偏差中位数','起音偏差中位數','出だしのずれ','Median attack error'),report.attack,report.attacks)+metric(L('长音尾部变化中位数','長音尾部變化中位數','ロングトーンの変化','Median tail drift'),report.drift,report.holds)+'</div>'
 const drills={
  drift:[L('长音收尾','長音收尾','ロングトーンの語尾','Sustained ending'),L('先用「呜」唱四拍，前两拍保持不变，后两拍只收小音量，观察音高线能否保持水平。','用「嗚」唱四拍，尾兩拍收細音量，保持音高。','「ウ」で4拍。後半は音量だけ下げ、音程を保ちます。','Sing “oo” for four beats. Taper only the volume over the last two and keep the pitch level.')],
  attack:[L('起音后才靠近目标音','起音後先接近目標','出だしの音程','Pitch at the attack'),L('先轻哼目标音，再用同一高度唱第一个元音。练三次，比较起音和音符中段的高度。','先哼目標音，再用同一音高唱元音，重複三次。','目標音をハミングし、同じ高さで母音を3回歌います。','Hum the target first. Start the vowel at that pitch three times and compare the attack with the middle.')],
  leap:[L('跳进落点','跳音落點','跳躍の着地','Landing after a leap'),L('把跳进前后的两个音单独拿出来，用「呜」慢唱三组。第二个音落稳后再加回歌词。','用「嗚」慢唱前後兩音三次，再加歌詞。','前後の2音を「ウ」で3回ゆっくり練習し、歌詞を戻します。','Isolate these two notes. Sing the pair slowly on “oo” three times, then restore the words.')],
  break:[L('长音内未检测到稳定人声','長音中斷','ロングトーンの途切れ','Gap inside a sustained note'),L('核对这里是否有辅音或换气。若要连唱，在前一处休止换气，先用一个元音唱完整段，再加回咬字。','如要連唱，試喺之前休止位換氣，先唱元音再加字。','子音か息継ぎかを確認。直前で息を取り、まず母音だけでつなぎます。','Check for a consonant or breath. For legato, breathe at the previous rest and connect the vowels before adding words.')],
  late:[L('稳定音出现较晚','穩定音較遲','安定音の開始','Late stable pitch'),L('先对拍念词，再把元音放在拍点上。若每句都慢相同时间，先检查耳机和音频延迟。','先跟拍讀詞，元音對正拍點。每句都遲就檢查延遲。','リズム読みの後、拍に母音を合わせます。一定の遅れなら機器の遅延も確認。','Speak along to the beat and land the vowel on it. Check audio latency if every phrase is equally late.')],
  fade:[L('尾音明显收弱','尾音收弱','語尾の音量','Fading tail'),L('如果这是刻意的渐弱，可以保留。想让尾字更清楚，先按相同响度延长一个元音，最后半拍再收。','漸弱可以保留。想清楚啲，最後半拍先收聲。','意図した減衰ならそのまま。母音を保ち最後の半拍で弱めます。','Keep an intentional fade. For a clearer ending, sustain the vowel until the last half beat, then taper.')],
  steady:[L('这一处长音很稳','呢段長音穩定','安定したロングトーン','Steady sustain'),L('把这一处当作参照，用相同元音练邻近的长音，再尝试渐强、渐弱而不改变音高。','用同一元音練附近長音，再試漸強漸弱。','この母音で次の長音を練習し、音程を保って強弱を変えます。','Use this vowel for the next long note. Try a swell and taper without changing pitch.')],
  bias:[L('持续音偏差','持續音偏差','音程の傾向','Sustained pitch bias'),L('先听原唱的第一个音，暂停后轻哼并对照音高，再用原词复唱。','聽第一個音，再輕哼對音。','最初の音を聴き、ハミングしてから歌詞で歌います。','Listen to the opening note, match it with a hum, then sing the phrase with words.')]
 }
 for(const card of report.cards){
  const n=card.amount,unit={late:' ms',fade:' dB',break:' s'}[card.kind]
  const [headline,exercise]=drills[card.kind]
   const second=Math.max(0,Math.round(card.at*10)/10)
  const at=card.at==null?'':time(second)+'.'+Math.round(second*10)%10+' · '
  const direction=unit||card.kind==='steady'?'':card.kind==='drift'?(n>0?L('上扬','上揚','上昇','Rose'):L('下滑','下滑','下降','Fell')):(n>0?L('偏高','偏高','高め','Sharp'):L('偏低','偏低','低め','Flat'))
  out+='<article><div><b>'+at+headline+'</b><strong>'+(direction?direction+' ':'')+(unit?n+unit:cents(n))+'</strong></div>'+(card.words?'<small>「'+esc(card.words)+'」</small>':'')+'<p>'+exercise+'</p></article>'
 }
 if(!report.cards.length)out+='<p>'+(report.matched>=4?L('这一段没有明显重复的技巧问题。','未見明顯重複問題。','繰り返す傾向は見つかりません。','No clear recurring issue in this section.'):L('对齐的参考音不足，暂不判断起音和长音。请用带人声参考的版本唱一段。','參考音不足，請用有人聲旋律嘅版本。','ガイド音が不足しています。','Too few matched notes. Try a version with a vocal guide.'))+'</p>'
 return out+'<small>'+L('¢ 为音分，100 ¢ 等于一个半音。正值偏高，负值偏低。长音比较尾部和中段。参考旋律、滑音和设备延迟都会影响估计。','100 ¢ 為半音。長音比較尾部同中段，滑音同延遲會影響結果。','100 ¢ は半音。語尾は音の中盤と比較。ガイドや遅延の影響があります。','100 cents = one semitone. Tail drift compares the ending with the middle. Slides, guide errors and delay can affect these estimates.')+'</small></div>'
}
