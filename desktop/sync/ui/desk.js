'use strict'
const $=id=>document.getElementById(id)
const media=$('media'),stage=$('stage')
const demo={source:'/neon.mp3',title:'霓虹之夜',subtitle:'EchoParty Originals',video:false,
  lines:Array.from({length:8},(_,n)=>[4000+n*4000,['让星光落在肩上','让歌声越过海洋','在城市亮起之前','陪我再唱一遍吧'][n%4]])}
const available=new Map([['demo',demo]])
let primary=false,guestOnly=false,expiry,inviteBusy=false,owner=false,connected=false,busy=false,connecting=false,access=false,active=null,room=null,lastSource=null
let drag=false,lastLine=-1,lastTick=0,nextWindow=null,noticeTimer=0,controlTimer=0,pickIndex=0,autoBlocked=false
let retryUntil=0,readyAgain=false,ownerUntil=0,idleUntil=0,rescueTimer=0
const pending=()=>!!(retryUntil||readyAgain||ownerUntil)
let status='等待开房',link=null,lastPing=0,revTicket=0,endedLocally=false
const clock=()=>performance.now()
const mmss=ms=>Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')
const text=(id,word)=>{$(id).textContent=word}
const hide=(id,on)=>{$(id).hidden=!!on}
const locked=()=>room&&!owner&&room.locked
function notice(value,ms=4000){text('message',value);clearTimeout(noticeTimer);if(ms)noticeTimer=setTimeout(()=>text('message',''),ms)}
function updateFill(input){input.style.setProperty('--fill',(input.value/Math.max(1,+input.max)*100)+'%')}
function dispatch(...packet){
  if(link?.readyState===WebSocket.OPEN)link.send(JSON.stringify(packet))
}
function act(action,...args){
  if(!room||busy||locked()||!connected||pending())return
  busy=true;paintButtons()
  clearTimeout(controlTimer)
  controlTimer=setTimeout(()=>{busy=false;paintButtons();notice('等待房间响应超时，请检查网络。')},5200)
  dispatch(action,room.revision,...args)
}
function releaseAction(){
  clearTimeout(controlTimer);busy=false
}
function setIcon(id,name){const e=$(id).querySelector('i');if(e.dataset.icon!==name){e.dataset.icon=name;paint(e,name)}}
function label(id,word){$(id).querySelector('span').textContent=word}
let sharing='off',publicN='',privateN=''
function numberPanel(){
 hide('optin',!access||!owner||connected||connecting)
 if(!connected||!owner)return
 const ready=sharing==='ready'&&!!publicN,waiting=sharing==='waiting'
 text('codeLabel',ready?'已授权账号 · 六位房号':waiting?'正在核对公开房号':'未开启房号加入')
 const label=ready?publicN:'— — — — — —'
 text('code',label);$('code').setAttribute('aria-label',ready?'房间号 '+publicN:'未开放')
 hide('shareCopy',!ready)
 text('switchShare',waiting?'取消房号加入':ready?'关闭房号加入并断开网页访客':'开启房号加入')
 $('switchShare').disabled=pending()
 if(!pending())text('roomHint',ready?'朋友需先登录获授权的网页账号，再输入此房号。':waiting?'朋友可在公开网页的「加入房间」输入号码。':sharing==='failed'||sharing==='collision'?'房号服务暂不可用。请稍后重试。':'房号已关闭。内部核对号 '+privateN)
}
$('switchShare').onclick=()=>dispatch('shareNumber',!['waiting','ready'].includes(sharing))
$('shareCopy').onclick=async()=>{
 if(!publicN)return
 try{await navigator.clipboard.writeText(publicN);notice('已复制六位房号。仅授权账号可加入。')}
 catch{notice('请手动复制上方的六位房号。')}
}
function paintButtons(){
  const watch=room?.hall==='watch'
  const shared=room&&!room.locked
  const ready=Boolean(connected&&room?.len&&active&&!pending())
  const suspend=!ready||locked()||busy
  const canPick=connected&&room&&!pending()&&!busy
  for(const id of ['play','seek','restart'])$(id).disabled=suspend
  for(const id of ['ktv','watch','lock'])$(id).disabled=!connected||!owner||busy||pending()
  $('open').disabled=!access||connecting||!owner
  $('demo').disabled=!owner||!connected||busy||pending()||room?.id==='demo'
  $('words').disabled=!ready
  $('pick').disabled=!canPick
  $('match').disabled=!canPick
  $('guest').disabled=busy||pending()||!room
  hide('open',connected||!owner||connecting)
  hide('enter',true)
  hide('hostTools',!connected||!owner)
  $('invite').disabled=inviteBusy||busy||pending()||!room||room.members>=8
  $('cancel').disabled=!room||pending()
  $('accept').disabled=!$('pass').value.trim()
  $('accept').classList.toggle('accent',guestOnly)
  hide('quotaHint',guestOnly)
  hide('guest',true)
  hide('leave',!connected&&!connecting)
  hide('demo',watch||(!owner&&access));hide('words',watch)
  label('open',connecting?'正在连接…':'开启私房')
  label('leave',retryUntil?'取消重连':connecting?'取消连接':owner?'结束房间':'退出房间')
  label('pick',!owner&&access?'匹配本机文件':watch?'选择视频':'选择音视频')
  text('roomTitle',owner||!access?'我的私房':connected?'访客席':'加入朋友的私房')
  text('hallName',watch?'私人观影厅':'午夜 KTV')
  text('status',status)
  $('line').className='pill '+(pending()||connecting?'wait':connected?'good':'')
  $('ktv').setAttribute('aria-pressed',String(!watch));$('watch').setAttribute('aria-pressed',String(watch))
  $('lock').setAttribute('aria-pressed',String(!!shared))
  setIcon('lock',shared?'LockKeyholeOpen':'LockKeyhole')
  label('lock',shared?'共同控制':'房主控制')
  setIcon('play',room?.playing?'Pause':'Play')
  $('play').setAttribute('aria-label',room?.playing?'暂停':'播放')
  $('play').title=room?.playing?'暂停':'播放'
  const roleHint=locked()?'仅房主可控制播放':room?.locked?'仅你可控制播放':'访客也可控制播放'
  text('roleStatus',pending()?'正在对齐房间状态':connected?roleHint:'开房后可同步播放')
  text('localHint',!owner&&access?'可多选文件，按房主进度自动匹配。':'支持多选和同名 LRC，文件留在本机。')
  text('roomHint',!access?'请从本机启动器打开。':connecting?'正在验证设备并连接私服。':!owner?
    (connected?'已加入私房。通话请使用微信等语音工具。':primary?'不限地区。每份邀请仅可使用一次。':'本次访问已结束。'):
    connected?'房号只用来核对，请单独发邀请给每位朋友。':'用本机授权开房，或凭邀请加入朋友的房间。')
  label('count',(room?.members||0)+' / 8')
  paintNetwork();numberPanel();refreshCatalog()
}
function paintNetwork(){
  clearTimeout(rescueTimer)
  const now=clock(),deadline=retryUntil||ownerUntil
  const seconds=ms=>Math.max(0,Math.ceil((ms-now)/1000))
  const idle=!!(idleUntil&&room&&!room.playing&&idleUntil-now<=30000)
  const away=room?.away||0
  let hint=''
  if(pending()){
    const role=retryUntil?'正在重连':ownerUntil?'房主掉线':'正在同步'
    text('status',role)
    hint=!deadline?'正在对齐进度':seconds(deadline)>0?role+' · 还剩 '+seconds(deadline)+' 秒':'正在确认连接'
    text('roomHint',retryUntil?'保留当前席位，网络恢复后自动对齐进度。':ownerUntil?'等待房主返回，播放控制暂时锁定。':'已连上私服，正在确认房间状态。')
  }else if(idle){
    hint=seconds(idleUntil)?'空闲中 · '+seconds(idleUntil)+' 秒后自动散房':'正在确认房间状态'
    if(!owner||!publicN)text('roomHint','播放或调整进度可以继续使用房间。')
  }else if(away){
    text('roomHint',away+' 位访客正在重连，暂时保留席位。')
  }
  const el=$('recovery')
  if(el.textContent!==hint)el.textContent=hint
  hide('recovery',!hint)
  if(pending()||idle)rescueTimer=setTimeout(paintNetwork,250)
  else if(idleUntil&&room&&!room.playing)rescueTimer=setTimeout(paintNetwork,Math.max(50,idleUntil-now-29900))
}
function connectionLost(why='network'){
  sharing='off';publicN=privateN=''
  const hadRoom=connected||connecting,interrupted=!!retryUntil
  retryUntil=ownerUntil=idleUntil=0;readyAgain=false
  if(nextWindow&&!nextWindow.closed)nextWindow.close()
  nextWindow=null
  $('ping').title='';text('jitter','—')
  connected=connecting=false;releaseAction();room=null;lastPing=0;drag=false
  $('ping').classList.remove('goodText')
  text('ping','未连接');text('code','— — — — — —');$('code').setAttribute('aria-label','未开房')
  status=why==='left'?'已退出':why==='ended'?'房间已结束':'未连接'
  clearPass()
  const msg={invalid:'邀请已失效、已使用或格式不对，请索取新邀请。',full:'房间已满，请稍后再试。',expired:'重连时间已过，原席位已释放。',idle:'达到空闲时限，房间已关闭。',identity:'未能验证私服身份，请检查设备授权。',replaced:'当前席位已在另一连接恢复。',left:'已退出，私服将自动待机。',busy:'这台设备已开房，请回到原窗口。',ended:'房间已结束，或已达到空闲时限。',limited:'操作过于频繁，请稍后再试。',timeout:'连接超时。请检查网络、出口 IP 和本月剩余额度。',network:'连接中断，请确认房主在线、网络正常且额度充足。'}[why]
  ++pickIndex;emptyCatalog()
  for(const [id,item] of available)if(id!=='demo'){URL.revokeObjectURL(item.source);available.delete(id)}
  media.pause()
  updateSource();paintButtons()
  if(why==='left'&&interrupted)notice('已取消重连，服务器会在保留期结束后释放席位。')
  else if(hadRoom&&msg)notice(msg,why==='network'||why==='timeout'?0:5000)
}
function begin(){
  if(!access||connecting||connected)return
  connecting=true;status='正在连接';notice('')
  paintButtons();dispatch('start')
}
let seenBalance=0,meterCheck
function updateMeter([month,stamp,amount]){
  const when=new Date(stamp),today=new Date()
  const utc=d=>d.toISOString().slice(0,7).replace('-','')
  if(!Number.isSafeInteger(stamp)||stamp<seenBalance||stamp>Date.now()+120000||stamp<=0||!Number.isSafeInteger(amount)||amount<0||amount>2850000000||month!==utc(today)||month!==utc(when)){hide('balance',true);return}
  seenBalance=stamp
  clearTimeout(meterCheck)
  const nextMonth=Date.UTC(today.getUTCFullYear(),today.getUTCMonth()+1,1)
  meterCheck=setTimeout(()=>updateMeter([month,stamp,amount]),Math.max(1000,Math.min(86400000,nextMonth-today.getTime())))
  const pretty=n=>n>=1e9?(n/1e9).toFixed(2)+' GB':n>=1e6?(n/1e6).toFixed(2)+' MB':n>999?(n/1000).toFixed(1)+' KB':n+' B'
  text('used','已用 '+pretty(amount));text('left','剩余 '+pretty(2850000000-amount))
  $('meter').value=amount
  $('balance').classList.toggle('warning',amount>=2565000000)
  $('balance').title=amount.toLocaleString('zh-CN')+' 字节。运行「查看本月用量」后切回此窗口即可刷新。'
  text('observed','查询于 '+when.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})+' · 本机快照')
  hide('balance',false)
}
function receive(packet){
  const [tag,...args]=packet
  if(tag==='shareStatus'){
    sharing=args[0];publicN=args[1]||'';numberPanel();return
  }
  if(tag==='ready'){
    access=true;owner=args[0];primary=!!args[2];guestOnly=primary&&!owner
    if(!primary){connecting=true;status='正在连接'}else if(owner)dispatch('meter');else status='等待邀请'
    paintButtons()
  }else if(tag==='meter'){
    if(owner)updateMeter(args)
  }else if(tag==='connected'){
    connected=true;connecting=false;owner=args[1]
    readyAgain=!!args[2];retryUntil=ownerUntil=0
    status=owner?'房主 · 已连接':'访客 · 已连接'
    privateN=String(args[0])
    if(owner&&!args[2]&&$('autoShare').checked){
     sharing='waiting';dispatch('shareNumber',true)
    }
    text('code',String(args[0]));$('code').setAttribute('aria-label','房间号 '+args[0])
    paintButtons()
  }else if(tag==='state'){
    if(!connected)return
    const [revision,hall,id,len,pos,playing,locked,members,age,away=0,hostWait=0,idle=0]=args
    const old=room
    if(old&&revision<old.revision)return
    const returned=readyAgain,wasAway=!!ownerUntil
    const transit=age??lastPing/2,base=clock()-transit
    if(!old||returned||revision!==old.revision||hostWait){releaseAction();drag=false}
    retryUntil=0;readyAgain=false
    ownerUntil=hostWait>0?base+hostWait:0
    idleUntil=!playing&&idle>0?base+idle:0
    room={revision,hall,id,len,pos,playing,locked,members,base,away}
    if(returned||wasAway&&!hostWait)notice(returned?'已回到原房间，进度已对齐。':'房主已返回。',2300)
    if(!old||id!==old.id||old.hall!==hall){++pickIndex;updateSource()}
    sync(!old||old.revision!==revision||returned)
    paintButtons();render()
    if(!old||id!==old.id||old.hall!==hall||returned||wasAway&&!hostWait)followSelection()
  }else if(tag==='recover'){
    if(!connected)return
    if(!retryUntil){++pickIndex;notice('');releaseAction();drag=false;lastPing=0}
    retryUntil=clock()+args[0];ownerUntil=idleUntil=0
    $('ping').classList.remove('goodText');text('ping','重连中');text('jitter','—')
    if(nextWindow&&!nextWindow.closed)nextWindow.close()
    nextWindow=null
    paintButtons();render()
  }else if(tag==='clock'){
    if(!connected||retryUntil)return
    const [rtt,typical,jitter,rev,projected]=args
    lastPing=rtt
    if(room?.playing&&rev===room.revision&&Number.isFinite(projected)){
      const delta=Math.abs(desired()-projected)
      room.pos=projected;room.base=clock()
      if(delta>100)sync(true)
    }
    text('ping',lastPing+' ms');$('ping').classList.add('goodText')
    $('ping').title='最近测量的往返中位数 '+typical+' ms'
    text('jitter',jitter==null?'—':jitter+' ms')
  }else if(tag==='grant'){
    inviteBusy=false
    clearPass()
    $('generated').value=args[0];hide('pendingInvite',false)
    text('copy','复制邀请');expiry=setTimeout(clearPass,600000)
    paintButtons()
  }else if(tag==='revoked'){
    clearPass();notice('未使用的邀请已撤销，已加入的朋友不受影响。')
  }else if(tag==='seat'){
    if(nextWindow&&!nextWindow.closed){nextWindow.location.replace(location.origin+'/#'+args[0]);nextWindow=null}
  }else if(tag==='offline'){
    if(typeof args[1]==='boolean')owner=args[1]
    connectionLost(args[0])
  }else if(tag==='full'){
    if(nextWindow&&!nextWindow.closed)nextWindow.close()
    nextWindow=null;inviteBusy=false;paintButtons();notice('席位或邀请已满。可撤销待用邀请后重试。')
  }else if(tag==='blocked'){
    releaseAction();paintButtons();render()
  }else if(['stale','denied','limited'].includes(tag)){
    releaseAction();paintButtons()
    notice(tag==='denied'?'当前由房主控制。':tag==='stale'?'进度已更新，请再试一次。':'操作过快，请稍后再试。')
  }
}
function attach(){
  let key=location.hash.slice(1)
  history.replaceState({},'','/')
  if(!key)key=sessionStorage.getItem('ep-owner')||''
  if(!/^[a-f0-9]{64}$/.test(key)){
    notice('请从账号菜单重新打开，或请房主重新打开访客窗口。',0)
    return
  }
  link=new WebSocket('ws://'+location.host+'/sync')
  link.onopen=()=>dispatch('hello',key)
  link.onmessage=e=>{
    const packet=JSON.parse(e.data)
    if(packet[0]==='ready'){
      if(packet[1])sessionStorage.setItem('ep-owner',key)
      else sessionStorage.removeItem('ep-owner')
      key=''
    }
    receive(packet)
  }
  link.onclose=()=>{
    access=false;connectionLost('bridge')
    notice('本机控制器已关闭或邀请失效，请从账号菜单重新进入。',0)
  }
}
function desired(){
  return room?Math.min(room.len,room.pos+(room.playing?Math.max(0,clock()-room.base):0)):0
}
function updateSource(){
  const id=room?.id||'demo'
  const watch=room?.hall==='watch'
  active=available.get(id)||null
  if(active!==lastSource){
    lastSource=active;lastLine=-1
    media.pause();media.playbackRate=1;media.removeAttribute('src');autoBlocked=false
    ++revTicket
    hide('unmute',true)
    if(active)media.src=active.source
    media.load()
  }
  text('fileKind',id==='demo'?'内置练习曲':active?.video?'本地视频':active?'本地音频':watch?'观影厅':'本地文件')
  hide('song',!active||active.video)
  hide('waiting',!!active)
  text('waitTitle',id==='none'?(owner?'选择本地视频':'等待房主选片'):'选择同一份本地文件')
  text('waitText',id==='none'?'各窗口本地播放，房间只同步控制指令。':'请使用与房主相同的文件。匹配后将自动跟到当前进度。')
  hide('match',id==='none'&&!owner)
  stage.classList.toggle('video',!!active?.video)
  if(active){text('name',active.title);text('artist',active.subtitle)}
  if(!watch&&active?.pendingLrc){
    const lyricFile=active.pendingLrc
    active.pendingLrc=null
    loadLines(lyricFile).catch(()=>notice('同名歌词无法读取，请手动导入。'))
  }
  $('seek').max=room?.len||40000
  text('length',mmss(room?.len??40000))
  if(!room){$('seek').value='0';updateFill($('seek'));text('position','0:00');media.currentTime=0}
  lastLine=-1
  render()
}
async function playLocal(){
  if(!active||!room?.playing||autoBlocked)return
  const op=++revTicket
  try{
    await media.play()
    if(op!==revTicket)return
    hide('unmute',true)
  }catch(e){
    if(op!==revTicket||!room?.playing)return
    if(e.name==='NotAllowedError'){autoBlocked=true;hide('unmute',false)}
    else if(e.name!=='AbortError')notice('此文件无法在当前浏览器播放。')
  }
}
function sync(force=false){
  if(!active||!room)return
  const at=desired()
  if(!room.playing){media.pause();autoBlocked=false;hide('unmute',true);++revTicket}
  if(media.readyState<1)return
  const error=at-media.currentTime*1000
  if(Math.abs(error)>(room.playing?(force?42:240):12)){
    media.currentTime=Math.min(media.duration,at/1000)
    media.playbackRate=1
  }else if(room.playing){
    const speed=Math.abs(error)>38?1+Math.sign(error)*Math.min(.035,Math.abs(error)/3200):1
    if(Math.abs(media.playbackRate-speed)>.002)media.playbackRate=speed
  }else media.playbackRate=1
  if(room.playing&&media.paused&&!autoBlocked&&at<room.len-45)playLocal()
}
function lyric(ms){
  const lines=active?.lines
  const show=Boolean(room?.hall==='ktv'&&lines?.length&&(room.playing||ms>100))
  hide('lyrics',!show);stage.classList.toggle('with-lyrics',show)
  if(!show){lastLine=-1;return}
  let first=0,last=lines.length
  while(first<last){
    const mid=(first+last)>>1
    if(lines[mid][0]<=ms)first=mid+1
    else last=mid
  }
  const i=Math.max(0,first-1)
  const [begin,v]=lines[i]
  const next=lines[i+1]
  if(lastLine!==i){
    text('baseLyric',v);text('highlight',v);text('nextLyric',next?.[1]||'')
    lastLine=i
  }
  const end=next?.[0]||Math.min(room.len,begin+4000)
  const f=Math.min(1,Math.max(0,(ms-begin)/Math.max(1,end-begin)))
  $('highlight').style.setProperty('--rest',(100-f*100).toFixed(2)+'%')
}
function render(){
  const p=desired()
  stage.classList.toggle('playing',!!room?.playing&&!media.paused)
  if(!drag&&!busy){$('seek').value=String(p);updateFill($('seek'));text('position',mmss(p))}
  lyric(p)
}
function frame(t){
  if(room?.playing&&t-lastTick>=15){lastTick=t;render()}
  requestAnimationFrame(frame)
}
async function fingerprint(f){
  // Only the digest and duration travel. No filename, path, metadata or audio sample crosses the bridge.
  const n=128*1024,w=Math.min(n,f.size)
  const regions=[0,Math.floor((f.size-w)/2),f.size-w]
  const data=new Uint8Array(8+3*w)
  new DataView(data.buffer).setBigUint64(0,BigInt(f.size))
  for(let i=0;i<regions.length;i++)data.set(new Uint8Array(await f.slice(regions[i],regions[i]+w).arrayBuffer()),8+w*i)
  const digest=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
}
function inspect(source){
  return new Promise((ok,no)=>{
    const probe=document.createElement('video')
    probe.preload='metadata'
    const finish=(err=false)=>{
      const duration=Math.round(probe.duration*1000),video=probe.videoHeight>0
      clearTimeout(timer);probe.onloadedmetadata=probe.onerror=null;probe.removeAttribute('src');probe.load()
      if(err||!Number.isFinite(duration)||duration<1||duration>86400000)return no(Error('media'))
      ok({duration,video})
    }
    const timer=setTimeout(()=>finish(true),13000)
    probe.onloadedmetadata=()=>finish();probe.onerror=()=>finish(true);probe.src=source
  })
}

