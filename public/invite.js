let shareProvider='',entryInfo={}
function showNumber(n){
 if(a?.privateLine)n=a.privateLine.number
 const badge=$('code')
 badge.textContent=n?'#'+n:''
 badge.hidden=!n
 badge.style.cursor='pointer'
 badge.title=L('复制房间号','複製房號','番号をコピー','Copy room number')
 badge.onclick=()=>copyInvite(n)
}
async function copyInvite(text){
 try{await navigator.clipboard.writeText(text);toast(L('已复制','已複製','コピーしました','Copied'))}
 catch{toast(text)}
}
function refreshEntry(data){
 publicLink=data.url||'';shareProvider=data.provider||'';entryInfo=data
 if(data.number&&a)showNumber(data.number)
}
function bindNumber(){
 if(typeof bindPrivate==='function')bindPrivate()
 s.on('roomNumber',value=>{
  if(!a||!hall.active())return
  a.number=value;showNumber(value)
  if(hostMode&&value&&!opening)remoteCall('status').then(data=>{
   refreshEntry(data);updateOnline()
   if(dialog.open&&$('stopShare')&&publicLink)shareRoom(publicLink)
  }).catch(()=>{})
 })
}
let hostMode=false,externalGuest=false,publicLink='',opening=false,checkedRoom='',lastVoice=0,noteRange=[52,74],lastCorrection=0
async function remoteCall(op){
 const r=await fetch('/remote/'+op,{method:'POST',headers:{'content-type':'application/json','x-echo':'host'},body:JSON.stringify({code:a.code})})
 if(!r.ok)throw Error(String(r.status))
 return r.json()
}
function updateOnline(){
 if(a?.privateLine&&typeof paintPrivate==='function')return paintPrivate(a.privateLine)
 let b=$('online');b.hidden=!hostMode||me!==(a.owner||a.people[0])
 let join=$('publicJoin')
 if(!join&&hostMode&&!externalGuest){
  join=document.createElement('button')
  join.id='publicJoin'
  join.type='button'
  join.onclick=()=>{
   const bridge=top.echoMac||top.chrome?.webview
   if(bridge)bridge.postMessage('echoparty-join')
   else window.open('https://echoparty.pages.dev/join','_blank','noopener,noreferrer')
  }
  b.before(join)
 }
 if(join){
  join.hidden=!hostMode||externalGuest
  join.textContent=L('加入房间','加入房間','参加','Join')
  join.title=L('输入朋友的六位房号','輸入朋友的六位房號','6 桁の番号で参加','Enter a six-digit room number')
 }
 if(b.hidden)return
 if(checkedRoom!==a.code){
 checkedRoom=a.code
 remoteCall('status').then(data=>{if(!opening){refreshEntry(data);updateOnline()}}).catch(()=>{})
 }
 b.disabled=opening
 b.innerHTML=label(opening?'loader-circle':publicLink?'radio':'globe',opening?L('连接中','連接中','接続中','Connecting'):publicLink?L('远程邀请','遠端邀請','招待','Share room'):L('一键开房','一鍵開房','部屋を公開','Go online'))
 b.title=L('通过已配置的中继创建 HTTPS 邀请','建立 HTTPS 邀請','HTTPS 招待を作成','Create an HTTPS invitation')
 b.onclick=async()=>{
 if(publicLink)return shareRoom(publicLink)
 opening=true;updateOnline()
 if(!playing||a?.mode==='watch')modal(L('正在开启远程房间','連接緊','接続中','Connecting'),'<div class="connecting"></div><p>'+L('正在检查公网连接。关掉面板后仍会继续，播放不会暂停。','檢查緊連線，可以繼續唱。','閉じても接続を続けます。','Checking reachability. You can close this panel and keep singing.')+'</p>')
 try{
 let result=await remoteCall('open')
 if(!result.url)throw Error('503')
 refreshEntry(result)
 if(dialog.open&&body.querySelector('.connecting'))shareRoom(publicLink)
 else toast(L('房间已就绪，点击远程邀请','可以邀請朋友','招待できます','Room ready to share'))
 }catch(e){
 let msg=e.message==='502'?L('自建中继未连通，请检查域名、证书和密钥。仍可使用局域网。','請檢查自建中繼','中継サーバーを確認してください','Check your relay domain, certificate and key.'):e.message==='409'?L('本机已有另一个远程房间','已有房間','別の部屋が公開中','Another room is online'):L('公网连接未就绪，可重试。本地房间照常使用。','連線失敗，可重試。','再試行してください。','Link unavailable. Retry or sing locally.')
 if(dialog.open&&body.querySelector('.connecting')){
  modal(L('远程房间未开启','房間未開啟','接続失敗','Connection failed'),'<p>'+esc(msg)+'</p><div class="row"><button id="retryLink" class="primary">'+L('重新连接','重新連接','再接続','Reconnect')+'</button><button id="useLan">'+L('局域网邀请','區網邀請','LAN 招待','LAN invite')+'</button></div>')
  $('retryLink').onclick=()=>b.click();$('useLan').onclick=lanInvite
 }else toast(msg)
 }finally{opening=false;updateOnline();icons()}
 }
 icons()
}
setInterval(async()=>{
 if(!hall.active()||!publicLink||!hostMode||!s?.connected)return
 try{if(!(await remoteCall('status')).url){publicLink='';updateOnline();if($('stopShare'))dialog.close();toast(L('远程邀请已结束','邀請已完','招待終了','Sharing ended'))}}catch{}
},15000)
function shareRoom(url){
 modal(a?.mode==='watch'?L('邀请朋友一起看','邀請朋友一齊睇','一緒に観る','Invite to watch'):L('邀请朋友一起唱','邀請朋友一齊唱','友達を招待','Invite friends'),'<img id="qr"><input id="publicURL" readonly><div class="row"><button id="sendLink" class="primary">'+icon('copy')+L('复制链接','複製連結','コピー','Copy link')+'</button><button id="stopShare">'+L('关闭远程房间','關閉遠端','公開終了','Stop sharing')+'</button></div><p>'+L('朋友扫码用浏览器加入。请只分享给信任的人，浏览器会尝试点对点直连。保持主机运行，关闭远程房间会断开远程访客。','掃碼入房，關閉會中斷遠端連線。','ブラウザで参加。公開終了時にリモート接続は切れます。','Anyone with the link can join in a browser. Keep the host running. Stopping disconnects remote guests.')+'</p>')
 if(shareProvider&&!externalGuest){
 const badge=document.createElement('small');badge.textContent=shareProvider+' · '+L('已连接','已連線','接続済み','Connected')
 $('publicURL').before(badge)
 }
 $('publicURL').value=url;$('qr').src='/qr?url='+encodeURIComponent(url)
 $('sendLink').onclick=async()=>{try{await navigator.clipboard.writeText(url);toast('✓')}catch{$('publicURL').select()}}
 if(externalGuest){$('stopShare').remove();body.querySelector('p').textContent=L('持链接者可以加入当前房间。','有連結就可以加入。','リンクで参加できます。','Anyone with the link can join.');return}
 if(entryInfo.fixed&&entryInfo.number&&entryInfo.url===url)entryChoices(url)
 $('stopShare').onclick=async()=>{await remoteCall('stop');refreshEntry({});showNumber('');updateOnline();dialog.close()}
}
function switchHall(path){
 if(opening||a?.owner!==me||!hall.active())return
 s.timeout(5000).emit('switchMode',path?'watch':'ktv',(err,ok)=>{
  if(err||!ok)toast(L('切换失败，请检查房间连接','請檢查連線','接続を確認してください','Check your room connection'))
 })
}

