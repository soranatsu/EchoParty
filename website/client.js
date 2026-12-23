// Socket adapter shared by both retained views. Opening the bare URL always
// creates a private room. Only the invitation route attempts to join a room.
const webRoom=(()=>{
 if(parent!==window)return parent.webRoomBridge
 let ws,seq=0,number,created,connected=false,retries=0,accept
 const events={},acks=new Map(),ready=new Promise(resolve=>accept=resolve)
 const fire=(k,...args)=>{for(const fn of events[k]||[])fn(...args)}
 const codec=(k,v)=>Object.prototype.toString.call(v)==='[object ArrayBuffer]'?{bytes:btoa(String.fromCharCode(...new Uint8Array(v)))}:v
 function emit(op,args,ms){
  const fn=typeof args.at(-1)==='function'?args.pop():null
  const k=fn?++seq:0
  if(fn){
   const timer=setTimeout(()=>{acks.delete(k);fn(ms?Error('timeout'):false)},ms||9000)
   acks.set(k,(...v)=>{clearTimeout(timer);if(ms)fn(null,...v);else fn(...v)})
  }
  if(ws.readyState===1&&(!['voice','opus','screenVoice'].includes(op)||ws.bufferedAmount<12000))ws.send(JSON.stringify([op,k,...args],codec))
 }
 const api={get connected(){return connected},get volatile(){return this},io:{engine:{transport:{name:'websocket'}}},
 on(k,fn){(events[k]??=[]).push(fn);return this},emit(k,...v){emit(k,v)},connect(){},
 timeout(ms){return {emit:(k,...v)=>emit(k,v,ms),emitWithAck:(k,...v)=>new Promise((res,rej)=>emit(k,[...v,(e,x)=>e?rej(e):res(x)],ms))}}}
 function open(code){
  const n=code||String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000)
  ws=new WebSocket('wss://'+location.host+'/web-channel/'+n)
  ws.onopen=()=>ws.send(JSON.stringify(['hello',code?'join':'new']))
  ws.onmessage=e=>{
   const [op,...v]=JSON.parse(e.data)
   if(op==='hello'){
    const [name,num,isNew]=v
    number=num;created=isNew;connected=true
    window.welcome={name,guide:window.webGuide,lan:[],host:false,external:false}
    history.replaceState(null,'',created?'/':'/?room='+number)
    accept();setTimeout(()=>fire('connect'),50);return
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
  ws.onclose=e=>{
   if(!connected&&e.code===4001&&retries++<5)return open()
   connected=false;fire('disconnect','io server disconnect')
   const box=document.createElement('div')
   box.style='position:fixed;inset:0;display:grid;place-content:center;text-align:center;z-index:99999;background:#100d20ee;color:white'
   box.innerHTML='<h2>'+(e.code===4003?'房间已满':e.code===4004?'房间已关闭':'连接已中断')+'</h2><a style="color:#ff91c0" href="/">返回我的房间</a>'
   document.body.append(box)
  }
 }
 const code=new URLSearchParams(location.search).get('room')
 open(/^[1-9]\d{5}$/.test(code)?code:null)
 return window.webRoomBridge={ready,api,get number(){return number},get created(){return created}}
})()
function io(){return webRoom.api}
const webFetch=window.fetch.bind(window)
window.fetch=(url,...args)=>{
 if(url==='/history')return Promise.resolve(new Response(localStorage.getItem(scoreKey())||'[]'))
 if(typeof url==='string'&&url.startsWith('/')&&!url.startsWith('//'))return webFetch('/web-api'+url,...args)
 return webFetch(url,...args)
}
function webInvite(){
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
 const input=$('webCode');input.focus()
 input.oninput=async()=>{
  const n=input.value.replace(/\D/g,'');input.value=n
  $('webNote').textContent=''
  if(n.length!==6)return
  if(n===String(webRoom.number)){$('webNote').textContent=L('你已在这个房间','已在此房間','入室済み','Already here');return}
  try{
   const r=await webFetch('/web-channel/'+n,{method:'POST'})
   if(input.value!==n||!dialog.open)return
   if(r.ok)return top.location.replace('/?room='+n)
   const lookup=await webFetch('/lookup',{method:'POST',headers:{'x-echo':'join'},body:n})
   if(lookup.ok&&dialog.open&&input.value===n){const {go}=await lookup.json();if(/^[a-f0-9]{48}$/.test(go))return top.location.replace('/enter/'+go)}
   $('webNote').textContent=L('房间未开放，请核对六位号。','請核對房號','番号を確認してください','Check room number')
  }catch{if($('webNote'))$('webNote').textContent='连接失败，请重试'}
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
