// Both halls share the same local session and the same official WebView profile.
const accountPost=(url,obj)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)})
function initAccount(){
 const btn=$('account')
 const name=me&&!me.includes('·')?me:L('游客','訪客','ゲスト','Guest')
 btn.innerHTML=label('circle-user-round',esc(name))
 btn.title=btn.getAttribute('aria-label')||name
 btn.onclick=externalGuest?()=>{modal('Bilibili','');addBiliLogin(body)}:account
 if($('mvQuality')){
  $('mvQuality').textContent=L('画质','畫質','画質','Quality')
  $('mvQuality').onclick=mvOptions
 }
}
function account(){
 const login=L('账号','帳號','アカウント','Account'),guest=L('游客','訪客','ゲスト','Guest')
 let reg=L('注册','註冊','新規登録','Register')
 modal(login,'<p>'+esc(me||'')+'</p><input id="name" maxlength="18" placeholder="'+L('昵称','暱稱','名前','Name')+'"><input id="pass" type="password" placeholder="'+L('密码，至少 8 位','密碼，最少 8 位','パスワード 8 文字以上','Password · 8+ characters')+'"><div class="row"><button class="primary" id="signin">'+L("登录","登入","ログイン","Sign in")+'</button><button id="register">'+reg+'</button><button id="guest">'+guest+'</button></div><p>'+L('切换身份会离开当前麦位。本机保持登录 30 天。退出或切换账号后，原游客身份无法恢复。','轉身份會落咪。本機訪客身分保留 30 日。','切替時は順番を離れます。ローカルゲストは30日間有効です。','Switching leaves your queue slot. Local guest identity lasts 30 days.')+'</p>'+(me?'<button id="logout">'+L('退出登录','登出','ログアウト','Sign out')+'</button>':''))
 addBiliLogin(body)
 if((top.echoMac||top.chrome?.webview)&&!externalGuest)updateMenu(body)
 for(let mode of ['signin','register','guest'])$(mode).onclick=()=>auth(mode,$('name').value,$('pass').value)
 if(me)$('logout').onclick=async()=>{await accountPost('/logout',{});sessionStorage.out='1';top.location.replace($('ktv')?'/watch.html':'/index.html')}
}
async function auth(mode,name,pass){
 let r=await accountPost('/auth',{mode,name,pass})
 if(!r.ok)return toast(r.status===409?L('昵称已占用','名已用','使用中の名前','Name taken'):L('请检查昵称和密码','請檢查暱稱同密碼','入力を確認してください','Check name and password'))
 delete sessionStorage.out;top.location.replace($('ktv')?'/watch.html':'/index.html')
}

