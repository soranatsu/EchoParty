const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
$('lang').value=['2','3'].includes(localStorage.lang)?localStorage.lang:'0'
const L=(...values)=>values[$('lang').value]||values[0],icon=n=>'<i data-lucide="'+n+'"></i>',label=(n,v)=>icon(n)+'<span>'+v+'</span>',icons=()=>lucide.createIcons({icons:lucide.icons})
const dialog=document.querySelector('dialog'),body=$('body'),movie=$('movie'),screenBox=$('screen'),seek=$('seek')
let me,s,a,t,playing=false,lan=[],localFile=null,localUid='',objectUrl='',lastOSD,lastWake,bridge=null,blocked=false,drag=false,filmError='',activated=false,frameAt=0
let chatFly=localStorage.fly!=='off',biliFly=localStorage.biliFly==='on',lane=0
const owner=()=>a?.owner===me,can=()=>!!a?.film&&a.available&&(owner()||!a.locked),clock=roomTime.clock
function pos(){
 const v=(a?.offset||0)+(a?.start?(clock()-a.start)/1000:0)
 return Math.max(0,Math.min(a?.film?.duration||86400,v))
}
function time(x){let n=Math.max(0,Math.floor(x||0)),pad=x=>String(x).padStart(2,'0');return (n>=3600?Math.floor(n/3600)+':':'')+pad(Math.floor(n/60)%60)+':'+pad(n%60)}
function toast(v){
 const box=$('toast');(dialog.open?dialog:document.body).append(box);box.textContent=v
 clearTimeout(box.timer);box.timer=setTimeout(()=>box.textContent='',3600)
}
function modal(title,html){
 $('heading').textContent=title;body.innerHTML=html
 if(!dialog.open)dialog.showModal()
 icons()
}
function osd(v){
 $('osd').hidden=false;$('osd').textContent=v
 clearTimeout(lastOSD);lastOSD=setTimeout(()=>$('osd').hidden=true,1800)
}
function btn(id,ic,caption,fn,compact=false){
 const b=$(id);b.innerHTML=compact?icon(ic):label(ic,caption);b.title=caption;b.setAttribute('aria-label',caption)
 if(fn)b.onclick=fn
}
function wake(){
 screenBox.classList.remove('quiet')
 clearTimeout(lastWake)
 if(playing)lastWake=setTimeout(()=>{if(!drag&&!blocked&&!dialog.open&&$('pictureMenu').hidden&&$('filmSheet').hidden&&$('nativeDone').hidden)screenBox.classList.add('quiet')},3000)
}
function toggleFull(){
 if(document.fullscreenElement)return document.exitFullscreen()
 if(screenBox.classList.contains('theater')||!screenBox.requestFullscreen){screenBox.classList.toggle('theater');paintFull()}
 else screenBox.requestFullscreen().catch(()=>{screenBox.classList.add('theater');paintFull()})
}
function paintFull(){
 const yes=document.fullscreenElement||screenBox.classList.contains('theater')
 btn('full',yes?'minimize':'maximize',yes?L('退出全屏','退出全屏','戻る','Exit fullscreen'):L('全屏','全屏','全画面','Fullscreen'),toggleFull,true)
 wake();icons()
}
function inviteLocal(onlyPC=false){
 if(onlyPC!==true&&hostMode&&owner())return lanInvite()
 if(externalGuest)return sessionStorage.share&&shareRoom(sessionStorage.share)
 const urls=[...lan,location.origin].map(x=>x+'/watch.html#'+a.code)
 modal(L('邀请朋友观影','邀請朋友睇戲','招待','Invite'),'<select id="url">'+urls.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select><img id="qr"><button id="copy" class="primary">'+icon('copy')+L('复制链接','複製連結','コピー','Copy link')+'</button><p>'+L('127.0.0.1 仅限本机。异地或手机访问请点「一键开房」，用生成的 HTTPS 链接或二维码。','手機或異地請用一鍵開房。','スマホは公開リンクをご利用ください。','Loopback is local only. Use Go online for a phone or remote guest.')+'</p>')
 ;($('url').onchange=()=>$('qr').src='/qr?url='+encodeURIComponent($('url').value))()
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('url').value);toast('✓')}catch{toast($('url').value)}}
}
function sendFilm(data,file){
 s.timeout(10000).emit('screenSet',data,(err,id)=>{
 if(err||!id)return toast(L('无法打开影片','無法開啟','再生できません','Cannot open this video'))
 localUid=file?id:'';localFile=file||null;dialog.close()
 })
}
function openFile(){
 $('pick').value='';$('pick').click()
}
$('pick').onchange=()=>{
 const file=$('pick').files[0];if(!file)return
 const url=URL.createObjectURL(file),probe=document.createElement('video')
 probe.preload='metadata';probe.muted=true;probe.playsInline=true
 probe.onerror=()=>{URL.revokeObjectURL(url);toast(L('无法解码，建议使用 H.264 + AAC 的 MP4 文件。','請用 H.264 MP4','MP4 をお試しください','Use a browser-compatible H.264/AAC MP4.'))}
 probe.onloadedmetadata=async()=>{
 const duration=probe.duration;URL.revokeObjectURL(url)
 if(!probe.videoWidth||!Number.isFinite(duration)||duration<=0||duration>86400)return probe.onerror()
 const type=['video/mp4','video/webm','video/ogg','video/quicktime','video/x-matroska'].includes(file.type)?file.type:'video/mp4'
 let fingerprint
 try{
  const w=Math.min(file.size,131072),b=new Uint8Array(8+3*w)
  new DataView(b.buffer).setBigUint64(0,BigInt(file.size))
  for(const [i,p] of [0,Math.floor((file.size-w)/2),file.size-w].entries())b.set(new Uint8Array(await file.slice(p,p+w).arrayBuffer()),8+i*w)
  fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('')
 }catch{}
 if($('pick').files[0]!==file)return
 sendFilm({kind:'file',size:file.size,title:file.name,type,duration,fingerprint},file)
 }
 probe.src=url
}
function choose(){
 modal(L('更换影片','更換影片','動画を変更','Change video'),'<button id="swapB">'+$('bili').innerHTML+'</button><button id="swapF">'+$('file').innerHTML+'</button><p>'+L('仅分享你选择的文件。房间成员可以接收影片内容，请只邀请信任的朋友。','只分享所選文件，請只邀請信任嘅朋友。','選択したファイルは参加者に共有されます。','Only the selected file is shared with room members.')+'</p><button id="clearFilm">'+L('结束放映','結束放映','終了','Stop sharing video')+'</button>')
 $('swapB').onclick=openBili;$('swapF').onclick=openFile;$('clearFilm').onclick=()=>sendFilm({kind:'clear'})
}
function screenRead(uid,offset,count,reply){
 if(typeof reply!=='function')return
 if(!owner()||uid!==localUid||!localFile||!Number.isSafeInteger(offset)||!Number.isSafeInteger(count)||count<1||count>384*1024||offset<0||offset+count>localFile.size)return reply(null)
 localFile.slice(offset,offset+count).arrayBuffer().then(b=>reply(hall.active()&&uid===localUid?hall.wire(b):null),()=>reply(null))
}
let pendingMovie=null
function controls(op,v){
 if(!can()||!s.connected)return
 if(op==='play'&&!bridge&&playerOrigin($('biliPlayer'))===location.origin){
  pendingMovie=pendingMovie===a.film.uid?null:a.film.uid
  toast(pendingMovie?L('缓冲就绪后播放','快取完成後播放','保存後に再生','Play when ready'):L('已取消自动播放','已取消自動播放','自動再生を解除','Autoplay cancelled'))
  return
 }
 if(op==='seek'){
  if(!Number.isFinite(v))return
  v=seekPreview.begin(Math.max(0,Math.min(a.film.duration||86400,v)))
  updateClock()
 }
 if(op==='pause')v=seekPreview.target??v
 if(['pause','end','play'].includes(op))pendingMovie=null
 s.emit('screenControl',a.film.uid,op,v)
 wake()
}
function movieTime(){
 if(!a?.film)return 0
 if(!playing)return pos()
 if(a.film.size&&movie.readyState&&!movie.seeking)return movie.currentTime
 if(bridge&&performance.now()-bridge.now<1500)return bridge.seconds+(bridge.running?Math.min(.16,(performance.now()-bridge.now)/1000):0)
 return pos()
}
function togglePlay(){controls(playing?'pause':'play',playing?movieTime():0)}
function applyVolume(){
 movie.volume=+$('volume').value;movie.muted=movie.volume===0
 btn('sound',movie.muted?'volume-x':'volume-2',L('影片音量','影片音量','音量','Volume'),()=>{
 $('volume').value=movie.muted?.75:0;applyVolume()
 if(a?.film?.bv&&!bridge&&playerOrigin($('biliPlayer'))!==location.origin)loadFrame()
 },true)
 if(bridge)sendFrame(false)
 icons()
}
let cacheMessage=''
function loadFrame(){
 cacheMessage=''
 const film=a?.film;if(!film?.bv)return
 filmOptions.resetQuality();bridge=null;frameAt=performance.now();screenBox.classList.remove('managed')
 const url=new URL(biliPlayerURL())
 url.search=new URLSearchParams({bvid:film.bv,p:film.part||1,autoplay:+playing,muted:+movie.muted,danmaku:+biliFly,t:pos().toFixed(2)})
 const frame=document.createElement('iframe');frame.id='biliPlayer';restrictBiliFrame(frame);frame.allow='autoplay; fullscreen';frame.title=film.title;frame.src=url.href+biliDeviceOptions()+(url.origin===location.origin?'&progressive=1':'')
 checkVideoStartup(frame)
 $('embed').replaceChildren(frame)
}
function sendFrame(jump,rate=1){
 $('biliPlayer')?.contentWindow.postMessage({echo:'transport',bv:a.film.bv,play:playing,volume:movie.volume,seconds:pos(),seek:jump,rate},playerOrigin($('biliPlayer')))
}
window.addEventListener('message',e=>{
 if(e.origin!==playerOrigin($('biliPlayer'))||!$('biliPlayer')||e.source!==$('biliPlayer').contentWindow)return
 const d=e.data
 if(d?.echo==='cache'&&d.bv===a?.film?.bv){
  cacheMessage=d.failed&&bridge?'':d.message
  if(d.failed&&bridge)toast(d.message)
  return
 }
 if(d?.echo==='hover')return wake()
 if(d?.echo==='qualities'&&a?.film?.bv&&d.bv===a.film.bv)return filmOptions.quality(d)
 if(d?.echo!=='time'||!a.film?.bv||d.bv!==a.film.bv||!Number.isFinite(d.seconds))return
 if(!bridge){
 screenBox.classList.add('managed');sendFrame(true);restoreBiliQuality($('biliPlayer'),a.film.bv);filmOptions.query()
 if(owner()&&d.duration>0)s.emit('screenDuration',a.film.uid,d.duration)
 }
 bridge={...d,now:performance.now()}
 if(pendingMovie===a.film.uid){pendingMovie=null;if(!playing)controls('play')}
 setRatio(d.width,d.height)
 if(playing&&d.ended&&owner())controls('end')
})
function release(){
 pendingMovie=null;drag=false;seekPreview.clear()
 movie.pause();movie.removeAttribute('src');movie.load()
 if(objectUrl)URL.revokeObjectURL(objectUrl)
 objectUrl='';bridge=null;filmError='';blocked=false
 $('embed').replaceChildren();screenBox.classList.remove('managed')
}
function alignFile(force){
 if(!a?.film?.size||!a.available||!movie.getAttribute('src'))return
 if(!playing)movie.pause()
 if(movie.readyState>=1&&(force||Math.abs(movie.currentTime-pos())>.35)){
 movie.currentTime=Math.min(movie.duration,pos());movie.playbackRate=1
 }
 if(playing&&movie.paused){
 const uid=a.film.uid
 movie.play().then(()=>{blocked=false;allowView()}).catch(e=>{
 if(e.name==='NotAllowedError'&&a?.film?.uid===uid&&playing){blocked=true;allowView()}
 })
 }
}
function allowView(){
 $('center').hidden=!(a?.film&&a.available&&(blocked||(!activated&&!owner()&&playing)))
}
function align(){
 wake()
 if(!a?.film)return
 if(a.film.size)alignFile(true)
 else if(bridge||playerOrigin($('biliPlayer'))===location.origin)sendFrame(true)
 else loadFrame()
}
function mount(){
 release()
 const f=a.film
 startZoom(f);captionLayer.mount(f)
 if(!f?.size){localUid='';localFile=null;$('pick').value=''}
 movie.hidden=!f?.size
 if(!f||!a.available)return
 if(f.bv)return loadFrame()
 if(owner()){
 if(!localFile||f.uid!==localUid){s.emit('screenReady',f.uid,false);return}
 movie.src=objectUrl=URL.createObjectURL(localFile)
 }else movie.src='/screen/'+a.code+'/'+f.uid
 alignFile(true)
}
movie.onloadedmetadata=()=>alignFile(true)
movie.onended=()=>{if(owner()&&playing)controls('end')}
movie.onerror=()=>{if(movie.getAttribute('src'))filmError=L('读取失败 · 请重新同步或换用 MP4','讀取失敗 · 請試 MP4','再生失敗 · MP4 をお試しください','Read failed · resync or choose MP4')}

