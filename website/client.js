// Socket adapter shared by both retained views. Opening the bare URL always
// creates a private room. Only the invitation route attempts to join a room.
const webRoom=(()=>{
 if(parent!==window)return parent.webRoomBridge
 let dispatch,promote,ws,seq=0,number,created,connected=false,accept
 let joinRevision=0
 const events={},acks=new Map(),ready=new Promise(resolve=>accept=resolve)
 const fire=(k,...args)=>{for(const fn of events[k]||[])fn(...args)}
 const codec=(k,v)=>Object.prototype.toString.call(v)==='[object ArrayBuffer]'?{bytes:btoa(String.fromCharCode(...new Uint8Array(v)))}:v
 function emit(op,args,ms){
  const fn=typeof args.at(-1)==='function'?args.pop():null
  const k=fn?++seq:0
  if(fn){
   const join=op==='join'?++joinRevision:0
   const stale=()=>join&&(join!==joinRevision||!connected)
   const timed=ms&&(op==='bridgePing'||op==='syncPing')?ws:null
   // Inbound voice or chat can continue after an uplink stalls. Only a return
   // trip (acknowledged clock request or bridge pong) proves both directions.
   const proof=confirmed
   const check=timed&&ticket?setTimeout(()=>{
    if(timed===ws&&connected&&proof===confirmed)probe(3200)
   },Math.min(1800,ms*.75)):null
   const timer=setTimeout(()=>{
    clearTimeout(check);acks.delete(k)
    if(!stale())fn(ms?Error('timeout'):false)
   },ms||9000)
   acks.set(k,(...v)=>{
    clearTimeout(check);clearTimeout(timer)
    if(timed&&timed===ws)returned()
    if(stale())return
    if(ms)fn(null,...v);else fn(...v)
   })
  }
  if(dispatch)return dispatch(op,k,args)
  if(ws?.readyState===1&&(!['voice','opus','screenVoice'].includes(op)||ws.bufferedAmount<12000))ws.send(JSON.stringify([op,k,...args],codec))
 }
 const api={get recovery(){return recovery},retryLink:()=>resume(),get connected(){return connected},get volatile(){return this},io:{engine:{transport:{name:'websocket'}}},
 on(k,fn){(events[k]??=[]).push(fn);if(k==='connect'&&connected)queueMicrotask(()=>{if(connected)fn()});return this},emit(k,...v){emit(k,v)},connect(){},
 timeout(ms){return {emit:(k,...v)=>emit(k,v,ms),emitWithAck:(k,...v)=>new Promise((res,rej)=>emit(k,[...v,(e,x)=>e?rej(e):res(x)],ms))}}}
 // Only this tab can resume its seat. Never put the ticket in a URL or Web Storage.
 let ticket='',hostFrame,hostEnded,userName='',waiting=0,restoreUntil=0,attempt=0
 let retryTimer,checkTimer,deadTimer,trying=null,lastPacket=0,abandon=false,overlay
 let interrupted=false,cancelDial,confirmed=0
 const recovery={state:'online',attempt:0}
 function status(state){
  Object.assign(recovery,{state,attempt});fire('linkStatus',state)
 }
 function notice(text,failed=false){
  if(!overlay){
   overlay=document.createElement('div')
   overlay.style='position:fixed;inset:0;display:grid;place-content:center;text-align:center;gap:16px;z-index:99999;background:#100d20ee;color:white'
   document.body.append(overlay)
  }
  overlay.textContent=text
  if(failed)for(const [label,url] of [['重新加入该房间','/?room='+code],['返回我的房间','/']]){
   const a=document.createElement('a');a.href=url;a.textContent=label;a.style.color='#ff91c0';overlay.append(a)
  }
 }
 function clearLink(){
  clearTimeout(retryTimer);clearTimeout(checkTimer);clearTimeout(deadTimer);deadTimer=null
  cancelDial?.()
 }
 function muteLink(){
  if(!created&&connected){
   connected=false;fire('disconnect','transport close')
  }
 }
 function endRoom(reason){
  clearLink()
  const old=ws;ws=null;ticket='';restoreUntil=waiting=attempt=0
  if(old){old.onclose=null;old.close()}
  if(created){
   status('online')
   hostEnded();return
  }
  status('closed')
  if(userName){connected=false;fire('disconnect','io server disconnect')}
  notice(reason===4003?'房间已满':reason===4004?'房间已关闭，请房主重新邀请':reason===4005||reason===4006?'原席位已失效，请重新加入':'连接中断，请检查网络后重试',true)
 }
 function returned(){
  confirmed++;clearTimeout(deadTimer);deadTimer=null
 }
 function probe(timeout=7500){
  if(!ticket||abandon||!ws||deadTimer)return
  const socket=ws
  if(socket.readyState!==1)return lost(socket,1006)
  try{socket.send('ep:ping')}catch{return lost(socket,1006)}
  deadTimer=setTimeout(()=>{if(socket===ws)lost(socket,1006)},timeout)
 }
 function heartbeat(wait=16000){
  clearTimeout(checkTimer)
  if(!ws||!ticket||abandon)return
  checkTimer=setTimeout(()=>{
   const idle=Date.now()-lastPacket
   // A burst of traffic right before the timer must not buy another full
   // idle interval. Idle auto-pongs do not wake the room service.
   if(idle>=15990){probe();heartbeat()}
   else heartbeat(Math.min(16000,16000-idle))
  },wait)
 }
 function bindSocket(socket){
  ws=socket;trying=null;lastPacket=Date.now()
  socket.onclose=e=>lost(socket,e.code)
  socket.onmessage=e=>{
   if(ws!==socket)return
   lastPacket=Date.now()
   if(e.data==='ep:pong')return returned()
   try{
    const msg=JSON.parse(e.data)
    if(created)return hostFrame(msg)
    if(msg[0]==='hostWaiting'){
     clearTimeout(deadTimer);deadTimer=null
     waiting=Date.now()+68000;status('host');muteLink()
     clearTimeout(retryTimer)
     retryTimer=setTimeout(()=>endRoom(4005),68000)
    }else if(msg[0]==='hostBack'){
     clearTimeout(retryTimer);waiting=0;status('online')
     if(!connected){connected=true;fire('connect')}
    }else if(connected)receive(msg)
   }catch{}
  }
  heartbeat()
 }
 function lost(socket,reason){
  if(ws!==socket||abandon)return
  ws=null;socket.onclose=null;socket.close(4101,'Interrupted')
  clearTimeout(deadTimer);deadTimer=null;clearTimeout(checkTimer)
  if(!ticket||[4003,4004,4005,4006,1008].includes(reason))return endRoom(reason)
  restoreUntil=waiting||Date.now()+62000;waiting=0;attempt=0
  status('retry');muteLink();retry()
 }
 function retry(){
  clearTimeout(retryTimer)
  if(abandon||ws||trying||!restoreUntil)return
  const left=restoreUntil-Date.now()
  if(left<=0)return endRoom(4005)
  const delay=Math.min(5500,500*2**Math.min(4,attempt))*(.76+.48*Math.random())
  retryTimer=setTimeout(resume,Math.min(left,delay))
 }
 function resume(){
  if(abandon||ws||trying||!restoreUntil)return
  clearTimeout(retryTimer)
  if(restoreUntil<=Date.now())return endRoom(4005)
  if(!navigator.onLine){retryTimer=setTimeout(resume,2000);return}
  attempt++;status('retry')
  let socket
  try{socket=trying=new WebSocket('wss://'+location.host+'/web-channel/'+number+'?via=bridge&resume=1')}
  catch{return retry()}
  const timer=setTimeout(()=>fail(1006),Math.min(8500,Math.max(100,restoreUntil-Date.now())))
  // A stalled TCP dial is different from waiting for a reply on an open
  // route. Try a fresh dial once, retaining the normal deadline on retries.
  const firstDial=attempt===1?setTimeout(()=>{if(socket.readyState===0)fail(1006)},4500):null
  function release(){
   clearTimeout(firstDial);clearTimeout(timer);trying=null;cancelDial=null
   socket.onclose=socket.onopen=socket.onmessage=null
  }
  cancelDial=()=>{release();socket.close(4101,'Interrupted')}
  function fail(reason){
   if(socket!==trying)return
   cancelDial()
   if([4004,4005,4006,1008].includes(reason))endRoom(reason)
   else retry()
  }
  socket.onopen=()=>socket.send(JSON.stringify(['resume',ticket]))
  socket.onclose=e=>fail(e.code)
  socket.onmessage=e=>{
   if(socket!==trying)return
   let msg
   try{msg=JSON.parse(e.data)}catch{return fail(1006)}
   const ok=created?msg[0]==='restored'&&msg[1]===number:
    msg[0]==='hello'&&msg[1]===userName&&msg[2]===number&&msg[3]===false
   if(!ok)return fail(4005)
   release();attempt=restoreUntil=0;bindSocket(socket);status('online')
   if(created){hostFrame(msg);hall.shared.time?.start()}
   else {connected=true;fire('connect')}
  }
 }
 function wake(){
  if(restoreUntil)return resume()
  if(Date.now()-lastPacket>=1500)probe()
 }
 addEventListener('offline',()=>{
  if(abandon||!ticket)return
  interrupted=true
  // A half-built socket cannot move to a new network. An established one
  // may survive a brief switch, so don't evict its guest without a probe.
  if(trying){cancelDial();retry()}
 })
 addEventListener('online',()=>{
  if(!interrupted)return wake()
  interrupted=false
  if(restoreUntil)return resume()
  if(abandon||!ws)return
  clearTimeout(deadTimer);deadTimer=null
  probe(3000)
 })
 addEventListener('pageshow',e=>{if(e.persisted)wake()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)wake()})
 addEventListener('pagehide',e=>{
  if(e.persisted)return
  abandon=true;clearLink()
  if(ws?.readyState===1){ws.send('["leave"]');ws.close(1000,'Left')}
 })
 function open(code,tries=0){
  const hint=!tries&&new URLSearchParams(location.search).get('via')==='bridge'
  notice(tries?'正在重新连接原房间…':'正在连接房间…')
  let socket,timer,finished=false
  function fail(reason){
   if(finished)return
   finished=true;clearTimeout(timer)
   if(socket){socket.onmessage=socket.onopen=socket.onclose=null;socket.close()}
   if(reason===4010&&tries<12){
    notice('房主正在重连，恢复后会自动进入…')
    setTimeout(()=>open(code,tries+1),Math.min(6200,1800+tries*650));return
   }
   if(![4001,4003,4004,1008].includes(reason)&&tries<2){
    setTimeout(()=>open(code,tries+1),500*(tries+1));return
   }
   endRoom(reason)
  }
  try{socket=new WebSocket('wss://'+location.host+'/web-channel/'+code+(hint?'?via=bridge':''))}
  catch{return fail(1006)}
  timer=setTimeout(()=>fail(1006),10000)
  socket.onopen=()=>socket.send(JSON.stringify(['hello','join',2]))
  socket.onmessage=e=>{
   let msg
   try{msg=JSON.parse(e.data)}catch{return fail(1006)}
   if(msg[0]!=='hello'||String(msg[2])!==code||msg[3]!==false)return fail(1008)
   clearTimeout(timer);overlay?.remove();overlay=null
   ticket=msg[4]||'';userName=msg[1]
   bindSocket(socket);receive(msg)
  }
  socket.onclose=e=>fail(e.code)
 }
  function receive(message){
   const [op,...v]=message
   if(op==='hello'){
    const [name,num,isNew]=v
    number=num;created=isNew;connected=true
    window.welcome={name,guide:window.webGuide,lan:[],host:false,external:false}
    history.replaceState(null,'',created?'/':'/?room='+number)
    accept();fire('connect');return
   }
   if(op==='ack'){const k=v.shift();acks.get(k)?.(...v);acks.delete(k);return}
   if(op==='voice'||op==='opus'||op==='screenVoice'){
    const j=op==='opus'?2:1
    if(typeof v[j]?.bytes!=='string'||v[j].bytes.length>6000)return
    try{v[j]=Uint8Array.from(atob(v[j].bytes),c=>c.charCodeAt(0)).buffer}catch{return}
   }
   if(op==='done'&&v[0]?.by===window.welcome.name)try{
    const rows=JSON.parse(localStorage.getItem(scoreKey())||'[]')
    localStorage.setItem(scoreKey(),JSON.stringify([v[0],...rows].slice(0,40)))
   }catch{}
   fire(op,...v)
  }
 /* PERSONAL */
 const code=new URLSearchParams(location.search).get('room')
 if(/^[1-9]\d{5}$/.test(code))open(code);else personal()
 return window.webRoomBridge={ready,api,invite:()=>number?Promise.resolve(number):promote(),get number(){return number},get created(){return created}}
})()
function io(){return webRoom.api}
const webFetch=window.fetch.bind(window)
window.fetch=(url,...args)=>{
 if(url==='/history')return Promise.resolve(new Response(localStorage.getItem(scoreKey())||'[]'))
 if(typeof url==='string'&&url.startsWith('/')&&!url.startsWith('//'))return webFetch('/web-api'+url,...args)
 return webFetch(url,...args)
}
async function webInvite(){
 const button=$('invite')
 if(button.disabled)return
 button.disabled=true
 try{await webRoom.invite()}catch{return toast(L('开房暂不可用，仍可单人使用，请稍后重试','請稍後重試','再試行してください','Unable to host. Please retry.'))}
 finally{button.disabled=false}
 if(!webRoom.number||!hall.active())return
 const code=webRoom.number,url=location.origin+'/?room='+code
 modal(L('邀请朋友','邀請朋友','招待','Invite'),'<h2 style="text-align:center;letter-spacing:.18em">'+code+'</h2><canvas id="webQr" style="margin:auto;display:block;border-radius:12px"></canvas><button class="primary" id="webCopy">'+L('复制邀请链接','複製連結','リンクをコピー','Copy invitation')+'</button><p>'+L('请保持房主页面打开，关闭后房间解散。','請保持頁面開啟','この画面を閉じると終了します','Keep this tab open to host.')+'</p>')
 webQR.toCanvas($('webQr'),url,{width:186})
 $('webCopy').onclick=()=>copyInvite(url)
}
function webButtons(){
 const b=$('online')
 const owner=webRoom.created,invite=$('invite')
 $('code').dataset.role=owner?L('我的房间','我的房間','自分の部屋','My room'):L('当前房间','目前房間','参加中','Room')
 b.hidden=false;b.classList.remove('primary');b.textContent=L('加入房间','加入房間','入室','Join')
 b.title=b.textContent;b.setAttribute('aria-label',b.title)
 invite.classList.add('primary')
 if(invite.nextElementSibling!==b)invite.after(b)
 const other=L('去朋友的房间','去朋友的房間','友達の部屋へ','Visit another room')
 b.onclick=enterOther
 function enterOther(){modal(other,'<p>'+L('填完六位房号后自动进入。','填完六位房號後自動進入。','6桁で自動入室します。','Enter six digits to switch automatically.')+(owner?L('切换后当前房间会解散。','切換後目前房間會解散。','現在の部屋は終了します。',' This closes your room.'):'')+'</p><input id="webCode" inputmode="numeric" maxlength="6" placeholder="000000" style="text-align:center;font-size:28px;letter-spacing:.2em"><p id="webNote"></p>')
 const input=$('webCode'),note=$('webNote')
 input.focus()
 const retry=document.createElement('button')
 retry.hidden=true;retry.textContent='重试';note.after(retry)
 let current
 dialog.addEventListener('close',()=>current?.abort(),{once:true})
 input.onpaste=e=>{
  const digits=e.clipboardData?.getData('text').normalize('NFKC').match(/(?:^|\D)([1-9]\d{5})(?!\d)/)
  if(digits){e.preventDefault();input.value=digits[1];input.oninput()}
 }
 retry.onclick=()=>input.oninput()
 input.oninput=async()=>{
  current?.abort()
  const control=current=new AbortController()
  const n=input.value.normalize('NFKC').replace(/\D/g,'');input.value=n
  const valid=()=>input.isConnected&&dialog.open&&!control.signal.aborted&&input.value===n
  retry.hidden=true;note.textContent=''
  if(n.length!==6)return
  if(n===String(webRoom.number)){note.textContent=L('你已在这个房间','已在此房間','入室済み','Already here');return}
  note.textContent='正在查找房间…'
  async function check(path,desktop=false){
   const task=new AbortController()
   const cancel=()=>task.abort()
   control.signal.addEventListener('abort',cancel)
   const timer=setTimeout(cancel,7000)
   try{
    const r=await webFetch(path,{method:'POST',headers:{'x-echo':'join'},signal:task.signal,...(desktop?{body:n}:{})})
    const route=r.headers.get('X-Echo-Route')
    if(!r.ok)return {status:r.status,resolved:route==='desktop'}
    if(!desktop&&route!=='desktop')return {url:'/?room='+n+(route==='bridge'?'&via=bridge':'')}
    const {go}=await r.json()
    return typeof go==='string'&&/^[a-f0-9]{48}$/.test(go)?{url:'/enter/'+go}:{status:502,resolved:true}
   }catch{return {status:503}}
   finally{clearTimeout(timer);control.signal.removeEventListener('abort',cancel)}
  }
  let web=await check('/web-channel/'+n)
  for(let i=0;web.status===409&&valid()&&i<10;i++){
   note.textContent='房主正在重连，恢复后会自动进入…'
   await new Promise(done=>setTimeout(done,Math.min(6500,2500+i*900)))
   if(!valid())return
   web=await check('/web-channel/'+n)
  }
  if(!valid())return
  if(web.url)return top.location.replace(web.url)
  if(web.status===409){note.textContent='房主正在重新连接，请稍后重试';retry.hidden=false;return}
  const desk=web.resolved?web:await check('/lookup',true)
  if(!valid())return
  if(desk.url)return top.location.replace(desk.url)
  const codes=[web.status,desk.status]
  if(codes.includes(429)){note.textContent='尝试次数较多，请稍后重试';return}
  retry.hidden=false
  note.textContent=codes.every(c=>c===404||c===410)?'房间未开放，请核对六位号或请房主重新邀请。':'查房超时或服务不可用，请重试或打开房主的邀请链接。'
 }}
 $('invite').hidden=false;$('invite').onclick=webInvite
 const accountName=top.echoUser?.name||L('登录 / 注册','登入 / 註冊','ログイン / 登録','Sign in / Register')
 if($('account').textContent.trim()!==accountName){$('account').innerHTML=label('circle-user-round',accountName);icons()}
 $('account').setAttribute('aria-label',accountName)
 $('account').title=L('本机账号','本機帳號','アカウント','Accounts')
 $('account').onclick=()=>{
  modal('EchoParty','<p>'+esc(me)+' · '+(owner?L('房主','房主','ホスト','Host'):L('访客','訪客','ゲスト','Guest'))+'</p><button class="primary" id="backRoom">'+L('返回当前房间','返回目前房間','部屋へ戻る','Back to room')+'</button>')
  $('backRoom').onclick=()=>{dialog.close()}
  mountIdentity(body)
  addBiliLogin(body)
  if(!owner){
   const fresh=document.createElement('button')
   fresh.textContent=L('离开并新建房间','離開並新建房間','新しい部屋へ','Leave and create room')
   fresh.onclick=()=>top.location.replace('/')
   body.append(fresh)
  }
 }

}