// A playlist only contains File references explicitly chosen in this tab.
// Indexing reads three small samples per file. Nothing from the list is sent until the host chooses an item.
const catalog=new Map()
let indexing=false,indexJob=0
function refreshCatalog(){
  const visible=catalog.size>1||indexing||(!owner&&catalog.size&&!catalog.has(room?.id))
  hide('shelf',!visible)
  if(!visible)return
  const chooser=$('list')
  hide('list',!owner||indexing)
  $('resetList').disabled=indexing
  if(indexing)return
  text('inventory','本机 '+catalog.size+' 项'+(owner?'':' · 跟随房主自动匹配'))
  chooser.disabled=!room||pending()||busy
  if(chooser.options.length!==catalog.size+1){
    chooser.replaceChildren(new Option('选择下一项',''))
    for(const [id,record] of catalog)chooser.add(new Option(record.file.name,id))
  }
  chooser.value=catalog.has(room?.id)?room.id:''
}
function emptyCatalog(){
  ++indexJob;indexing=false
  catalog.clear()
  $('list').replaceChildren()
  $('files').value='';$('lyricFile').value=''
  hide('shelf',true)
}
function sameTitle(name){return name.normalize('NFC').replace(/\.[^.]*$/,'').toLocaleLowerCase()}
async function addFiles(chosen){
  if(!room||!connected||pending()||!chosen.length)return
  const files=Array.from(chosen)
  if(files.length>48){notice('最多选择 24 个音视频和 24 份同名歌词。');return}
  const lrc=f=>/\.lrc$/i.test(f.name)
  const words=new Map(files.filter(lrc).map(f=>[sameTitle(f.name),f]))
  const tracks=files.filter(f=>!lrc(f))
  if(!tracks.length){
    if(words.size===1&&room?.hall==='ktv'&&active)await loadLines(words.values().next().value)
    else notice('请同时选择音视频和同名 LRC。')
    return
  }
  if(tracks.length>24||files.length-tracks.length>24){notice('每次最多选择 24 个音视频和 24 份同名歌词。');return}
  const job=++indexJob
  ++pickIndex
  indexing=true;refreshCatalog()
  const result=new Map()
  try{
    for(const [index,file] of tracks.entries()){
      if(indexJob!==job||!connected)return
      text('inventory','正在识别本机文件 '+(index+1)+' / '+tracks.length)
      try{
        const id=await fingerprint(file)
        if(!result.has(id))result.set(id,{file,lyrics:words.get(sameTitle(file.name))})
      }catch{}
    }
    if(indexJob!==job||!room)return
    if(!result.size){notice('无法读取所选文件。');return}
    if(pending()){notice('正在恢复连接，请稍后重新选取。');return}
    const wanted=owner?result.keys().next().value:room.id
    if(!owner&&tracks.length===1&&!result.has(wanted)&&!['none','demo'].includes(wanted)){
      notice('未匹配，请选择和房主相同的文件。')
      return
    }
    catalog.clear();$('list').replaceChildren()
    for(const [id,v] of result)catalog.set(id,v)
    const match=catalog.get(wanted)
    if(match)await select(match.file,wanted,match.lyrics)
    else notice(room.id==='none'||room.id==='demo'?'本机文件已就绪，等待房主选择。':'当前文件未匹配，已保留列表等待切换。')
  }finally{if(job===indexJob){indexing=false;refreshCatalog()}}
}
function followSelection(){
  const id=room?.id,rec=catalog.get(id)
  if(!owner&&rec&&!active&&!pending()&&!indexing)select(rec.file,id,rec.lyrics)
}
$('list').onchange=()=>{
  const id=$('list').value,item=catalog.get(id)
  if(owner&&item&&!busy&&!pending())select(item.file,id,item.lyrics)
  else refreshCatalog()
}
$('resetList').onclick=()=>{emptyCatalog();notice('本机列表已清空，保留当前播放内容。')}
async function select(f,knownId,sidecar){
  if(!f||!room||!connected||pending())return
  const turn=++pickIndex
  const source=URL.createObjectURL(f)
  let kept=false
  try{
    const [id,info]=await Promise.all([knownId||fingerprint(f),inspect(source)])
    if(turn!==pickIndex||!room||pending())return
    if(!owner&&(id!==room.id||Math.abs(room.len-info.duration)>200)){
      notice('未匹配，请选择和房主相同的文件。')
      return
    }
    if(!available.has(id)){
      for(const [key,obj] of available)if(key!=='demo'&&key!==room.id&&obj.hall===room.hall){
        URL.revokeObjectURL(obj.source);available.delete(key)
      }
      available.set(id,{source,title:f.name,subtitle:'仅在本机播放',video:info.video,hall:room.hall,lines:[]})
      kept=true
    }
    if(sidecar)available.get(id).pendingLrc=sidecar
    if(owner&&id!==room.id)act('item',id,info.duration)
    else{updateSource();sync(true);paintButtons();notice('文件已匹配，已跟随房间进度。')}
  }catch{notice('无法识别这个文件，请试试浏览器支持的 MP4、MP3、WAV 或 WebM。')}
  finally{if(!kept)URL.revokeObjectURL(source);if(turn===pickIndex)refreshCatalog()}
}
async function loadLines(file){
  if(!file||!active||!room)return
  if(file.size>1024*1024){notice('歌词文件超过 1 MB。');return}
  const source=active
  const lrc=await file.text()
  if(source!==active)return
  const lines=[]
  for(const line of lrc.split(/\r?\n/)){
    const lyric=line.replace(/\[[^\]]*\]/g,'').slice(0,180).trim()
    if(!lyric)continue
    for(const m of line.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)){
      lines.push([Number(m[1])*60000+Number(m[2])*1000+Number((m[3]||'').padEnd(3,'0')),lyric])
    }
    if(lines.length>8000)break
  }
  if(!lines.length){notice('没有识别到带时间的 LRC 歌词。');return}
  source.lines=lines.sort((a,b)=>a[0]-b[0]);lastLine=-1;render();notice('已加载本机歌词。')
}
function clickFile(){
  if(!connected)return
  $('files').value='';$('files').click()
}
function clearPass(){
  clearTimeout(expiry);$('generated').value='';hide('pendingInvite',true);inviteBusy=false
}
$('pass').oninput=()=>{$('accept').disabled=!$('pass').value.trim()}
$('pass').onkeydown=e=>{if(e.key==='Enter')$('accept').click()}
$('accept').onclick=()=>{
  if(!access||connected||connecting||!primary)return
  const invite=$('pass').value.trim()
  if(!/^EP3-[A-Za-z0-9_-]{48}$/.test(invite)){notice('请粘贴完整的 EP3- 邀请，六位房号仅供核对。');return}
  $('pass').value='';connecting=true;status='正在连接';notice('');paintButtons();dispatch('redeem',invite)
}
$('invite').onclick=()=>{
  clearPass();inviteBusy=true;paintButtons();dispatch('grant')
  expiry=setTimeout(()=>{inviteBusy=false;paintButtons()},5000)
}
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('generated').value);text('copy','已复制 · 仅发给一位朋友')}
  catch{$('generated').type='text';$('generated').select();text('copy','请按 Ctrl+C 复制');$('generated').onblur=()=>{$('generated').type='password'}}
}
$('cancel').onclick=()=>dispatch('revoke')
window.addEventListener('message',e=>{
 if(e.source===parent&&e.data==='manage-available')hide('manageRoom',false)
})
$('manageRoom').onclick=()=>parent.postMessage('manage-private','*')
$('returnMain').onclick=()=>{
 if((connecting||connected)&&!confirm('返回大厅将结束私房，继续吗？'))return
 dispatch('leave')
 parent.postMessage('close-private','*')
}
$('open').onclick=begin
$('guest').onclick=()=>{
  if(nextWindow&&!nextWindow.closed)return
  nextWindow=window.open('about:blank','_blank')
  if(!nextWindow){notice('请允许本机的弹出窗口，然后重试。');return}
  nextWindow.opener=null
  dispatch('seat')
}
$('leave').onclick=()=>{dispatch('leave');connectionLost('left')}
$('lock').onclick=()=>act('lock',!room.locked)
for(const hall of ['ktv','watch'])$(hall).onclick=()=>{if(room?.hall!==hall)act('hall',hall)}
$('demo').onclick=()=>act('item','demo',40000)
$('pick').onclick=$('match').onclick=clickFile
$('files').onchange=e=>addFiles(e.target.files).catch(()=>notice('无法读取所选文件，请重试。'))
$('words').onclick=()=>{$('lyricFile').value='';$('lyricFile').click()}
$('lyricFile').onchange=e=>loadLines(e.target.files[0]).catch(()=>notice('无法读取歌词。'))
$('play').onclick=()=>act(room?.playing?'pause':'play')
$('restart').onclick=()=>act('seek',0)
$('seek').oninput=e=>{drag=true;text('position',mmss(+e.target.value));updateFill(e.target)}
$('seek').onchange=e=>{drag=false;act('seek',+e.target.value)}
$('seek').onpointercancel=()=>{drag=false;render()}
$('seek').onblur=()=>{drag=false}
$('vol').oninput=e=>{
  media.volume=+e.target.value/100
  media.muted=media.volume===0
  setIcon('mute',media.muted?'VolumeX':'Volume2');updateFill(e.target)
}
$('mute').onclick=()=>{
  if(!media.volume){media.volume=.55;$('vol').value='55';updateFill($('vol'));media.muted=false}
  else media.muted=!media.muted
  setIcon('mute',media.muted?'VolumeX':'Volume2');$('mute').setAttribute('aria-label',media.muted?'恢复声音':'静音')
}
$('expand').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await stage.requestFullscreen()}
  catch{notice('浏览器未允许全屏。')}
}
document.onfullscreenchange=()=>{
  const full=!!document.fullscreenElement
  setIcon('expand',full?'Minimize':'Maximize')
  const title=full?'退出全屏':'全屏'
  $('expand').title=title;$('expand').setAttribute('aria-label',title)
}
document.onkeydown=e=>{
  if(e.target!==document.body||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
  if(e.code==='Space'&&!$('play').disabled){e.preventDefault();$('play').click()}
  if(e.code==='KeyF')$('expand').click()
}
$('unmute').onclick=()=>{autoBlocked=false;sync(true);if(media.paused)playLocal()}
window.addEventListener('focus',()=>{if(access&&owner)dispatch('meter')})
document.addEventListener('visibilitychange',()=>{if(!document.hidden){sync(true);render()}})
media.onloadedmetadata=()=>sync(true)
media.onplaying=render
media.onpause=render
media.onerror=()=>{if(active&&media.getAttribute('src'))notice('无法播放所选文件，请检查浏览器解码支持。')}
window.addEventListener('pagehide',()=>{dispatch('leave');link?.close()})
media.volume=.55
skyline($('sky'))
updateSource();paintButtons();attach()
setInterval(()=>{if(room?.playing)sync()},1300)
requestAnimationFrame(frame)
