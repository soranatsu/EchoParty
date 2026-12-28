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
 if((top.echoMac||top.chrome?.webview)&&!externalGuest){
  ownerPanel(body)
  const web=document.createElement('button')
  web.id='cloudAccount';web.textContent=L('网页账号','網頁帳號','ウェブアカウント','Web account')
  web.onclick=()=>(top.echoMac||top.chrome.webview).postMessage('echoparty-profile')
  body.insertBefore(web,body.querySelector('input'))
  updateMenu(body)
 }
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

// Shared across the two retained views, including progress and cancellation.
const updates=hall.shared.updates??={busy:false,asset:null,message:'',views:new Set(),until:0}
function updateMenu(panel){
 const box=document.createElement('div')
 box.className='biliSession'
 const check=document.createElement('button'),download=document.createElement('button'),status=document.createElement('small')
 const track=document.createElement('progress')
 track.max=100;track.id='updateProgress'
 track.setAttribute('aria-label',L('新版下载进度','新版下載進度','ダウンロード進捗','Update progress'))
 status.setAttribute('role','status')
 check.type=download.type='button'
 check.id='checkUpdate';download.id='downloadUpdate'
 const git=document.createElement('a')
 git.href='https://github.com/soranatsu/EchoParty/releases/latest'
 git.textContent='GitHub ↗';git.target='_blank';git.rel='noopener noreferrer'
 git.style.color='#82caff'
 box.append(check,download,git,track,status);panel.append(box)
 function render(){
  if(!box.isConnected){updates.views.delete(render);return}
  const left=Math.max(0,Math.ceil((updates.until-Date.now())/1000))
  status.textContent=updates.message||'EchoParty · v1.2.9'
  check.textContent=left?L('稍后重试','稍後重試','再試行','Retry')+' · '+left+' s':L('检查更新','檢查更新','更新を確認','Check updates')
  check.disabled=updates.busy||left>0
  track.hidden=!updates.transfer;track.value=updates.progress||0
  download.disabled=updates.transfer?updates.transfer.signal.aborted:check.disabled
  download.hidden=!updates.asset?.newer
  download.textContent=updates.transfer?L('取消下载','取消下載','中止','Cancel download'):
   updates.asset?.ready?L('重启并更新','重啟並更新','再起動して更新','Restart and update'):L('下载新版','下載新版','ダウンロード','Download update')
  clearTimeout(render.timer)
  if(left)render.timer=setTimeout(render,1000)
 }
 updates.views.add(render)
 for(const fn of updates.views)fn()
 const paint=text=>{updates.message=text;for(const fn of updates.views)fn()}
 function failure(code,wait){
  if(code===429)updates.until=Date.now()+Math.min(86400,Math.max(1,+wait||60))*1000
  throw Error(String(code))
 }
 const request=async(op,body={})=>{
  const res=await fetch('/desktop-update/'+op,{method:'POST',headers:{'x-echo':'update','Content-Type':'application/json'},body:JSON.stringify(body),signal:updates.transfer?.signal})
  if(!res.ok)failure(res.status,res.headers.get('retry-after'))
  return res
 }
 async function run(task){
  if(updates.busy||Date.now()<updates.until)return
  updates.busy=true
  try{await task()}catch(e){
   if(updates.transfer?.signal.aborted)paint(L('已取消下载。可随时重新下载。','下載已取消。','中止しました。','Download cancelled.'))
   else paint(({
    '429':L('GitHub 暂时限流，倒计时结束后可重试。','GitHub 暫時限流。','GitHub の制限中です。','GitHub rate limit. Retry when the timer ends.'),
    '422':updates.transfer?L('安装包校验失败，未安装。','安裝包驗證失敗。','検証に失敗しました。','Update verification failed.'):'当前发布缺少适配的文件或校验值',
    '409':'更新状态已变化，请重新检查','403':'请在本机客户端操作','401':'请重新登录',
    '502':L('暂时无法连接 GitHub，请稍后重试。','無法連線 GitHub。','GitHub に接続できません。','GitHub is unavailable. Please retry.'),
    '507':L('无法写入更新文件，请检查磁盘空间和软件目录的写入权限。','請檢查儲存空間和寫入權限。','空き容量と書き込み権限を確認してください。','Check free space and write access to the app folder.')
   })[e.message]||L('更新失败，请重试或前往 GitHub 下载','更新失敗，請重試','更新できません。再試行してください','Update failed. Retry or visit GitHub.'))
  }finally{updates.transfer=null;updates.busy=false;paint(updates.message)}
 }
 check.onclick=()=>run(async()=>{
  updates.asset=null;paint(L('正在检查 GitHub 发布版…','正在檢查新版…','更新を確認中…','Checking GitHub Releases…'))
  const x=updates.asset=await (await request('check')).json()
  paint('v'+x.current+(x.newer?' → v'+x.version+' · '+Math.ceil(x.size/1048576)+' MiB':' · '+L('已是最新版','已是最新版','最新版です','Up to date')))
  if(x.ready)ready(x)
  else if(x.newer&&x.stage)await receive(x)
 })
 download.onclick=()=>{
  if(updates.transfer){updates.transfer.abort();paint(updates.message);return}
  run(async()=>{
   const x=updates.asset
   if(x.ready){await request('install',{name:x.name});return}
   await receive(x)
  })
 }
 function ready(x){
  x.ready=true
  paint('v'+x.version+' · '+L('已校验。重启会结束当前房间。','已驗證，重啟會結束房間。','検証済み。再起動するとルームが終了します。','Verified. Restarting will end this room.'))
 }
 async function receive(x){
  updates.transfer=new AbortController()
  updates.progress=-1
  const progress=n=>{
   const pct=Math.floor(n*100/x.size)
   if(updates.progress===pct)return
   updates.progress=pct
   paint('v'+x.version+' · '+pct+'% · '+(n/1048576).toFixed(1)+' / '+(x.size/1048576).toFixed(1)+' MiB')
  }
  progress(0)
  const reader=(await request(x.stage?'prepare':'download',{name:x.name})).body.getReader()
  if(x.stage){
   const decoder=new TextDecoder()
   let text='',ok=false
   for(;;){
    const {done,value}=await reader.read()
    text+=done?decoder.decode()+'\n':decoder.decode(value,{stream:true})
    const rows=text.split('\n');text=rows.pop()
    for(const row of rows)if(row){
     const part=JSON.parse(row)
     if(part.error)failure(part.error,part.wait)
     if(part.received)progress(part.received)
     if(part.ready&&part.digest===x.digest)ok=true
    }
    if(done)break
   }
   if(!ok)failure(502)
   updates.transfer.signal.throwIfAborted()
   return ready(x)
  }
  const bytes=new Uint8Array(x.size)
  let n=0
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   bytes.set(value,n);n+=value.length;progress(n)
  }
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
  if(n!==x.size||hash!==x.digest)failure(422)
  updates.transfer.signal.throwIfAborted()
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([bytes]));link.download=x.name
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),120000)
  paint(L('校验通过，请保存文件，结束房间后再打开新版。','校驗通過，請儲存後再開啟新版。','検証済み。保存して終了後に開いてください。','Verified. Save and open after leaving the room.'))
 }
}

