const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({channel:'chrome'})
 try{
  const p=await b.newPage(),base='https://echoparty.pages.dev/',errors=[]
  p.setDefaultTimeout(10000)
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(base)
  await p.waitForFunction(()=>typeof t!=='undefined'&&t?.demo&&a.owner===me)
  for(const [width,height] of [[1280,768],[390,844],[320,620],[820,500]]){
   await p.setViewportSize({width,height})
   assert(await p.isVisible('#invite')&&await p.isVisible('#online'))
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  }
  const n=await p.evaluate(()=>a.number)
  const g=await b.newPage()
  await g.goto(base+'?room='+n)
  await g.waitForFunction(()=>typeof a!=='undefined'&&a?.people.length===2&&a.owner!==me)
  await p.close()
  await g.waitForFunction(()=>document.body.innerText.includes('房间已关闭'))
  assert.deepEqual(errors,[])
  console.log('Responsive host controls, invitation deep link and close verified')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
