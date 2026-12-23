const assert=require('node:assert/strict'),{chromium}=require('playwright-core')
Object.assign(process.env,{TESTING:'1',PORT:'15870',TLS_PORT:'15871'})
;(async()=>{
 const b=await chromium.launch({channel:'msedge'})
 try{
 const p=await b.newPage({viewport:{width:390,height:844}})
 await p.addInitScript(()=>localStorage.lang='1')
 const url=process.argv.includes('--web')?'https://echoparty.pages.dev/':'http://127.0.0.1:'+(await require('./server')).http
 p.on('pageerror',e=>console.log(e.message.slice(0,80)))
 await p.goto(url)
 await p.waitForFunction(()=>typeof t!=='undefined'&&t?.demo)
 const data=await p.evaluate(()=>{
  const ui=[...$('lang').options].map(o=>o.text)
  const l=$('lang').value
  const text='我爱你，廣東話！'
  t={uid:'test',title:'测试（粤语版）',artist:'Test'}
  lines=[[0,text],[4,'你好']]
  $('stage').classList.remove('cinema')
  updateAlbum()
  const paint=()=>{
   $('line').replaceChildren(...Array.from(text,ch=>Object.assign(document.createElement('span'),{textContent:ch})))
   paintAlbum(0,/<[^>]+>/g,0)
   return [...$('line').children].map(el=>el.dataset.sound||'-').join(' ')
  }
  const a=paint()
  $('cantoneseSong').click()
  const off=paint()
  $('cantoneseSong').click()
  $('stage').classList.add('cinema');updateAlbum()
  return [ui,l,a,off,paint(),$('next').firstChild.dataset.sound]
 })
 console.log(data)
 assert.deepEqual(data,[['简体中文','日本語','English'],'0','ngo5 oi3 nei5 - gwong2 dung1 waa2 -','- - - - - - - -','ngo5 oi3 nei5 - gwong2 dung1 waa2 -','nei5'])
 }finally{await b.close()}
})().then(()=>process.exit()).catch(e=>{console.error(e.message);process.exit(1)})