function webSearchFallback(box,term){
 const link=document.createElement('a')
 link.href='https://search.bilibili.com/all?keyword='+encodeURIComponent(term)
 link.target='_blank';link.rel='noopener noreferrer'
 link.style='display:block;color:#86d9ff;margin:10px 0'
 link.textContent=L('去 B 站搜索，复制视频链接回来点播 ↗','去 B 站搜尋 ↗','Bilibili で検索 ↗','Search on Bilibili and paste a video link ↗')
 const panel=box.closest('.sortBili')?.nextElementSibling||document.getElementById('videoResults')||box
 const call=document.createElement('div')
 call.className='webSearchHelp'
 const fill=document.createElement('input')
 fill.placeholder=L('粘贴 B 站链接或 BV 号','貼上 B 站連結','URL または BV','Paste Bilibili link or BV')
 fill.setAttribute('aria-label',fill.placeholder)
 const go=document.createElement('button')
 go.type='button';go.textContent=L('载入视频','載入影片','読み込む','Load video')
 go.onclick=()=>{
  const value=fill.value.trim()
  if(!/BV[a-z0-9]{10}|https?:\/\/b23\.tv\//i.test(value)){fill.focus();return}
  if(document.getElementById('bvForm')){
   $('bv').value=value;$('bvForm').requestSubmit()
  }else songVideoSearch($('results'),value)
 }
 fill.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go.click()}}
 call.ondragover=e=>e.preventDefault()
 call.ondrop=e=>{e.preventDefault();fill.value=e.dataTransfer.getData('text/uri-list')||e.dataTransfer.getData('text/plain');go.click()}
 call.append(link,fill,go)
 panel.querySelector('.webSearchHelp')?.remove()
 panel.prepend(call)
}

function webMusicFallback(box,term){
 const link=document.createElement('a')
 link.href='https://music.163.com/#/search/m/?s='+encodeURIComponent(term)+'&type=1'
 link.target='_blank';link.rel='noopener noreferrer'
 link.textContent=L('在网易云搜索，复制歌曲编号回来点歌 ↗','前往網易雲搜尋 ↗','NetEase で検索 ↗','Search on NetEase and copy song ID ↗')
 link.style='display:block;color:#86d9ff;padding:12px'
 box.append(link)
}