// No Bilibili credentials ever pass through the room server.
function restrictBiliFrame(frame){
 if(!(window.echoMac||window.chrome?.webview))frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation')
}
function biliPlayerURL(){
 return (top.echoMac||top.chrome?.webview)&&localStorage.echoOfficial!=='1'&&localStorage.biliFly!=='on'?location.origin+'/echo-player':'https://player.bilibili.com/player.html'
}
function checkVideoStartup(frame){
 // On rapid queue changes WebView may finish navigation without running the frame bridge.
 if(playerOrigin(frame)!==location.origin)return
 let attempts=0
 frame.addEventListener('load',()=>{
  const doc=frame.contentDocument
  if(!doc||doc.location.pathname!=='/echo-player')return
  setTimeout(()=>{
   if(!frame.isConnected||frame.contentDocument!==doc||doc.documentElement.dataset.cacheStarted)return
   if(++attempts<=2){frame.contentWindow.location.reload();return}
   const hint=doc.querySelector('small'),button=doc.querySelector('button')
   if(!button||!hint)return
   hint.textContent=L('未能启动缓存，请重试','無法啟動快取','再試行してください','Unable to start. Retry.')
   button.hidden=false;button.onclick=()=>{attempts=0;frame.contentWindow.location.reload()}
  },450)
 })
}
function playerOrigin(frame){
 return frame?.src.startsWith(location.origin+'/echo-player?')?location.origin:'https://player.bilibili.com'
}
function qualityKey(){return $('ktv')?'echoWatchQuality':'echoKtvQuality'}
function defaultQuality(){
 const code=localStorage[qualityKey()]
 return /^(hd|127|120|116|112|80|64|32|16)$/.test(code)?code:$('ktv')?'hd':'80'
}
function biliDeviceOptions(){
 if(!(top.echoMac||top.chrome?.webview))return ''
 return '&echoQuality='+encodeURIComponent(defaultQuality())+'&official='+Number(localStorage.echoOfficial==='1')
}
function playbackLabel(info){
 if(!info?.direct)return ''
 return (info.signedIn?L('本机已登录','本機已登入','ログイン済み','Signed in'):L('B 站游客 · 可登录解锁更多画质','B 站訪客','ゲスト','Bilibili guest'))+' · DASH · '
}
if((top.echoMac||top.chrome?.webview)?.addEventListener){
 const receiveLogin=()=>{
  const status=document.querySelector('.biliSession small')
  if(status)status.textContent=L('本机 B 站已登录 · 两厅共用。刷新画质可更新当前视频。','本機已登入，兩廳共用。','ログイン済み。画質を再読込できます。','Signed in on this device. Reload to update quality.')
  if(typeof discardNextVideo==='function'){discardNextVideo();stageNextVideo()}
 }
 if(window===top)(window.echoMac||chrome.webview).addEventListener('message',e=>{
  if(e.data!=='echo-bili-ready')return
  receiveLogin()
  $('hallView')?.contentWindow.postMessage(e.data,location.origin)
 })
 else addEventListener('message',e=>{if(e.origin===location.origin&&e.source===top&&e.data==='echo-bili-ready')receiveLogin()})
}
function addBiliLogin(panel){
 const group=document.createElement('div')
 group.className='biliSession'
 const login=document.createElement('button')
 login.id='biliSignIn';login.type='button'
 login.textContent=L('B 站登录 / 管理账号','B 站登入 / 管理帳號','Bilibili ログイン','Sign in to Bilibili')
 const hint=document.createElement('small')
 hint.textContent=L('两厅共用本机 B 站登录。高清档位由官方播放器提供。','兩廳共用本機登入，畫質由 B 站提供。','ログインはこの端末の両モードで共有します。','Both halls use this device’s Bilibili session. Quality depends on the official player.')
 const web=typeof webRoom!=='undefined'
 if(web){
  login.textContent=L('在新标签登录 B 站 ↗','在新分頁登入 B 站 ↗','新しいタブでログイン ↗','Sign in to Bilibili in a new tab ↗')
  hint.textContent=L('登录后关闭 B 站标签页即可回到原房间。KTV 和观影厅共用本浏览器的 B 站登录。可选清晰度由 B 站播放器提供，正式账号绑定待 B 站授权。','獨立網站，關閉分頁即可返回。尚未綁定。','別タブで開きます。アカウント連携は未対応です。','Separate site. Close the tab to return. Account linking is unavailable.')
  hint.setAttribute('role','status')
 }
 login.onclick=()=>{
  if(web){window.open('https://passport.bilibili.com/login','_blank','noopener,noreferrer');return}
  if((top.echoMac||top.chrome?.webview))(top.echoMac||top.chrome.webview).postMessage('echoparty-bili-login')
  else window.open('https://passport.bilibili.com/login','_blank','noopener,noreferrer')
 }
 group.append(login,hint)
 if((top.echoMac||top.chrome?.webview)){
  login.textContent=L('B 站登录并返回','B 站登入並返回','ログインして戻る','Sign in and return')
  const manage=document.createElement('button')
  manage.type='button';manage.textContent=L('管理账号','管理帳號','アカウント管理','Manage account')
  manage.onclick=()=>(top.echoMac||top.chrome.webview).postMessage('echoparty-bili-manage')
  login.after(manage)
  const label=document.createElement('label'),best=document.createElement('select')
  label.textContent=($('ktv')?L('观影厅','觀影廳','シアター','Cinema'):'KTV')+' · '+L('默认画质','預設畫質','既定の画質','Default quality')+' '
  best.id='preferHD'
  for(const [code,text] of [['hd',L('最高可用','最高可用','最高画質','Highest available')],['120','4K'],['116','1080P 60'],['112','1080P+'],['80','1080P'],['64','720P'],['32','480P'],['16','360P']])best.add(new Option(text,code))
  best.value=defaultQuality()
  best.onchange=()=>{
   localStorage[qualityKey()]=best.value
   const film=$('ktv')?a?.film:t
   if(film)setBiliQuality($('biliPlayer')||$('video'),film.bv||film.biliMV,best.value)
   if(!$('ktv'))stageNextVideo()
  }
  label.append(best);group.append(label)
  const engine=document.createElement('button')
  engine.type='button'
  const official=localStorage.echoOfficial==='1'
  engine.textContent=official?L('启用内置高清','啟用內置高清','内蔵 HD に戻す','Use built-in HD'):L('切换到官方播放器','轉用官方播放器','公式プレイヤーへ','Use official player')
  engine.onclick=()=>{
   localStorage.echoOfficial=official?'0':'1'
   $('refreshBili')?.click()
   if(engine.isConnected)engine.textContent=L('设置已保存','設定已儲存','保存しました','Saved')
  }
  if($('ktv')?a?.film?.bv:t?.biliMV||t?.bv)group.append(engine)
  hint.textContent=L('内置下载器使用本机 B 站登录，两厅共用。登录后自动返回原房间。手动切换仅限当前视频。','兩廳共用登入。開啟 B 站彈幕會用官方播放器。','両モードでログインを共有。弾幕は公式プレイヤーで再生します。','Shared sign-in. Bilibili comments use the official player.')
 }
 const watch=!!$('ktv')
 if(watch?a?.film?.bv:t?.biliMV||t?.bv){
  const refresh=document.createElement('button')
  refresh.type='button';refresh.id='refreshBili'
  refresh.textContent=L(web?'已登录，按当前进度重载播放器':'按当前进度刷新画质','按進度更新畫質','画質を再読込','Reload player here')
  refresh.onclick=()=>{
   if(dialog.open)dialog.close()
   if(watch){filmOptions.close();loadFrame()}
   else if($('video')&&t){
    videoBridge=false;lastVideoTime=null;$('stage').classList.remove('managed')
    $('video').src=videoURL(t,playing)
   }
  }
  group.append(refresh)
 }
 panel.append(group)
}
function restoreBiliQuality(frame,bv){
 const code=defaultQuality()
 if(code&&/^(hd|\d{1,4})$/.test(code))setBiliQuality(frame,bv,code)
}
function setBiliQuality(frame,bv,code){
 if(!frame||!bv)return
 frame.contentWindow.postMessage({echo:'quality',bv,code},playerOrigin(frame))
}
function mvOptions(){
 if(!t||!$('video'))return
 modal(L('MV 画质 · 仅本机','MV 畫質 · 本機','MV 画質','MV quality'),'<div id="mvChoices"></div>')
 addBiliLogin(body)
 paintMvOptions({items:[]})
 setBiliQuality($('video'),t.bv||t.biliMV)
}
function paintMvOptions(data){
 const box=$('mvChoices')
 if(!dialog.open||!box||!Array.isArray(data.items))return
 box.replaceChildren()
 const current=document.createElement('small')
 current.textContent=data.width&&data.height?playbackLabel(data)+data.width+' × '+data.height:playerOrigin($('video'))===location.origin?L('正在读取内置播放器画质…','讀取畫質中…','画質を確認中…','Checking quality…'):L('可在 B 站播放器内选择可用画质。','可用播放器揀畫質。','プレイヤーで選択してください。','Use the official player controls.')
 box.append(current)
 for(const item of data.items.slice(0,24)){
  if(typeof item.code!=='string'||typeof item.label!=='string')continue
  const button=document.createElement('button');button.type='button'
  button.textContent=item.label+(item.badge?' · '+item.badge:'')
  button.disabled=!!item.badge||item.disabled
  button.classList.toggle('primary',item.label===data.selected)
  button.onclick=()=>{setBiliQuality($('video'),t.bv||t.biliMV,item.code);dialog.close()}
  box.append(button)
 }
}