let lastAction=0,forceRejoin=false
function viewState(v){
 const previous=a
 const changed=v.film?.uid!==a?.film?.uid||v.available!==a?.available||forceRejoin
 const command=changed||v.revision!==a?.revision
 roomTime.init(v.now)
 a=v;playing=!!a.start
 if(!previous||!$('status').classList.contains('on'))network.paint()
 forceRejoin=false
 handlePeers();updateOnline()
 if(owner()&&a.film?.size&&!a.available&&localUid===a.film.uid&&localFile)s.emit('screenReady',localUid,true)
 if(changed)mount()
 else if(previous?.locked!==v.locked)filmOptions.close()
 if(changed||!can()){drag=false;seekPreview.clear()}
 else if(command)seekPreview.confirm(v.offset)
 if(command){
 lastAction=performance.now();wake()
 if(!changed)align()
 if(!playing)blocked=false
 }
 const f=a.film,has=!!f
 showNumber(a.number)
 $('curtain').hidden=has&&a.available
 $('headline').textContent=has&&!a.available?L('等待重新分享','等候分享','再共有を待機','Waiting for host'):queueAllowed()?L('今晚看什么？','今晚睇咩？','何を観よう？','What’s on tonight?'):L('等房主选片','等房主揀戲','動画を待っています','Waiting for the host')
 $('sub').textContent=queueAllowed()?L('选一部影片，和朋友一起看','揀套戲，同朋友一齊睇','動画を選んで友達と一緒に','Pick a film to watch together'):L('可以先开麦，和朋友打个招呼','開咪傾下偈','マイクやチャットで会話できます','Say hello in voice or text chat')
 $('bili').hidden=!queueAllowed();$('file').hidden=!owner()
 $('title').textContent=f?.title||L('未选择影片','未選影片','未選択','No video selected')
 $('switch').hidden=!owner()||!has
 $('lock').hidden=!owner()
 btn('lock',a.locked?'lock':'unlock',a.locked?L('仅房主控制','只限房主','ホストのみ','Host only'):L('共同控制','一齊控制','全員操作','Shared controls'),()=>s.emit('screenLock',!a.locked))
 $('lock').classList.toggle('on',a.locked)
 btn('play',playing?'pause':'play',playing?L('暂停','暫停','一時停止','Pause'):L('播放','播放','再生','Play'),togglePlay,true)
 for(const id of ['play','prev','next'])$(id).disabled=!can()
 if(!drag)seek.max=f?.duration||1
 seek.disabled=!can()||!f.duration
 $('align').disabled=!has
 $('total').textContent=f?.duration?time(f.duration):'–:––'
 $('count').textContent=a.people.length
 $('list').innerHTML=a.people.map((name,i)=>'<div class="person '+(a.choir.includes(name)?'live':'')+'" title="'+esc(name)+'"><b style="background:hsl('+((332+i*53)%360)+' 44% 42%)">'+esc(name[0])+'</b><span>'+esc(name===me?L('我','我','自分','You'):name===a.owner?L('房主','房主','ホスト','Host'):name)+'</span></div>').join('')
 if(a.privateLine)privatePeople(a.privateLine)
 renderLibrary()
 if(previous&&previous.locked!==a.locked)osd($('lock').title)
 allowView();icons()
}
function updateClock(){
 if(!a)return
 let at=movieTime(),f=a.film
 captionLayer.tick(at)
 if(!drag)seek.value=f?.duration?seekPreview.target??at:0
 seek.style.setProperty('--played',100*seek.value/seek.max+'%')
 const preview=time(drag?+seek.value:seekPreview.target??at)
 $('elapsed').textContent=preview
 seek.setAttribute('aria-valuetext',preview+' / '+$('total').textContent)
 const unavailable=!s.connected||!a.available
 let msg=unavailable?L('等待连接','等待連線','再接続中','Reconnecting'):!f?L('可先邀请朋友或开麦聊天','可以先邀請朋友','招待・通話が可能です','Invite friends or start talking'):
 filmError||f.bv&&cacheMessage||blocked&&L('点击画面开启播放','點畫面開始','タップして再生','Tap to start')||
 (f.bv&&!bridge?L('B 站跟播 · 偏移时点重新同步','B 站跟播 · 可手動同步','Bilibili · 必要なら再同期','Bilibili · resync if needed'):
 playing&&f.size&&movie.readyState<3?L('缓冲中…','緩衝中…','読み込み中','Buffering'):
 (playing?L('播放中','播放中','再生中','Playing'):L('已暂停','已暫停','一時停止','Paused'))+' · '+(a.locked?L('仅房主控制','房主控制','ホストのみ','Host only'):L('共同控制','共同控制','全員操作','Shared controls')))
 if(msg!==$('sync').textContent)$('sync').textContent=msg
 $('sync').classList.toggle('ready',!unavailable&&!filmError&&!blocked)
}
function correct(){
 const f=a?.film
 if(!s.connected||!f||!playing||!a.available||blocked||drag||seekPreview.target!=null||performance.now()-lastAction<500)return
 if(owner()){
 if(f.size&&movie.readyState>=1&&!movie.seeking||bridge&&performance.now()-bridge.now<700)
 s.volatile.emit('screenClock',f.uid,a.revision,movieTime(),roomTime.clock())
 if(bridge?.paused&&!bridge.ended)sendFrame(false)
 if(f.bv&&!bridge&&playerOrigin($('biliPlayer'))!==location.origin&&f.duration&&pos()>=f.duration&&performance.now()-frameAt>1000)controls('end')
 }else if(f.size&&movie.readyState>=2&&!movie.seeking){
 const delta=pos()-movie.currentTime
 if(Math.abs(delta)>.28||movie.paused)alignFile(true)
 else movie.playbackRate=Math.abs(delta)<.022?1:1+Math.max(-.03,Math.min(.03,delta*.32))
 }else if(bridge?.direct&&performance.now()-bridge.now<600){
  const drift=pos()-movieTime()
  if(Math.abs(drift)>.32)sendFrame(true)
  else sendFrame(false,Math.abs(drift)<.025?1:1+Math.max(-.035,Math.min(.035,drift*.4)))
 }else if(bridge&&Math.abs(movieTime()-pos())>.6)sendFrame(true)
}
function calibrate(){
 if(!a||!s.connected)return
 roomTime.ping()
}
function fly(text){
 if(!chatFly||!a.film||document.hidden||$('flying').childElementCount>25)return
 const el=document.createElement('span')
 el.textContent=Array.from(text).slice(0,60).join('');el.style.top=(7+lane++%5*10)+'%'
 el.onanimationend=()=>el.remove();$('flying').append(el)
}
function chat(name,text,replay=false){
 const div=document.createElement('div')
 div.className=name===me?'self':''
 div.innerHTML='<b>'+esc(name)+'</b>'+esc(text)
 const log=$('messages');log.append(div);if(log.children.length>100)log.firstChild.remove()
 log.scrollTop=log.scrollHeight;if(!replay&&hall.active()&&a)fly(text)
}
function bullets(){
 modal(L('弹幕设置','彈幕設定','コメント表示','On-screen comments'),'<button id="flyChat"></button><button id="flyBV"></button><p>'+L('只影响你的画面。切换 B 站弹幕会按当前进度重新加载播放器。','只影響你嘅畫面。切換 B 站彈幕會重新載入。','自分の表示だけを変更。Bilibili 設定は再読み込みされます。','Local only. Bilibili changes reload the player at the current time.')+'</p>')
 const refresh=()=>{
 const suffix=v=>v?L('开','開','オン','On'):L('关','關','オフ','Off')
 $('flyChat').textContent=L('房间聊天弹幕','聊天室彈幕','ルームコメント','Room chat')+' · '+suffix(chatFly)
 $('flyBV').textContent=L('B 站原生弹幕','B 站彈幕','Bilibili コメント','Bilibili comments')+' · '+suffix(biliFly)
 $('danmaku').classList.toggle('on',chatFly||biliFly)
 }
 $('flyChat').onclick=()=>{chatFly=!chatFly;localStorage.fly=chatFly?'on':'off';if(!chatFly)$('flying').replaceChildren();refresh()}
 $('flyBV').onclick=()=>{biliFly=!biliFly;localStorage.biliFly=biliFly?'on':'off';if(a?.film?.bv)loadFrame();refresh()}
 refresh()
}
function initControls(){
 const cinema=L('观影厅','觀影廳','シアター','Cinema')
 $('watchTab').innerHTML=label('film',cinema);$('roomTitle').textContent=L('私人放映厅','私人放映廳','プライベート上映','Private screening')
 $('peopleTitle').textContent=L('在场朋友','在場朋友','参加者','In the room')
 $('chatTitle').textContent=L('聊天','聊天','チャット','Chat')
 $('message').placeholder=L('说点什么吧…','講兩句啦…','メッセージ…','Say something…')
 $('ktv').onclick=()=>switchHall('')
 $('ktv').hidden=externalGuest
 $('lang').onchange=()=>{localStorage.lang=$('lang').value;top.location.reload()}
 btn('invite','user-round-plus',externalGuest?L('邀请','邀請','招待','Invite'):L('局域网邀请','區網邀請','LAN 招待','LAN invite'),inviteLocal)
 $('invite').hidden=externalGuest&&!sessionStorage.share
 btn('bili','search',L('搜 B 站视频','搜 B 站影片','動画を検索','Search videos'),openBili)
 btn('file','folder-open',L('本地电影','本機電影','ローカル動画','Local file'),openFile)
 btn('switch','clapperboard',L('换片','換片','変更','Change'),choose)
 btn('startView','play',L('点击加入观看','撳一下加入','タップして参加','Tap to watch'),()=>{blocked=false;align();allowView()})
 $('bar').onpointerdown=wake
 $('prev').onclick=()=>controls('seek',(seekPreview.target??pos())-10)
 $('next').onclick=()=>controls('seek',(seekPreview.target??pos())+10)
 $('prev').title='−10 s';$('next').title='+10 s'
 $('align').onclick=()=>{if(filmError)mount();else align();osd(L('重新同步','重新同步','再同期','Resync'))}
 $('align').title=L('重新同步','重新同步','再同期','Resync')
 $('danmaku').onclick=bullets;$('danmaku').title=L('弹幕','彈幕','コメント','Comments')
 $('danmaku').classList.toggle('on',chatFly||biliFly)
 $('volume').oninput=applyVolume;applyVolume()
 seek.oninput=()=>{drag=true;wake();updateClock()}
 seek.onchange=()=>{drag=false;controls('seek',+seek.value)}
 seek.onpointercancel=seek.onblur=()=>{drag=false}
 seek.setAttribute('aria-label',L('影片进度','影片進度','シーク','Seek'))
 filmOptions.init();initZoom();document.addEventListener('fullscreenchange',paintFull);paintFull()
 screenBox.addEventListener('pointermove',wake);screenBox.addEventListener('pointerdown',wake)
 document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||e.target.closest('dialog,input,button,select,textarea,[contenteditable]')||dialog.open)return
 if(e.repeat&&e.code==='Space')return
 if(e.code==='Space'){e.preventDefault();togglePlay()}
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();controls('seek',(seekPreview.target??pos())+(e.key==='ArrowLeft'?-10:10))}
 if(e.key==='Escape')screenBox.classList.remove('theater')
 })
 $('chat').onsubmit=e=>{e.preventDefault();const text=$('message').value.trim();if(text)s.emit('chat',text);$('message').value=''}
 for(const emoji of ['👏','💖','😂','😮','🍿']){const b=document.createElement('button');b.textContent=emoji;b.onclick=()=>s.emit('chat',emoji);$('react').append(b)}
 document.addEventListener('click',()=>{activated=true;unlockTalk();allowView()},{capture:true})
 document.addEventListener('visibilitychange',()=>{if(hall.active()&&!document.hidden&&a){calibrate();if(!owner()&&playing)align()}})
 icons()
}
async function initWatch(){
 let u=hall.shared.welcome||window.welcome||await (await fetch('/me')).json()
 hostMode=u.host;externalGuest=!!u.external;lan=u.lan||[];me=u.name
 if(!me)me=(await (await fetch('/auth',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'guest',name:'Echo'})})).json()).name
 hall.shared.welcome={...u,name:me}
 s=hall.socket({autoConnect:false,...(externalGuest?{transports:['websocket','polling'],tryAllTransports:true}:{})})
 initAccount();voiceRelay.init(s);initControls();initTalk();initLibrary()
 if(!hall.child)s.on('connect',()=>{
 roomTime.start()
 s.emit('join',location.hash.slice(1),'watch',id=>{
 if(!id)return modal(L('邀请失效或房间已满','房間不可用','参加できません','Room unavailable'),'<a href="/watch.html">'+L('新建观影厅','新建觀影廳','新規作成','New room')+'</a>')
 history.replaceState(null,'','/watch.html#'+id)
 network.paint()
 setTimeout(calibrate,150)
 })
 })
 s.on('screenRead',screenRead)
 if(!hall.child)s.on('signal',negotiate)
 s.on('screenClock',(uid,rev,at,when)=>{if(a?.film?.uid===uid&&a.revision===rev&&playing){a.offset=at;a.start=when}})
 s.on('disconnect',reason=>{
 forceRejoin=true;drag=false;network.reset();voiceRelay.reset()
 if(reason==='io server disconnect'){
  stopTalk()
  if(hall.active()){for(const r of peers.values())r.pc.close();peers.clear()}
 }
 network.paint()
 if(externalGuest||reason==='io server disconnect'){playing=false;release();wake()}
 })
 hall.bind(viewState,()=>{
  playing=false;stopTalk();voiceRelay.reset();forceRejoin=true;release()
  speakers.clear();network.reset()
 })
 network.init()
 if(!hall.child)s.connect()
 setInterval(correct,400);setInterval(()=>{if(hall.active())updateClock()},130)
}
window.addEventListener('DOMContentLoaded',()=>initWatch().catch(e=>toast(e.message)))
