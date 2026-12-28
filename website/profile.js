function scoreKey(){return top.echoUser?'webScores:'+top.echoUser.id:'webScores'}
async function identityRequest(op,data={}){
 const r=await webFetch('/identity/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw r.status
 return (await r.json()).user
}
window.redrawProfile=()=>{
 if(!document.getElementById('account')||!webRoom.api.connected)return
 webButtons()
 const root=document.getElementById('epProfile')
 if(root)renderProfile(root)
}
if(window===top){
 if(new URL(performance.getEntriesByType('navigation')[0]?.name||location.href).searchParams.get('account')==='1'){
  let ticks=0
  const timer=setInterval(()=>{
   const btn=document.getElementById('account')
   if(btn?.onclick&&webRoom.api.connected&&btn.getAttribute('aria-label')){clearInterval(timer);btn.click()}
   if(++ticks>160)clearInterval(timer)
  },150)
 }
 let epoch=0
 window.setEchoUser=(user,notify=true)=>{
  epoch++;window.echoUser=user
  for(const view of [window,...Array.from(frames)])try{view.redrawProfile?.()}catch{}
  if(notify)window.epUpdates?.postMessage('refresh')
 }
 async function restore(){
  const ticket=++epoch
  try{
   const user=await identityRequest('session')
   if(ticket===epoch&&user?.id!==window.echoUser?.id)setEchoUser(user,false)
  }catch{}
 }
 if(window.BroadcastChannel){
  window.epUpdates=new BroadcastChannel('echo-session')
  window.epUpdates.onmessage=restore
 }
 restore()
 window.addEventListener('pageshow',e=>{if(e.persisted)restore()})
}
function mountIdentity(panel){
 const root=document.createElement('section')
 root.id='epProfile';panel.prepend(root);renderProfile(root)
}
function renderProfile(root,op='login'){
 const user=top.echoUser,register=op==='register',remove=op==='remove'
 const sign=L('登录','登入','ログイン','Sign in'),create=L('注册','註冊','登録','Register')
 const erase=L('永久删除账号','永久刪除帳號','アカウント削除','Delete account')
 root.innerHTML='<div class="epTabs"></div><form></form><small role="status"></small>'
 const tabs=root.firstChild,form=root.querySelector('form'),status=root.lastChild
 function action(text,handler,primary=false){
  const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=handler
  if(primary)b.className='primary'
  tabs.append(b)
 }
 const failure=e=>{status.textContent=({
  401:L('用户名或密码错误，或登录已过期','帳號或密碼錯誤','認証エラー','Invalid sign-in or expired session'),
  409:L('用户名已被使用','帳號已存在','登録済みです','Name taken'),
  429:L('操作频繁，请稍后再试','稍後再試','しばらくお待ちください','Try again later')
 })[e]||L('操作失败，请重试','請重試','再試行してください','Please retry')}
 status.textContent=L('本机记住登录 30 天。演唱记录按账号保存在此浏览器。','本機記住登入 30 天，紀錄保存在此瀏覽器。','30日間ログイン。履歴はこの端末に保存。','Stay signed in for 30 days. Scores stay in this browser.')
 if(user&&!remove){
  const strong=document.createElement('strong');strong.textContent=user.name;tabs.append(strong)
  action(L('退出登录','登出','ログアウト','Sign out'),async()=>{
   try{await identityRequest('logout');top.setEchoUser(null)}catch(e){failure(e)}
  })
  action(erase,()=>renderProfile(root,'remove'))
  showPrivateAccess(root,tabs,status,user).catch(()=>{})
  form.remove();return
 }
 if(remove){
  action(L('取消','取消','キャンセル','Cancel'),()=>renderProfile(root))
  status.textContent=L('输入密码后点击永久删除。所有设备将退出，本机该账号的演唱记录也会清除。','永久刪除並清除本機紀錄','全端末からログアウトし、この端末の履歴を削除します。','Deletes your account and local scores, signing out all devices.')
 }else{
  action(sign,()=>renderProfile(root),!register)
  action(create,()=>renderProfile(root,'register'),register)
 }
 const field=(type,label,auto,min,max)=>{
  const input=document.createElement('input')
  input.type=type;input.placeholder=label;input.autocomplete=auto;input.required=true
  input.setAttribute('aria-label',label);input.minLength=min;input.maxLength=max
  form.append(input);return input
 }
 const name=!remove&&field('text',L('用户名 · 3–24 位字母、数字、汉字、_ 或 -','用戶名 3–24 字','ユーザー名 3–24 字','Username · 3–24 letters, numbers, _ or -'),'username',3,48)
 const pass=field('password',L('密码 · 至少 8 位','密碼至少 8 位','パスワード 8文字以上','Password · 8+ characters'),register?'new-password':'current-password',8,128)
 const repeat=register&&field('password',L('再次输入密码','確認密碼','パスワード確認','Repeat password'),'new-password',8,128)
 const submit=document.createElement('button');submit.type='submit';submit.className='primary'
 submit.textContent=remove?erase:register?L('注册并登录','註冊並登入','登録してログイン','Register and sign in'):sign
 form.append(submit)
 form.onsubmit=async e=>{
  e.preventDefault()
  if(submit.disabled)return
  const username=(remove?user.name:name.value).trim().normalize('NFKC')
  if(!/^[\p{L}\p{N}_-]{3,24}$/u.test(username)){status.textContent=name.placeholder;return}
  if(register&&pass.value!==repeat.value){status.textContent=L('两次密码不一致','密碼不相同','パスワードが一致しません','Passwords differ');return}
  root.querySelectorAll('button').forEach(b=>b.disabled=true)
  status.textContent=L('处理中…','處理中…','処理中…','Working…')
  try{
   const enc=new TextEncoder()
   const key=await crypto.subtle.importKey('raw',enc.encode(pass.value),'PBKDF2',false,['deriveBits'])
   const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode('EchoParty-v1/'+username.toLowerCase()),iterations:600000},key,256)
   const proof=Array.from(new Uint8Array(bits),v=>v.toString(16).padStart(2,'0')).join('')
   const result=await identityRequest(op,{name:username,proof})
   top.setEchoUser(result)
   if(remove)localStorage.removeItem('webScores:'+user.id)
  }catch(e){failure(e)}finally{root.querySelectorAll('button').forEach(b=>b.disabled=false)}
 }
}
async function showPrivateAccess(root,tabs,status,user){
 let timer
 const account=user.id
 const active=()=>root.isConnected&&tabs.isConnected&&top.echoUser?.id===account
 const bar=document.createElement('div')
 bar.className='epTabs'
 const add=(name,fn)=>{
  const b=document.createElement('button');b.type='button';b.textContent=name
  b.onclick=async()=>{b.disabled=true;try{await fn()}catch{if(active())status.textContent='连接失败，请稍后再试。'}finally{b.disabled=false}}
  bar.append(b)
 }
 let refreshing=false
 async function refresh(op='access'){
  if(refreshing||!active())return
  clearTimeout(timer)
  refreshing=true
  try{
   const state=await identityRequest(op)
   if(!active())return
   bar.replaceChildren()
   if(!state?.allowed){
    if(bar.isConnected){bar.remove();status.textContent='当前账号使用公网。'}
    return
   }
   root.insertBefore(bar,status)
   if(state.room&&/^[a-f0-9]{48}$/.test(state.room.door)&&/^[a-f0-9]{64}$/.test(state.room.claim)){
    status.textContent='开房已获准，请在 '+new Date(state.room.until).toLocaleTimeString()+' 前进入。'
    add('进入私房',async()=>{
     const fresh=await identityRequest('access')
     if(!active())return
     if(!fresh?.room||fresh.room.rid!==state.room.rid)return refresh()
     top.location.assign('/enter/'+state.room.door+'#'+state.room.claim)
    })
   }else if(state.pending){
    status.textContent='已申请开私房，等待管理员确认。申请保留至 '+new Date(state.pending).toLocaleTimeString()+'。'
    add('查看进度',()=>refresh());add('取消申请',()=>refresh('cancel'))
    clearTimeout(timer);timer=setTimeout(()=>{if(active()&&bar.isConnected&&bar.querySelector('button')?.textContent==='查看进度'&&root.closest('dialog')?.open)refresh().catch(()=>{})},11000)
   }else{
    status.textContent='已获私服权限。平时使用公网，需要时可申请开私房。'
    add('申请开私房',()=>refresh('request'))
   }
  }finally{refreshing=false}
 }
 await refresh()
}
