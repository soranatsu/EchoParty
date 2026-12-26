const {chromium}=require('playwright-core')
;(async()=>{
const b=await chromium.launch({channel:'chrome'}),p=await b.newPage({viewport:{width:900,height:1120}})
try{
await p.setContent('<div id="score"></div>')
for(const file of ['vexflow-bravura','notation'])await p.addScriptTag({path:'public/'+file+'.js'})
const outputs=await p.evaluate(()=>{
 const out={}
 const harmony=[[0,.75,'Bbmaj7/D'],[.75,1.5,'F#sus2'],[1.5,2,'C<bad>']]
 const {measures,render}=window.EchoNotation
 const samples=[
 ['guitar','treble',12,[[0,.5,52,3,2],[0,.5,55,2,0],[0,.5,59,1,0],[0,.5,64,0,0]]],
 ['bass','bass',12,[[0,.75,28,3,0]]],
 ['piano','grand',0,[[0,1,48],[0,1,60],[0,1,64],[0,1,67]]],
 ['drums','percussion',0,[[0,.1,42],[0,.1,36],[.25,.1,42],[.5,.1,38]]]]
 for(const meter of [[4,4],[7,8],[5,4],[15,16]]){
 const [num,den]=meter
 const bar=measures({},[{start:0,num,den,bpm:120,accents:[0]}],10,120,true)[0]
 for(const [k,clef,shift,rows] of samples){
 const e=document.createElement('div')
 document.body.append(e)
 out[k+num]=window.EchoNotation.xml([bar],rows,{clef,shift},k,k==="bass"?[43,38,33,28]:k==="guitar"?[64,59,55,50,45,40]:null,harmony)
 const a=render(e,bar,rows,{clef,shift},k,860,1,harmony)
 const symbols=[...e.querySelectorAll('.chordSymbol')].map(n=>n.textContent)
 if(symbols.join(',')!=='Bbmaj7/D,F#sus2')throw Error('symbol placement '+k+num)
 const doc=new DOMParser().parseFromString(out[k+num],'application/xml')
 if(doc.querySelector('parsererror')||doc.querySelectorAll('harmony').length!==2||
   doc.querySelector('harmony offset')?.textContent!=='6'||doc.querySelector('bass-step')?.textContent!=='D'||
   doc.querySelector('root-alter')?.textContent!=='-1')throw Error('XML harmony '+k+num)
 if(!e.querySelector('svg')||a.some(r=>r.some(x=>!Number.isFinite(x))))throw Error(k)
 if(num!==4)e.remove()
 }
 }
// A held tone spans a moving voice and a bar line. Sixteenth-note drum
// transients, on the other hand, must not generate new attacks or ties.
const bars=measures({},[],4,120,false)
function verify(rows,profile,key,tune){
 const data=window.EchoNotation.xml(bars,rows,profile,key,tune)
 const dom=new DOMParser().parseFromString(data,'application/xml')
 if(dom.querySelector('parsererror'))throw Error('bad XML')
 for(const b of dom.querySelectorAll('measure')){
  const ticks=[...b.querySelectorAll('note')].filter(n=>!n.querySelector('chord')).reduce((n,x)=>n+Number(x.querySelector('duration').textContent),0)
  if(ticks!==(tune||profile.clef==='grand'?32:16))throw Error('unbalanced measure '+ticks)
 }
 const el=document.createElement('div');document.body.append(el)
 for(const [n,b] of bars.entries())render(el,b,rows,profile,key,690,n+1)
 if(el.querySelectorAll('svg').length!==2||el.innerHTML.includes('NaN'))throw Error('bad tie geometry')
 el.remove()
 return dom
}
const tied=verify([[0,.75,48],[0,2.5,64],[0,.5,67],[.5,.5,69],[2,.5,71]],{clef:'grand',shift:0},'piano')
const pairs=[...tied.querySelectorAll('tie')].map(t=>t.parentNode.querySelector('step').textContent)
if(pairs.length<4||pairs.some(s=>s!=='E'))throw Error('per-note ties '+pairs)
if(!tied.querySelector('note dot'))throw Error('missing dotted duration')
const drums=verify([[0,.08,36],[0,.04,42],[.25,.05,42],[.5,.04,38]],{clef:'percussion',shift:0},'drums')
if(drums.querySelectorAll('unpitched').length!==4||drums.querySelector('tie')||drums.querySelectorAll('rest').length!==2)throw Error('drum articulation')
const cut=verify([[0,2.8,64,0,0],[1.5,.5,65,0,1]],{clef:'treble',shift:12,strings:7},'guitar',[64,59,55,50,45,40,35])
if(cut.querySelector('measure[number="2"] pitch'))throw Error('damped note restarted')
const bass=verify([[1,1.25,23,4,0]],{clef:'bass',shift:12,strings:5},'bass',[43,38,33,28,23])
if(bass.querySelectorAll('tie[type="stop"]').length!==2)throw Error('bass TAB tie')
return out
})
if(process.env.ECHO_TEST_DIR){
 require('fs').mkdirSync(process.env.ECHO_TEST_DIR,{recursive:true})
 require('fs').writeFileSync(require('path').join(process.env.ECHO_TEST_DIR,'controls.json'),JSON.stringify(outputs))
}
if(process.env.ECHO_TEST_DIR)await p.screenshot({path:require('path').join(process.env.ECHO_TEST_DIR,'score-proof.png'),fullPage:true})
console.log('16 engraving controls + 4 sustain, TAB and rhythm controls passed')
}finally{await b.close()}
})()
