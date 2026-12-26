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
return out
})
if(process.env.ECHO_TEST_DIR){
 require('fs').mkdirSync(process.env.ECHO_TEST_DIR,{recursive:true})
 require('fs').writeFileSync(require('path').join(process.env.ECHO_TEST_DIR,'controls.json'),JSON.stringify(outputs))
}
if(process.env.ECHO_TEST_DIR)await p.screenshot({path:require('path').join(process.env.ECHO_TEST_DIR,'score-proof.png'),fullPage:true})
console.log('16 engraving controls passed')
}finally{await b.close()}
})()