// Only installed desktop sessions with a local account can reach this route.
async function hostCommand(action,extra={}){
 const r=await fetch('/host-access',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...extra}),signal:AbortSignal.timeout(64000)})
 if(!r.ok)throw r.status
 return r.json()
}
function hostMessage(e){
 return ({400:'请填写完整地址和 64 位个人密钥。',403:'请确认登录及私服权限。',404:'未找到该用户名。',409:'请先暂停播放，关闭公网或局域网邀请，确保当前房间只有自己。',410:'设备授权已到期。',429:'操作频繁，请稍后再试。',502:'验证失败，请核对服务器、证书和个人密钥。'})[e]||'无法连接，检查本机凭据或稍后重试。'
}
function ownerPanel(panel){
 if(externalGuest||!(top.chrome?.webview||top.echoMac))return
 const section=document.createElement('section');section.className='biliSession';section.id='privatePanel'
 panel.prepend(section)
 if(!me||me.includes('·')){section.textContent='当前使用公网。登录本机账号后，可以配置自己的私服。';return}
 const line=a?.privateLine
 section.innerHTML='<strong></strong><small style="white-space:normal;line-height:1.6"></small><div class="row" style="flex-wrap:wrap"></div>'
 const hint=section.querySelector('small'),row=section.querySelector('.row')
 section.querySelector('strong').textContent=me+' · 本机账号 · '+(line?'私服'+(line.owner?'房主':'成员'):'公网')
 hint.textContent=line?'仅同步点播信息和播放控制。音视频在各自设备处理，语音请用微信。':'私服使用独立授权，普通房间仍走公网。'
 function action(id,text,fn,primary=false){
  const b=document.createElement('button');b.id=id;b.textContent=text
  if(primary)b.className='primary'
  b.onclick=async()=>{
   b.disabled=true
   try{await fn()}catch(e){hint.textContent=hostMessage(e)}finally{b.disabled=false}
  }
  row.append(b)
 }
 if(line)action('privateDetails','私服详情',privateDetails,true)
 else action('configureRoom','配置私服',configurePrivate)
 if(!top.chrome?.webview)return
 hostCommand('status').then(({admin,allowed})=>{
  if(!allowed||!section.isConnected)return
  section.querySelector('strong').append(' · '+(admin?'主管理员':'已授权'))
  if(!line)action('hostOpen','进入私服',()=>startPrivate('open'),true)
  if(admin)action('hostManage','授权管理',manageHosts)
 }).catch(()=>{})
}
async function startPrivate(action,number){
 if(!a||!s.connected)throw 503
 await hostCommand(action,{code:a.code,number})
 dialog.close()
}
async function configurePrivate(){
 modal('配置私服','<section id="serverSetup" style="display:grid;gap:12px"><small style="white-space:normal;line-height:1.6">自建服使用同一个服务器地址，每人使用自己的密钥。只在本机账号下保存，请勿把房主密钥发给朋友。</small><label>服务器地址<input id="serverURL" autocomplete="off" placeholder="wss://your-domain.example/party" style="width:100%"></label><label>个人密钥<input type="password" id="serverKey" maxlength="64" autocomplete="off" placeholder="由服务器管理员单独签发" style="width:100%"></label><div class="row"><button id="checkServer" class="primary">验证并保存</button><button id="forgetServer" hidden>移除配置</button></div><small id="serverHint" role="status" style="white-space:normal"></small><section id="availableServer" hidden><div class="row"><button class="primary" id="startCustom" hidden>开启私房</button><input id="privateCode" maxlength="6" inputmode="numeric" autocomplete="off" style="min-width:90px;width:8em" placeholder="六位房间号"><button id="joinCustom">加入私房</button></div></section><button id="serverBack">返回账号</button></section>')
 const root=$('serverSetup'),hint=$('serverHint'),url=$('serverURL'),key=$('serverKey'),num=$('privateCode'),check=$('checkServer')
 $('serverBack').onclick=account
 const busy=async f=>{
  const buttons=[...root.querySelectorAll('button:not(#serverBack)')]
  buttons.forEach(b=>b.disabled=true)
  try{await f()}catch(e){hint.textContent=hostMessage(e)}finally{buttons.forEach(b=>b.disabled=false)}
 }
 function render(p){
  if(!root.isConnected)return
  url.value=p.url||'';key.value=''
  $('availableServer').hidden=$('forgetServer').hidden=!p.role
  $('startCustom').hidden=p.role!=='host'
  hint.textContent=p.role?'已保存 · '+(p.role==='host'?'房主，可开房或加入':'成员，可用六位号加入'):'支持 HTTPS 或 WSS 地址。本机测试可使用 ws://127.0.0.1:3789/party。'
 }
 url.oninput=key.oninput=()=>{$('availableServer').hidden=true;hint.textContent='修改后请重新验证。'}
 check.onclick=()=>busy(async()=>{
  const endpoint=url.value.trim(),token=key.value.trim()
  key.value='';hint.textContent='正在验证…'
  await hostCommand('configure',{url:endpoint,token})
  render(await hostCommand('profile'))
 })
 $('forgetServer').onclick=()=>busy(async()=>{if(confirm('仅移除本机此账号的连接配置？')){await hostCommand('forget');render({})}})
 $('startCustom').onclick=()=>busy(()=>startPrivate('connect'))
 $('joinCustom').onclick=()=>busy(()=>/^[0-9]{6}$/.test(num.value)?startPrivate('connect',num.value):hint.textContent='请填写六位房号。')
 num.oninput=()=>{num.value=num.value.replace(/\D/g,'').slice(0,6);if(num.value.length===6)$('joinCustom').click()}
 await busy(async()=>render(await hostCommand('profile')))
}
function privateDetails(){
 const v=a?.privateLine;if(!v)return account()
 modal('私服连接','<section style="display:grid;gap:14px"><strong id="lineState"></strong><small style="white-space:normal;line-height:1.65">使用和公网相同的点歌、选片与音频处理。仅同步控制与曲目标识，本地文件需各自准备，语音请用微信。</small><div class="row"><button class="primary" id="copyPrivate">复制房号</button><button id="toggleShare">房号管理</button></div><small id="lineStats" style="white-space:normal"></small><button id="exitPrivate"></button></section>')
 $('copyPrivate').onclick=()=>copyInvite(a.privateLine.number)
 $('toggleShare').onclick=()=>hostCommand('sharing',{code:a.code,on:!a.privateLine.number}).catch(e=>toast(hostMessage(e)))
 $('exitPrivate').textContent=v.owner?'结束私房并返回公网':'离开私房并返回公网'
 $('exitPrivate').onclick=async()=>{try{await hostCommand('exitLine',{code:a.code});dialog.close()}catch(e){toast(hostMessage(e))}}
 paintPrivate(v)
}
function privatePeople(v){
 const list=$('people')||$('list')
 if(!list||!a)return
 const n=v?.count||a.people.length
 if($('crowdTitle'))$('crowdTitle').textContent=L('在场朋友','在場朋友','メンバー','Guests')+'  '+n
 if($('count'))$('count').textContent=n
 list.querySelector('[data-line-members]')?.remove()
 if(v&&n>1){
  const row=document.createElement('div');row.dataset.lineMembers='';row.className='person'
  row.style.cssText='font-size:14px;color:#8aead9;white-space:nowrap;display:flex;align-items:center;gap:8px'
  row.textContent=v.owner?'私服成员 · '+(n-1)+' 人':'房主在线'+(n>2?' · 其他成员 '+(n-2)+' 人':'')
  list.append(row)
 }
}
function paintPrivate(v){
 const btn=$('account'),inviteBtn=$('invite')
 if(!btn||!a||externalGuest||!hostMode)return
 privatePeople(v)
 if(!v){
  if(!btn.dataset.private)return
  btn.style.removeProperty('max-width')
  if($('message'))$('message').placeholder='说点什么吧…'
  delete btn.dataset.private;btn.setAttribute('aria-label',me)
  btn.innerHTML=label('circle-user-round',esc(me));btn.title=me
  inviteBtn.innerHTML=label('user-round-plus','局域网邀请')
  inviteBtn.onclick=$('ktv')?()=>inviteLocal():()=>showInvite()
  $('privateNote')?.remove();showNumber(a.number)
  if($('lineState')||$('privatePanel'))dialog.close()
  checkedRoom='';updateOnline();icons();return
 }
 btn.dataset.private='1'
 const phase= v.phase==='online'?'私服':v.phase==='retry'?'私服重连中':'私服连接中'
 const role=v.owner?'房主':'成员',title=me+' · '+phase+role
 if(btn.title!==title){
  btn.title=title;btn.setAttribute('aria-label',title)
  btn.style.setProperty('max-width','min(300px,38vw)','important')
  btn.innerHTML=icon('circle-user-round')+'<span style="max-width:9em;min-width:0;overflow:hidden;text-overflow:ellipsis">'+esc(me)+'</span><strong style="flex:none;font-size:13px;color:#86f2de;white-space:nowrap">'+phase+role+'</strong>'
  icons()
 }
 if($('message'))$('message').placeholder='私服不转发聊天，仅本机显示'
 $('online').hidden=true;if($('publicJoin'))$('publicJoin').hidden=true
 inviteBtn.textContent='私服详情';inviteBtn.onclick=privateDetails
 let pill=$('privateNote')
 if(!pill){
  pill=document.createElement('button');pill.id='privateNote'
  pill.style.cssText='background:rgba(92,226,200,.09);color:#86f2de;font-size:13px;border-radius:24px;white-space:nowrap;padding:8px 12px;line-height:1.25'
  inviteBtn.before(pill);pill.onclick=privateDetails
 }
 pill.title='私服仅同步控制，语音请用微信。点击查看线路和房号。'
 pill.textContent=v.match?'请匹配本地文件':v.phase!=='online'?phase:'私服 · 仅同步控制'
 showNumber(v.number||'')
 if(!$('lineState'))return
 $('lineState').textContent=phase+' · '+role+' · '+(v.number?'#'+v.number:v.sharing==='waiting'?'正在生成房号':'未共享房号')
 $('copyPrivate').disabled=!v.number
 $('toggleShare').hidden=v.kind!=='managed'
 $('toggleShare').disabled=v.sharing==='waiting'
 $('toggleShare').textContent=v.number?'关闭房号并断开访客':'重新生成房号'
 $('lineStats').textContent=(v.kind==='managed'?'账号授权线路':'自建服务器')+' · '+v.count+' / 8 人 · 指令往返 '+(v.rtt??'—')+' ms'+(v.jitter!=null?' · 波动 '+v.jitter+' ms':'')+(v.budget?.length?' · 月预算 3 GB，上次查询已用 '+(v.budget[2]/1e6).toFixed(2)+' MB':'')
}
function bindPrivate(){
 if(!hostMode||externalGuest)return
 s.on('privateLine',(v,why)=>{
  if(!a)return
  a.privateLine=v
  paintPrivate(v)
  if(why&&hall.active())toast(why==='denied'?'房间或授权无效，已返回公网':'私服连接已结束，已返回公网')
 })
 s.on('privatePick',v=>{
  if(!hall.active()||!a?.privateLine?.owner||v.mode!==a.mode)return
  const x={title:v.title,artist:'',duration:v.length/1000,part:v.part}
  if(v.kind==='bv')x.bv=v.ref
  else if(v.kind==='net')x.id=v.ref
  else if(v.kind==='demo'&&v.mode==='ktv')return demo()
  else return
  if(v.mode==='watch')return s.emit('screenAdd',{...x,kind:'bili'},()=>{})
  if(x.bv)return matchBili(x)
  enqueue(x.title,(fb,signal)=>prepareSong(x,{ai:true,keep:false},fb,signal))
 })
}

