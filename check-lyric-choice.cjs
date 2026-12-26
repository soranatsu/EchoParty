const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15746',TLS_PORT:'15747'})
const ready=require('./server')
;(async()=>{
 await ready
 const browser=await chromium.launch({channel:'msedge'})
 try{
  for(const width of [390,1366]){
   const page=await browser.newPage({viewport:{width,height:800}})
   page.setDefaultTimeout(6500)
   let captions=0,audio=0
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   await page.route('**/watch-info/**',r=>r.fulfill({json:{title:'角色MV「星降之海」',duration:251,author:'Test'}}))
   await page.route('**/find?*',async r=>{
    const term=new URL(r.request().url()).searchParams.get('q')
    if(term==='offline')return r.fulfill({status:503})
    if(term==='slow')await new Promise(resolve=>setTimeout(resolve,420))
    return r.fulfill({json:[
     {id:124,title:'星降之海',artist:'Other',duration:251},
     {id:125,title:'星降之海 (Live)',artist:'Test',duration:251},
     {id:123,title:'星降之海',artist:'Test',duration:253},
     {id:126,title:'星降之海',artist:'Test',duration:431}]})
   })
   await page.route('**/lyrics/**',r=>r.fulfill({json:{lrc:'[00:05:10]Test line'}}))
   await page.route('**/watch-captions/**',r=>{captions++;return r.fulfill({json:{}})})
   await page.route('**/bili-audio/**',r=>{audio++;return r.fulfill({status:404})})
   await page.goto('http://127.0.0.1:15746')
   await page.waitForFunction(()=>t?.demo)
   const pick=async()=>{
    await page.click(width<500?'#quickAdd':'#add');await page.fill('#q','BV1JHLUz4EUy');await page.click('#bsearch')
    await page.click('.songVideo .primary');await page.waitForSelector('#matches button')
    assert.equal(await page.inputValue('#matchTitle'),'星降之海')
    assert(await page.isDisabled('#confirmLyrics'))
    assert.equal(await page.getAttribute('#matches button:first-child','data-lyric-id'),'123')
    assert.equal(await page.textContent('#matches button:first-child .pickTime small'),'+2 s')
    assert.equal(await page.textContent('[data-lyric-id="125"] .pickTime small'),'版本可能不同')
    assert(await page.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1))
   }
   await pick()
   await page.fill('#matchTitle','slow');await page.press('#matchTitle','Enter')
   await page.fill('#matchTitle','offline');await page.press('#matchTitle','Enter')
   await page.waitForFunction(()=>document.querySelector('#matches').textContent.includes('暂时无法搜索'))
   await page.waitForTimeout(480)
   assert.equal(await page.locator('#matches button').count(),0)
   await page.keyboard.press('Escape')
   await pick();await page.click('#matches button');await page.waitForSelector('#confirmLyrics:enabled')
   assert(await page.evaluate(()=>a.lineup.length===1&&pending.size===0))
   assert.equal(audio,0)
   await page.click('#confirmLyrics');await page.waitForFunction(()=>a.queue[1]?.lyricId===123)
   await pick();await page.click('#plain');await page.waitForFunction(()=>a.queue[2]?.skipLyrics)
   assert(await page.evaluate(()=>a.lineup.length===3&&!a.queue[2].lrc&&!a.queue[2].autoWords))
   assert.equal(captions,0);assert.equal(audio,2)
   assert.deepEqual(errors,[])
   console.log(width,'cancel, preview, confirm, skip, audio, layout OK')
   await page.close()
  }
 }finally{await browser.close()}
})().then(()=>process.exit(),e=>{console.error(e);process.exit(1)})