const updates={busy:false,asset:null,message:'',views:new Set()}
function updateMenu(panel){
 const box=document.createElement('div')
 box.className='biliSession'
 const check=document.createElement('button'),download=document.createElement('button'),status=document.createElement('small')
 status.setAttribute('role','status')
 check.type=download.type='button'
 check.id='checkUpdate';download.id='downloadUpdate'
 check.textContent=L('检查更新','檢查更新','更新を確認','Check updates')
 download.textContent=L('下载新版','下載新版','ダウンロード','Download update')
 const git=document.createElement('a')
 git.href='https://github.com/soranatsu/EchoParty/releases/latest'
 git.textContent='GitHub ↗';git.target='_blank';git.rel='noopener noreferrer'
 git.style.color='#82caff'
 box.append(check,download,git,status);panel.append(box)
 function render(){
  if(!box.isConnected){updates.views.delete(render);return}
  status.textContent=updates.message||'EchoParty · v1.2.2'
  check.disabled=download.disabled=updates.busy
  download.hidden=!updates.asset?.newer
  download.textContent=updates.asset?.ready?L('重启并更新','重啟並更新','再起動して更新','Restart and update'):L('下载新版','下載新版','ダウンロード','Download update')
 }
 updates.views.add(render);render()
 const paint=text=>{updates.message=text;for(const fn of updates.views)fn()}
 const request=async(op,body={})=>{
  const res=await fetch('/desktop-update/'+op,{method:'POST',headers:{'x-echo':'update','Content-Type':'application/json'},body:JSON.stringify(body)})
  if(!res.ok)throw Error(String(res.status))
  return res
 }
 async function run(task){
  if(updates.busy)return
  updates.busy=true
  try{await task()}catch(e){paint(({'429':'GitHub 发布页暂时限流，请稍后重试或打开 GitHub 下载','422':'当前发布缺少适配的文件或校验值','409':'更新状态已变化，请重新检查','403':'请在本机客户端操作','401':'请重新登录','502':'无法连接 GitHub，请检查网络后重试','hash':'安装包校验失败，请重新下载'})[e.message]||L('更新失败，请重试或前往 GitHub 下载','更新失敗，請重試','更新できません。再試行してください','Update failed. Retry or visit GitHub.'))}
  finally{updates.busy=false;paint(updates.message)}
 }
 check.onclick=()=>run(async()=>{
  updates.asset=null;paint('GitHub …')
  const x=updates.asset=await (await request('check')).json()
  paint('v'+x.current+(x.newer?' → v'+x.version+' · '+Math.ceil(x.size/1048576)+' MiB':' · '+L('已是最新版','已是最新版','最新版です','Up to date')))
  if(x.ready)paint('v'+x.version+' · 已校验，重启后更新')
  else if(x.newer&&x.stage)await receive(x)
 })
 download.onclick=()=>run(async()=>{
  const x=updates.asset
  if(x.ready){await request('install',{name:x.name});return}
  await receive(x)
 })
 async function receive(x){
  paint(x.name+' · 0%')
  const reader=(await request('download',{name:x.name})).body.getReader()
  const bytes=new Uint8Array(x.size)
  let n=0,last=0
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   bytes.set(value,n);n+=value.length
   const pct=Math.floor(n*100/x.size)
   if(last!==pct){last=pct;paint(x.name+' · '+pct+'%')}
  }
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
  if(n!==x.size||hash!==x.digest)throw Error('hash')
  if(x.stage){x.ready=true;paint('v'+x.version+' · 已校验，点击重启并更新');return}
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([bytes]));link.download=x.name
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),120000)
  paint(L('校验通过，请保存文件，结束房间后再打开新版。','校驗通過，請儲存後再開啟新版。','検証済み。保存して終了後に開いてください。','Verified. Save and open after leaving the room.'))
 }
}