function manageHosts(){
 modal('授权管理','<section id="grants"><style>#grants{display:grid;gap:12px}#grants .tools,#grants .member{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#grants .member{padding:12px 0;border-top:1px solid #39354b}#grants .member>div,#grants input{flex:1;min-width:110px}#grants strong,#grants small{white-space:normal;overflow-wrap:anywhere;display:block}#grants small{font-size:13px;color:#bcb7d1;line-height:1.55;margin-top:4px}#grants button{font-size:14px;padding:9px 12px}#grants button[aria-pressed=true]{color:#81f4dd;background:#194043}#grants .on{color:#84f2df}#rightsList{max-height:43vh;overflow:auto}</style><div class="tools"><button id="webUsers">网页账号</button><button id="pcUsers">本机账号</button><button id="reloadUsers">刷新</button></div><form class="tools" id="findUser"><input id="who" placeholder="输入完整用户名" autocomplete="off" maxlength="48"><button type="submit">查询</button></form><small id="info" role="status"></small><div id="rightsList"></div><button hidden id="moreUsers">下一页</button><button id="toAccount">返回账号</button></section>')
 const root=$('grants'),list=$('rightsList'),status=$('info'),more=$('moreUsers')
 let source='web',serial=0,cursor=null,working=false
 function add(parent,tag,label){
  const el=document.createElement(tag);el.textContent=label;parent.append(el);return el
 }
 function row(u,pending=false,active=false){
  const el=add(list,'div','');el.className='member'
  const left=add(el,'div','')
  add(left,'strong',u.name)
  const role=active?'正在主持私房':pending?'申请开房 · '+new Date(u.until).toLocaleTimeString()+' 前有效':u.admin?'主管理员':u.allowed?'已授权':'仅公网'
  const desc=add(left,'small',role+(pending||active?'':' · 注册时间 '+(u.created?new Date(u.created).toLocaleDateString():'未记录')))
  if(u.allowed||pending||active)desc.className='on'
  const act=(label,op)=>{
   const b=add(el,'button',label)
   b.onclick=async()=>{
    if(working||!root.isConnected)return
    if(['stop','revoke'].includes(op)&&!confirm(label+'「'+u.name+'」？正在主持的私房会断开。'))return
    working=true;b.disabled=true;status.textContent=op==='approve'?'正在连接私服，请稍候…':'正在处理…'
    try{
     await hostCommand(op,{source,name:u.name,id:u.id,rid:u.rid})
     if(root.isConnected)await load(null,'',label+'成功')
    }catch(e){status.textContent=hostMessage(e)}
    finally{working=false;b.disabled=false}
   }
  }
  if(active)act('结束私房','stop')
  else if(pending){act('同意开房','approve');act('拒绝','decline')}
  else if(!u.admin)act(u.allowed?'撤销授权':'授权开房',u.allowed?'revoke':'grant')
 }
 async function load(page=null,name='',note=''){
  const gen=++serial
  $('webUsers').setAttribute('aria-pressed',source==='web');$('pcUsers').setAttribute('aria-pressed',source==='local')
  list.replaceChildren();more.hidden=true;status.textContent='正在读取…'
  try{
   const result=await hostCommand(name?'find':'list',{source,name,cursor:page})
   if(gen!==serial||!root.isConnected)return
   status.textContent=(note?note+'。':'')+(source==='web'?'授权后可申请异地开房。旧账号可按用户名查询，或登录后显示。':'本机账号仅在此电脑开房，与网页同名账号独立。')
   if(result.active)row({name:result.active},false,true)
   for(const item of result.pending||[])row(item,true)
   for(const item of name?[result]:result.rows)row(item)
   if(!list.children.length)add(list,'small','暂无记录')
   cursor=result.cursor;more.hidden=!cursor
  }catch(e){if(gen===serial)status.textContent=hostMessage(e)}
 }
 for(const id of ['webUsers','pcUsers','reloadUsers'])$(id).onclick=()=>{
  if(working)return
  if(id!=='reloadUsers')source=id==='webUsers'?'web':'local'
  $('who').value='';load()
 }
 $('findUser').onsubmit=e=>{e.preventDefault();if(!working)load(null,$('who').value.trim())}
 more.onclick=()=>{if(!working)load(cursor)}
 if(a?.privateLine){
  $('toAccount').textContent='返回私房'
  $('toAccount').onclick=()=>dialog.close()
 }else $('toAccount').onclick=account
 load()
}
