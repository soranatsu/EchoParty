const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
Object.assign(process.env,{TESTING:'1',BIND:'127.0.0.1',PORT:'15786',TLS_PORT:'15787'})
const ready=require('./server')
;(async()=>{
 await ready
 const browser=await chromium.launch({channel:'msedge'})
 try{
 for(const width of [390,1366]){
 const page=await browser.newPage({viewport:{width,height:800}})
 page.on('pageerror',e=>console.log(e.message))
 page.setDefaultTimeout(6000)
 await page.goto('http://127.0.0.1:15786')
 await page.click('#device')
 const picker=page.locator('#lyricColor')
 assert.equal(await picker.inputValue(),'#54baff')
 await page.locator('#lyricPalette button').nth(1).click()
 assert.equal(await picker.inputValue(),'#ffda71')
 await picker.fill('#ac109e')
 assert.equal(await page.locator('#lyricPalette b').evaluate(el=>getComputedStyle(el).color),'rgb(172, 16, 158)')
 assert(await page.locator('#lyricPalette').evaluate(el=>el.scrollWidth<=el.clientWidth))
 await page.reload()
 await page.click('#device')
 assert.equal(await picker.inputValue(),'#ac109e')
 await page.locator('#lyricPalette button').first().click()
 assert.equal(await picker.inputValue(),'#54baff')
 console.log(width,'default, gold, custom, preview, persistence and reset OK')
 await page.close()
 }
 }finally{await browser.close()}
})().then(()=>process.exit(),e=>{console.error(e.stack);process.exit(1)})
