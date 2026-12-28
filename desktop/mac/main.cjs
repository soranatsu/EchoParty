const {safeStorage,app,BrowserWindow,ipcMain,session,dialog,shell,Menu}=require('electron')
const path=require('node:path'),crypto=require('node:crypto'),fs=require('node:fs')
const {spawn}=require('node:child_process')
const test=process.argv.includes('--verify')
if(test)app.setPath('userData',fs.mkdtempSync(path.join(app.getPath('temp'),'echo-verify-')))
const key=crypto.randomBytes(32).toString('hex')
let server,main,account,home,joinWindow,quitting=false
function openJoin(accounts=false){
 if(joinWindow&&!joinWindow.isDestroyed()){joinWindow.restore();joinWindow.focus();return}
 const site='https://echoparty.pages.dev'
 const win=joinWindow=new BrowserWindow({parent:main,width:1140,height:780,minWidth:520,minHeight:480,backgroundColor:'#100c1d',
  webPreferences:{partition:'persist:join',sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
 const c=win.webContents
 c.setWindowOpenHandler(()=>({action:'deny'}))
 for(const event of ['will-navigate','will-redirect'])c.on(event,(e,url)=>{if(!url.startsWith(site+'/'))e.preventDefault()})
 win.on('closed',()=>{if(joinWindow===win)joinWindow=null})
 win.loadURL(site+(accounts?'/?account=1':'/join')).catch(()=>{if(!win.isDestroyed())dialog.showMessageBox(win,{message:'加入页面暂时无法连接，请检查网络后重试。'})})
}
app.setName('EchoParty')
app.enableSandbox()
if(!app.requestSingleInstanceLock())app.quit()
else{
 app.on('second-instance',()=>{main?.show();main?.focus()})
 app.on('window-all-closed',()=>app.quit())
 app.on('before-quit',e=>{
  if(!quitting&&server?.exitCode===null){
   e.preventDefault();quitting=true
   server.once('exit',()=>app.quit());server.stdin.end('STOP\n')
   setTimeout(()=>{if(server.exitCode===null)server.kill();app.quit()},3000).unref()
  }
 })
 app.whenReady().then(start).catch(fail)
}
function fail(err){
 console.error(err.message)
 if(!test)dialog.showErrorBox('EchoParty',err.message)
 app.exit(1)
}
function signIn(manage){
 if(account){account.focus();return}
 const win=account=new BrowserWindow({parent:main,width:920,height:720,title:'Bilibili · 关闭窗口返回原房间'})
 const c=win.webContents
 c.setWindowOpenHandler(()=>({action:'deny'}))
 c.on('will-navigate',(e,url)=>{if(!/^https:\/\/(?:[\w-]+\.)*bilibili\.com\//i.test(url))e.preventDefault()})
 win.on('closed',()=>{account=null;if(!main.isDestroyed())main.focus()})
 win.loadURL(manage?'https://www.bilibili.com/':'https://passport.bilibili.com/login').catch(()=>{})
 if(!manage){
  let busy=false
  const timer=setInterval(async()=>{
   if(busy)return
   busy=true
   try{
    const r=await c.session.fetch('https://api.bilibili.com/x/web-interface/nav',{credentials:'include',redirect:'error',signal:AbortSignal.timeout(5000)})
    if((await r.json()).data?.isLogin===true&&!win.isDestroyed()){
     win.close();main.webContents.send('login-ready')
    }
   }catch{}finally{busy=false}
  },2200)
  win.on('closed',()=>clearInterval(timer))
 }
}
async function start(){
 const resources=process.resourcesPath
 const dir=path.join(resources,'service')
 const guard=crypto.randomBytes(32).toString('hex')
 const env={...process.env,ECHO_DATA:path.join(app.getPath('userData'),'data'),ECHO_VIDEO_KEY:key,PORT:'3786',TLS_PORT:'3787'}
 for(const name of ['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE','TESTING','LIVE_CHECK'])delete env[name]
 env.ECHO_HOST_GUARD=guard
 delete env.ECHO_VAULT
 if(!test&&safeStorage.isEncryptionAvailable()){
  try{
   const store=path.join(app.getPath('userData'),'server-vault')
   if(!fs.existsSync(store))fs.writeFileSync(store,safeStorage.encryptString(crypto.randomBytes(32).toString('hex')),{flag:'wx',mode:0o600})
   env.ECHO_VAULT=safeStorage.decryptString(fs.readFileSync(store))
  }catch{}
 }
 server=spawn(path.join(resources,'node'),['launch.js','--desktop'],{cwd:dir,env,stdio:['pipe','pipe','inherit']})
 server.stdin.on('error',()=>{})
 const port=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Local service timeout')),25000)
  server.once('error',reject)
  server.once('exit',()=>{if(!quitting)fail(Error('Local service stopped'))})
  require('node:readline').createInterface({input:server.stdout}).on('line',line=>{
   const m=/^READY (\d+) /.exec(line)
   if(m){clearTimeout(timer);resolve(m[1])}
  })
 })
 home='http://127.0.0.1:'+port
 const ses=session.defaultSession
 const trusted=url=>typeof url==='string'&&url.startsWith(home+'/')
 ses.setPermissionCheckHandler((wc,p,origin,d)=>wc===main?.webContents&&(origin===home||origin===home+'/')&&p==='media'&&d.mediaType!=='video')
 ses.setPermissionRequestHandler((wc,p,cb,d)=>cb(wc===main?.webContents&&trusted(d.requestingUrl)&&p==='media'&&!d.mediaTypes?.includes('video')))
 ipcMain.on('bootstrap',(e)=>{
  e.returnValue=e.sender===main?.webContents?{home,key:e.senderFrame?.url.startsWith(home+'/echo-player?')?key:''}:null
 })
 ipcMain.on('bili',(e,msg)=>{
  if(e.sender!==main?.webContents||!trusted(e.senderFrame?.url))return
  if(msg==='echoparty-profile'&&e.senderFrame===main.webContents.mainFrame)return openJoin(true)
  if(msg==='echoparty-join'&&e.senderFrame===main.webContents.mainFrame)return openJoin()
  if(['echoparty-bili-login','echoparty-bili-manage'].includes(msg))signIn(msg.endsWith('manage'))
 })
 ses.registerPreloadScript({type:'frame',filePath:path.join(__dirname,'preload.cjs')})
 main=new BrowserWindow({width:1380,height:862,minWidth:710,minHeight:510,backgroundColor:'#100c1d',show:!test,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}})
 const wc=main.webContents
 ses.webRequest.onBeforeSendHeaders((d,cb)=>{
  if(d.webContentsId===wc.id&&d.url===home+'/host-access'&&d.method==='POST'&&(d.requestHeaders.Origin||d.requestHeaders.origin)===home)d.requestHeaders['X-Echo-Host']=guard
  cb({requestHeaders:d.requestHeaders})
 })
 wc.on('will-navigate',(e,url)=>{if(!trusted(url))e.preventDefault()})
 wc.setWindowOpenHandler(({url})=>{
  if(/^https:\/\/(?:github\.com\/soranatsu\/EchoParty\/|(?:[\w-]+\.)*(?:bilibili\.com|music\.163\.com)\/)/i.test(url))shell.openExternal(url)
  return {action:'deny'}
 })
 Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'}]))
 if(test)wc.setAudioMuted(true)
 await main.loadURL(home+'/')
 if(test){
  const wait=async code=>{
   for(let n=0;n<100;n++){
    if(await wc.executeJavaScript('Boolean('+code+')'))return
    await new Promise(resolve=>setTimeout(resolve,160))
   }
   throw Error('Smoke check failed: '+code)
  }
  await wait("typeof t!=='undefined'&&t?.demo&&a.people.length===1&&music.readyState>=3")
  await wc.executeJavaScript("$('account').click()")
  await wait("$('checkUpdate')&&$('preferHD').value==='80'")
  await wc.executeJavaScript("dialog.close();$('play').click()")
  await wait('playing&&music.currentTime>.3')
  await wc.executeJavaScript("$('play').click()")
  await wait('!playing')
  await wc.executeJavaScript("$('toWatch').click()")
  await wait("$('hallView')?.contentDocument?.getElementById('ktv')")
  console.log('EchoParty smoke passed',process.arch)
  app.quit()
 }
}
