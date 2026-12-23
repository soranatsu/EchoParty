const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')

;(async()=>{
 const browsers=await Promise.all(['chrome','msedge'].map(channel=>chromium.launch({channel})))
 const [host,guest]=await Promise.all(browsers.map((browser,i)=>browser.newPage(i?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{})))
 try{
  for(const page of [host,guest])page.setDefaultTimeout(15000)
  await host.goto('https://echoparty.pages.dev/')
  await host.waitForFunction(()=>typeof a!=='undefined'&&a?.number)
  const number=await host.evaluate(()=>a.number)
  await guest.goto('https://echoparty.pages.dev/?room='+number)
  await host.waitForFunction(()=>a.people.length===2)
  await host.click('#toWatch')
  async function watch(page){
   const frame=await(await page.waitForSelector('#hallView')).contentFrame()
   await frame.waitForFunction(()=>typeof a!=='undefined'&&a?.mode==='watch')
   return frame
  }
  const [h,g]=await Promise.all([watch(host),watch(guest)])
  await h.evaluate(()=>openBili())
  await h.fill('#bv','https://www.bilibili.com/video/BV1JHLUz4EUy/')
  await h.press('#bv','Enter')
  async function expectTransport(play,at){
   return Promise.all([h,g].map(async frame=>{
    await frame.waitForFunction(([play,at])=>{
     const player=document.querySelector('#biliPlayer')
     if(!player||playing!==play)return false
     const url=new URL(player.src)
     return url.searchParams.get('bvid')==='BV1JHLUz4EUy'&&url.searchParams.get('autoplay')===String(+play)&&Math.abs(Number(url.searchParams.get('t'))-at)<1.5
    },[play,at])
    return frame.evaluate(()=>({time:pos(),revision:a.revision,requested:+new URL(document.querySelector('#biliPlayer').src).searchParams.get('t')}))
   }))
  }
  const initial=await expectTransport(false,0)
  assert.equal(initial[0].revision,initial[1].revision)
  await h.click('#play')
  const play=await expectTransport(true,0)
  assert.equal(play[0].revision,play[1].revision)
  await h.click('#play')
  const pause=await expectTransport(false,play[0].time)
  assert.equal(pause[0].revision,pause[1].revision)
  await Promise.all([h,g].map(async frame=>{
   const embed=await(await frame.waitForSelector('#biliPlayer')).contentFrame()
   await embed.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(video=>video.paused),null,{timeout:10000})
  }))
  console.log('Both embedded video elements paused')
  await h.locator('#seek').evaluate(slider=>{
   slider.value='45'
   slider.dispatchEvent(new Event('input',{bubbles:true}))
   slider.dispatchEvent(new Event('change',{bubbles:true}))
  })
  const seek=await expectTransport(false,45)
  assert.equal(seek[0].revision,seek[1].revision)
  assert.equal(seek[0].requested,45)
  assert.equal(seek[1].requested,45)
  await h.click('#status')
  await h.waitForSelector('#networkReadings')
  assert.match(await h.locator('#networkReadings').textContent(),/未提供实时进度回报/)
  await h.click('#realign')
  const afterResync=await expectTransport(false,45)
  assert.equal(afterResync[0].revision,seek[0].revision)
  assert.equal(afterResync[1].revision,seek[1].revision)
  await h.page().keyboard.press('Escape')
  console.log('Device resync preserved shared pause and room revision')
  await h.click('#play')
  const resumed=await expectTransport(true,45)
  assert.equal(resumed[0].revision,resumed[1].revision)
  const media=await Promise.all([h,g].map(async frame=>{
   const embed=await(await frame.waitForSelector('#biliPlayer')).contentFrame()
   try{
    await embed.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(video=>video.readyState>=2&&!video.paused),null,{timeout:10000})
    return embed.evaluate(()=>{
     const video=Array.from(document.querySelectorAll('video')).find(video=>video.readyState>=2&&!video.paused)
     return {playing:true,time:video.currentTime,width:video.videoWidth,height:video.videoHeight}
    })
   }catch{
    return embed.evaluate(()=>({playing:false,videoCount:document.querySelectorAll('video').length}))
   }
  }))
  for(const state of media){
   assert.equal(state.playing,true)
   assert.ok(Math.abs(state.time-45)<1.5)
  }
  console.log('Actual embedded media', media)
  // The official login opens separately. Replay the expected tab navigation
  // without using a real Bilibili account.
  await host.context().route('https://passport.bilibili.com/login',r=>r.fulfill({body:'Bilibili test',contentType:'text/html'}))
  await h.click('#account')
  const tabPromise=host.context().waitForEvent('page')
  await h.click('#biliSignIn')
  const tab=await tabPromise
  await tab.waitForURL('https://passport.bilibili.com/login')
  await tab.close()
  await h.click('#backRoom')
  assert.equal(await h.evaluate(()=>a.number),number)
  console.log('Chrome + Edge, same room: play, pause, 45 s seek, resume and login tab return verified')
 }finally{await Promise.all(browsers.map(browser=>browser.close()))}
})().catch(error=>{console.error(error.stack);process.exitCode=1})
