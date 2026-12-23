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
   await page.route('**/find?*',r=>r.fulfill({json:[{id:123,title:'星降之海',artist:'Test',duration:251}]}))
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
    assert(await page.evaluate(()=>document.querySelector('dialog').scrollWidth<=document.querySelector('dialog').clientWidth+1))
   }
   await pick();await page.keyboard.press('Escape')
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