async function lanInvite(){
 const cinema=a.mode==='watch'
 const call=async(op,ip)=>{
  const res=await fetch('/lan/'+op,{method:'POST',headers:{'content-type':'application/json','x-echo':'host'},body:JSON.stringify({code:a.code,ip})})
  if(!res.ok)throw Error(String(res.status))
  return res.json()
 }
 modal(L('同一局域网邀请','同一區網邀請','LAN 招待','LAN invitation'),'<div id="localInvite"></div>')
 const panel=$('localInvite')
 const online=L('改用公网邀请','用公網邀請','リモート招待','Use remote invitation')
 const local=L('本机浏览器','本機瀏覽器','この端末','This PC')
 const create=L('开启局域网邀请','開啟區網邀請','LAN を開く','Enable LAN invitation')
 const stop=L('关闭局域网邀请','關閉區網邀請','LAN を閉じる','Stop LAN invitation')
 const copyUrl=async url=>{try{await navigator.clipboard.writeText(url);toast('✓')}catch{toast(url)}}
 function render(info){
  if(!panel.isConnected)return
  const options=info.adapters||[],url=info.url
  const hint=L('选择与朋友同一 Wi-Fi 或有线网络的网卡。仅在可信网络开启。','請揀同一網絡嘅網卡。','同じネットワークのアダプターを選択してください。','Select an adapter on the same trusted network.')
  const note=L('局域网使用本机证书，手机可能提示证书不受信任，或限制开麦。手机连不上时，检查网络是否隔离和 Windows 专用网络防火墙，或改用公网邀请。','本機憑證可能影響開咪，可改用公網。','証明書でマイクが使えない場合はリモート招待を利用してください。','The local certificate may limit microphone access. Check network isolation and firewall settings or use a remote invite.')
  panel.innerHTML=(url?'<img id="qr"><input id="lanURL" readonly><div class="row"><button id="copy" class="primary">'+L('复制链接','複製連結','コピー','Copy link')+'</button><button id="stopLAN">'+stop+'</button></div><p>'+note+'</p>':options.length?'<p>'+hint+'</p><select id="adapter">'+options.map(item=>'<option value="'+esc(item.ip)+'">'+esc(item.name)+' · '+esc(item.ip)+'</option>').join('')+'</select><button class="primary" id="openLAN">'+create+'</button>':'<p>'+L('未检测到可用的 IPv4 网卡','未有網卡','アダプターなし','No IPv4 adapter available')+'</p>')+
   '<div class="row"><button id="goRemote">'+online+'</button><button id="onPC">'+local+'</button></div>'
  $('onPC').onclick=()=>cinema?inviteLocal(true):showInvite(true)
  $('goRemote').onclick=()=>{dialog.close();$('online').click()}
  const run=async(button,op,ip)=>{
   button.disabled=true
   try{render(await call(op,ip))}catch{button.disabled=false;toast(L('网卡暂不可用，请重新选择','請重選網卡','接続できません','Adapter unavailable'))}
  }
  if(url){
   const status=document.createElement('small');status.style.color='#8defde'
   $('lanURL').before(status)
   const count=n=>status.textContent=L('本机 HTTPS 自检通过 · 已连接 ','本機 HTTPS 正常 · 已連接 ','HTTPS 確認済み · 接続中 ','Local HTTPS checked · connected ')+n
   count(info.online)
   async function poll(){
    if(!status.isConnected||!dialog.open)return
    try{
     const update=await call('status')
     if(!status.isConnected||!dialog.open)return
     if(update.url!==url)return render(update)
     count(update.online)
    }catch{status.textContent=L('网络有变化，请重新打开邀请','請重新開啟邀請','招待を開き直してください','Reopen this invitation')}
    setTimeout(poll,3500)
   }
   setTimeout(poll,3500)
   $('lanURL').value=url;$('copy').onclick=()=>copyUrl(url)
   $('qr').src='/qr?url='+encodeURIComponent(url);$('stopLAN').onclick=e=>run(e.currentTarget,'stop')
  }else{
   if(options.length)$('openLAN').onclick=e=>run(e.currentTarget,'open',$('adapter').value)
   const refresh=document.createElement('button')
   refresh.textContent=L('刷新网卡','刷新網卡','再検出','Refresh network')
   refresh.onclick=e=>run(e.currentTarget,'status')
   panel.querySelector('.row').before(refresh)
  }
 }
 try{render(await call('status'))}catch(e){
  if(panel.isConnected)panel.textContent=e.message==='409'?L('请先关闭另一房间的局域网邀请','另一房間已開啟','別の部屋で使用中','Another room is using LAN'):L('请退出旧版后重新打开 EchoParty，再开启局域网邀请。','請重開程式','再起動してください','Restart EchoParty to enable LAN invitations.')
 }
}
function entryChoices(url){
 const panel=document.createElement('section')
 panel.className='entryChoices'
 const one=L('本次邀请','今次邀請','今回のみ','One time'),fixed=L('固定邀请','固定邀請','固定リンク','Repeat invite')
 const header=L('六位房间号','六位房號','ルーム番号','Room number')
 panel.innerHTML='<div class="roomKey"><div><small style="display:block">'+header+'</small><button id="copyNumber"></button></div><button id="copySite">'+L('复制网址和房号','複製網址同房號','URL と番号をコピー','Copy site & number')+'</button></div><div class="linkTabs"><button id="once">'+one+'</button><button id="permanent">'+fixed+'</button></div>'
 $('qr').before(panel)
 $('copyNumber').textContent=entryInfo.number
 $('copyNumber').onclick=()=>copyInvite(entryInfo.number)
 $('copySite').onclick=()=>copyInvite('EchoParty  '+entryInfo.website+'\n'+header+'  '+entryInfo.number)
 const note=body.querySelector('p')
 const renew=document.createElement('button')
 renew.id='renewLink';renew.textContent=L('更换固定链接','更換固定連結','リンクを更新','Replace fixed link')
 note.after(renew)
 const select=stable=>{
  const value=stable?entryInfo.fixed:url
  $('publicURL').value=value;$('qr').src='/qr?url='+encodeURIComponent(value)
  $('once').setAttribute('aria-pressed',!stable);$('permanent').setAttribute('aria-pressed',stable)
  $('sendLink').onclick=()=>copyInvite(value)
  renew.hidden=!stable
  note.textContent=stable?
   L('收藏后可免房号直达。你用同一身份再次开房时，持此链接的人也能进入。仅分享给信任的朋友。','同一身份再開房，持連結嘅人可以直接入房。','次回も同じアカウントで開くと、このリンクで入れます。','This link works again when you host under the same profile. Share only with trusted friends.'):
   L('输入正确房号、扫码或打开链接即可加入，无需确认。关闭远程房间后，本次链接和房号失效。','輸入房號或掃碼即入，關房後失效。','番号、QR、リンクで直接参加。終了時に失効します。','The number and this link grant immediate access until you stop sharing.')
 }
 $('once').onclick=()=>select(false);$('permanent').onclick=()=>select(true)
 renew.onclick=async()=>{
  if(!confirm(L('更换后旧固定链接失效。已进房的朋友不受影响。','更換後舊連結失效。','古いリンクを無効にしますか？','Invalidate the old fixed link? Current guests stay connected.')))return
  renew.disabled=true
  try{refreshEntry(await remoteCall('rotate'));select(true)}
  catch{toast(L('请重新打开邀请','請重新邀請','再試行','Reopen invitation'))}
  finally{renew.disabled=false}
 }
 select(false)
}
