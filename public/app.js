const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),icon=n=>'<i data-lucide="'+n+'"></i>',icons=()=>lucide.createIcons({icons:lucide.icons}),lang=+$('lang').value
$('lang').value=['2','3'].includes(localStorage.lang)?localStorage.lang:'0'
const L=(...a)=>a[$('lang').value]||a[0],label=(ic,t)=>icon(ic)+'<span>'+esc(t)+'</span>',dialog=document.querySelector('dialog'),body=$('body'),time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const get=async url=>(await fetch(url)).json(),post=(url,obj)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)})
let clip=[],me,lan,s,a,t,ctx,guide,playing=false,base=0,when=0,lines=[],toastTimer,stream,processor,input,rec,voiceTime=0,trace=[],p=0,stats=[],lastSample=-1,autoDemo=false
let offset=0,recordBus=null
const mv=$('mv'),music=$('track'),mine=()=>t?.by===me,can=()=>mine()||a?.people[0]===me,pos=()=>base+(playing?(performance.now()-when)/1000:0),control=(op,data)=>{
 if(!t)return
 if(op==='play'&&t.bv&&!videoBridge&&playerOrigin($('video'))===location.origin){
  pendingSong=pendingSong===t.uid?null:t.uid
  toast(pendingSong?L('缓存完成后播放','快取完成後播放','保存後に再生','Play when ready'):L('已取消自动播放','已取消自動播放','自動再生を解除','Autoplay cancelled'))
  return
 }
 if(['pause','play','reset'].includes(op))pendingSong=null
 s.emit('control',t.uid,op,data)
}
let pendingSong=null
const login=L('登录','登入','ログイン','Sign in'),add=L('点歌','點歌','曲を追加','Add song'),historyText=L('演唱记录','演唱紀錄','歌唱履歴','History'),invite=L('邀请朋友','邀請朋友','招待する','Invite'),guest=L('游客','訪客','ゲスト','Guest'),demoTitle=L('霓虹之夜','霓虹之夜','ネオンの夜','Neon Nights'),demoArtist='EchoParty Originals',micText=L('开麦','開咪','マイク','Mic'),noAudio=L('无法播放，打开音源或导入本地音频','播唔到，請開啟音源或匯入音檔','音源を開くかファイルを追加してください','Open the source or import a playable file'),sing=L('主唱','主唱','ボーカル','Singer')
const verses=[
['让星光落在肩上','让歌声越过海洋','在城市亮起之前','陪我再唱一遍吧'],
['今晚星光咁好睇','一齊唱到天光啦','沿住海邊吹吓風','呢首歌唱畀你聽'],
['夜空に響く','君のメロディー','星を数えて','朝が来るまで'],
['Let the stars fall on our skin','Let our voices ride the waves','Till the city wakes again','Sing it one more time with me']
][$('lang').value]
function demo(){s.emit('add',{title:demoTitle,artist:demoArtist,demo:true,duration:40})}
function toast(x){let box=$('toast');(dialog.open?dialog:document.body).append(box);box.textContent=x;clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.textContent='',4200)}
function modal(h,html){$('heading').textContent=h;body.innerHTML=html;if(!dialog.open)dialog.showModal();icons()}
function set(id,html,fn){$(id).innerHTML=html;if(fn)$(id).onclick=fn}
function unlock(){
 if(!ctx){ctx=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'});soundDevices.contextReady()}
 ctx.resume();updateKey();prepareBack();$('listen').hidden=true
 if(playing&&music.paused&&t&&!t.bv)syncMusic()
}
document.addEventListener('click',()=>{if(!ctx||ctx.state!=='running'||(playing&&music.paused&&t&&!t.bv))unlock()},{capture:true})
function startRoom(code){
 autoDemo=!code
 s.emit('join',code,id=>{
 if(id&&!externalGuest)sessionStorage.ktvRoom=id
 if(!id){modal(L('暂时无法加入','暫時加入唔到','入室できません','Room unavailable'),'<p>'+L('邀请已失效、房间已满或此账号已在房中。','房間已滿、邀請失效或已登入。','満室、招待期限切れ、または入室済みです。','Expired invite, full room or already connected.')+'</p><button id="newRoom">'+L('新建房间','開房','部屋を作る','New room')+'</button>');$('newRoom').onclick=()=>{dialog.close();startRoom('')};return}
 history.replaceState(null,'','#'+id);if(autoDemo)demo()
 })
}
function replaceMic(next){
 const src=ctx.createMediaStreamSource(next)
 src.connect(processor)
 if(earNodes[0])src.connect(earNodes[0])
 if(recordBus)src.connect(recordBus)
 input.disconnect();input=src;stream=next;profiles=[];p=0
}
async function init(){
 soundDevices.init({player:music,current:()=>stream,context:()=>ctx,stop:stopMic,replace:replaceMic,changed:voiceTiming.refresh})
 initLayout();videoSurface();skyline($('sky'));$('panel').title=L('队列与聊天','隊列同傾偈','予約とチャット','Queue and chat');$('quickAdd').title=add;$('lang').onchange=()=>{localStorage.lang=$('lang').value;top.location.reload()}
 $('room').textContent=L('午夜 KTV','午夜 KTV','ミッドナイト','Midnight Club')
 $('chatTitle').textContent=L('聊天','傾偈','チャット','Chat')
 $('message').placeholder=L('说点什么吧…','講兩句啦…','メッセージ…','Say something…')
 set('invite',label('user-round-plus',invite),showInvite);set('add',icon('plus')+add,songbook)
 set('historyBtn',label('history',historyText),showHistory)
 $('reset').title=L('重唱','再唱','やり直す','Restart');$('skip').title=L('结束并切歌','完歌','次へ','Finish');$('record').title=L('录制我的人声','錄低我把聲','自分の声を録音','Record my voice')
 for(let e of ['👏','💖','🔥','🌹','🎉']){let b=document.createElement('button');b.textContent=e;b.onclick=()=>s.emit('chat',e);$('emoji').append(b)}
 let u=hall.shared.welcome||window.welcome||await get('/me');me=u.name;lan=u.lan;hostMode=u.host;externalGuest=u.external
 if(hostMode&&!hall.child&&!$('bandEntryScript')){
  const script=document.createElement('script');script.id='bandEntryScript';script.src='/band-room.js';document.head.append(script)
 }
 if(!u.external){
 $('toWatch').title=L('观影厅','觀影廳','シアター','Cinema')
 $('toWatch').hidden=false;set('toWatch',label('film',L('观影厅','觀影廳','シアター','Cinema')),()=>switchHall('watch.html'))
 }
 initAccount();icons()
 if(u.host)set('invite',label('user-round-plus',L('局域网邀请','區網邀請','LAN 招待','LAN invite')),showInvite)
 if(u.external)document.getElementById('invite').hidden=!sessionStorage.share
 if(!me){let response=await post('/auth',{mode:'guest',name:'Echo'});if(!response.ok)return account();me=(await response.json()).name}
 guide=u.guide||await get('/guide.json')
 hall.shared.welcome={...u,name:me,guide}
 s=hall.socket(externalGuest?{transports:['websocket','polling'],tryAllTransports:true}:{});voiceRelay.init(s);if(!hall.child)s.on('connect',()=>{roomTime.start();startRoom(location.hash.slice(1));network.paint()})
 s.on('disconnect',reason=>{if(reason==='io server disconnect'){for(let r of peers.values())r.pc.close();peers.clear()}if(reason==='io server disconnect'){stopMic();if(externalGuest){playing=false;stopBacking();music.pause();mv.pause();$('video')?.remove()}}network.paint()})
 s.on('clock',(uid,seconds,revision,stamp)=>{if(playing&&t?.uid===uid&&!mine()&&(revision==null||revision===(t.revision||0))){base=seconds+roomTime.age(stamp);when=performance.now()}})
 s.on('withdrawn',uid=>reservations.get(uid)?.cancel(true))
 if(!hall.child)s.on('signal',negotiate)
 s.on('full',()=>toast(L('队列已满','隊列已滿','満員','Queue full')));s.on('voice',(id,b,p,at,who,stamp,mix)=>hear(id,b,p,at,who,24000,stamp,false,mix));s.on('done',songResult)
 initDeck()
 $('chat').onsubmit=e=>{e.preventDefault();s.emit('chat',$('message').value);$('message').value=''}
 $('play').onclick=()=>{unlock();control(playing?'pause':'play',playing?seekPreview.target??(audience.offset()?pos():mediaClock()):null)}
 $('skip').onclick=finish;$('reset').onclick=()=>{resetDrag();stats=[];control('reset')};$('volume').oninput=()=>{music.volume=+$('volume').value;if(videoBridge)driveVideo(mediaClock(),false)};music.volume=.65
 $('device').onclick=settings;$('device').title=L('音频与歌词设置','聲音同歌詞','音声と歌詞','Audio and lyrics');$('mic').onclick=toggleMic;$('record').onclick=record
 $('full').onclick=toggleStage
 music.onended=()=>{if(mine()&&playing)finish()}
 music.onerror=()=>{if(music.getAttribute('src'))toast(noAudio)}
 requestAnimationFrame(draw)
 hall.bind(state,()=>{
  playing=false;audience.reset();stopMic();flushVoices();stopBacking();music.pause();mv.pause()
  $('video')?.remove();discardNextVideo();videoBridge=false
  if(startWait){clearTimeout(startWait.timer);startWait=null}
 })
 network.init()
}
function showInvite(onlyPC=false){
 if(onlyPC!==true&&hostMode&&me===a.people[0])return lanInvite()
 if(externalGuest&&sessionStorage.share)return shareRoom(sessionStorage.share)
 if(externalGuest)return toast(L('向房主索取邀请链接','請房主分享','ホストに招待を依頼','Ask the host for a link'))
 let urls=[location.origin,...lan].map(x=>x+'/#'+a.code)
 modal(invite,'<select id="url">'+urls.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select><img id="qr"><div class="row"><button id="copy" class="primary">'+icon('copy')+L('复制邀请链接','複製連結','リンクをコピー','Copy link')+'</button><button id="join">'+L('加入其他房间','去其他房','別の部屋','Join another')+'</button></div><p>'+L('127.0.0.1 仅限本机。跨网络请点舞台上方的「一键开房」。同一 Wi-Fi 可用局域网启动器。','同一 Wi-Fi 揀區網地址。異地請用 HTTPS 網址。','同じ Wi-Fi なら LAN、遠隔は公開 HTTPS を使用。','Use a LAN address on Wi-Fi or a public HTTPS deployment remotely.')+'</p>')
 $('url').selectedIndex=lan.length?1:0;($('url').onchange=()=>$('qr').src='/qr?url='+encodeURIComponent($('url').value))()
 $('copy').onclick=async()=>{await navigator.clipboard.writeText($('url').value);toast('✓')}
 $('join').onclick=()=>{let id=prompt('Room ID / URL')?.split('#').pop();if(/^[a-f0-9]{16}$/.test(id)){location.hash=id;top.location.reload()}}
}
function chat(name,msg,replay=false){
 if(!replay&&hall.active()&&name!=='♫'&&localStorage.ktvFly==='on')ktvFly(msg)
 let div=document.createElement('div');div.innerHTML='<b>'+esc(name)+'</b>'+esc(msg);let log=$('messages');log.append(div);if(log.children.length>100)log.firstChild.remove();log.scrollTop=log.scrollHeight
 if(!replay&&hall.active()&&localStorage.ktvReactions!=='off'&&['👏','💖','🔥','🌹','🎉'].includes(msg))for(let i=0;i<6;i++){let el=document.createElement('span');el.textContent=msg;el.style.left=10+Math.random()*78+'%';el.style.animationDelay=i*.12+'s';$('reactions').append(el);setTimeout(()=>el.remove(),3500)}
}
function normalizeLrc(lrc){
 // Some NetEase tracks use mm:ss:cc or mm:ss:fff, including the reading track.
 return String(lrc||'').replace(/\[(\d{1,4}):([0-5]?\d):(\d{1,3})\]/g,'[$1:$2.$3]')
}
function parse(lrc){
 lrc=normalizeLrc(lrc)
 let shift=Number(lrc.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000
 let out=[];for(let line of lrc.split('\n'))for(let m of line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g))out.push([60*+m[1]+ +m[2]-shift,line.replace(/\[.*?\]/g,'').trim()])
 const credits=/^(作词|作詞|作曲|编曲|編曲|演唱|制作人|製作人|原唱|词|曲|翻译|翻譯|混音|录音|ギター|ボーカル|歌|lyrics|composer|arranger|vocal|music|producer)\s*[:：]/i
 return out.filter(v=>!credits.test(v[1])).sort((a,b)=>a[0]-b[0]).filter((v,i,list)=>!i||v[0]!==list[i-1][0])
}
function state(v,resume=false){
 unpackLineup(v);roomTime.init(v.now)
 const wasConnecting=!a||!$('status').classList.contains('on')
 let old=t,was=playing;a=v;t=a.queue[0];playing=!!v.start;base=v.offset+(playing?(v.now-v.start)/1000+roomTime.age(v.now):0);when=performance.now()
 if(wasConnecting)network.paint()
 let changed=t?.uid!==old?.uid||t?.file!==old?.file
 const jumped=!changed&&(t?.revision||0)!==(old?.revision||0),filmChanged=resume||changed||old?.biliMV!==t?.biliMV
 if(startWait&&(changed||jumped||playing||!a.autoStart)){
  clearTimeout(startWait.timer);startWait=null
  if(!changed&&!t?.bv)$('buffer').textContent='✓'
 }
 if(changed||jumped||!playing||resume)audience.reset(!changed&&!resume)
 if(changed||jumped||was!==playing){voiceTiming.stop();voiceTiming.clearFrame(!changed&&!jumped&&base>0)}
 if(changed||resume||!can())resetDrag()
 else if(jumped)seekPreview.confirm(v.offset)
 if(changed||jumped){flushVoices();trace=[];lastSample=-1;p=0;repairAt=performance.now()}
 if(changed){guideShift=0;resetAuto();clearBacking();if($('stage').classList.contains('clean'))$('layers').click()}
 updateOnline();handlePeers()
 if(t?.demo){t.notes=guide;t.title=demoTitle}
 else if(t?.notes?.length&&!t.suppliedGuide)t.notes=cleanGuide(t.notes)
 if(filmChanged){
 $('stage').style.removeProperty('--aspect')
 lastVideoTime=null
 $('stage').classList.toggle('cinema',!!(t?.bv||t?.biliMV||t?.mv||t?.video))
 pendingSong=null;videoBridge=false;$('stage').classList.remove('managed');repairs=repairAt=0;flushVoices();music.playbackRate=1;voiceTime=0;noteRange=rangeFor(t?.notes||[])
 $('video')?.remove();if(changed){offset=0;followVocals=true}
 mv.pause();mv.removeAttribute('src');mv.load()
 $('stage').classList.toggle('hasMV',!!(t?.video||t?.mv))
 music.style.display=t?.video?'block':'none'
 mv.style.display=t?.mv?'block':'none'
 
 $('stage').classList.toggle('film',!!(t?.bv||t?.biliMV))
 if(t?.bv||t?.biliMV){
 if(nextFrame?.dataset.key===videoKey(t)&&!nextFrame.dataset.failed){
  nextFrame.id='video';nextFrame.hidden=false;nextFrame=null
 }else createVideoFrame(t,false)
 }}
 if(changed||(!t&&stream))handoffMic(old)
 if(changed){
 features=[];clip=[];stats=[];trace=[];lastSample=-1;p=0;music.pause();music.removeAttribute('src');music.load()
 
 lines=t?.demo?Array.from({length:8},(_,i)=>[4+i*4,verses[i%4]]):parse(t?.lrc||'')
 }
 if(!changed&&(old?.lrc!==t?.lrc||old?.reading!==t?.reading))lines=parse(t?.lrc||'')
 if(!changed&&old?.guideVersion!==t?.guideVersion)noteRange=rangeFor(t?.notes||[])
 updateAlbum()
 if(filmChanged&&mine()&&!t?.autoWords&&!lines.some(x=>x[1]))loadSongCaptions(t)
 if(filmChanged||jumped||was!==playing||!playing&&base===0){lastVideoTime=null;wakeVideo()}
 if(playing&&(changed||jumped||!was||resume))audience.begin()
 else audience.refresh()
 if(!playing){flushVoices();if(!stream)p=0}
 if(!playing&&base===0){features=[];clip=[];stats=[];lastSample=-1;trace=[]}
 if(!changed&&(jumped||was!==playing||!playing&&base===0))syncMusic(jumped)
 if((t?.biliMV||t?.bv)&&(filmChanged||jumped||was!==playing||!playing&&base===0)){
 if(videoBridge)driveVideo(base,true)
 else if((!changed||playing)&&playerOrigin($('video'))!==location.origin){const url=videoURL(t,playing);if($('video').src!==url)$('video').src=url}
 }
 showNumber(a.number)
 $('song').textContent=t?.title||L('等待点歌','等緊點歌','曲を待っています','Waiting for a song')
 $('artist').textContent=t?(t.artist?t.artist+'  ·  ':'')+sing+' '+t.by:'EchoParty'
 $('mvQuality').hidden=!(t?.bv||t?.biliMV)
 $('source').hidden=!t?.bv&&!t?.id&&!t?.biliAudio
 if(!$('source').hidden)set('source',icon('external-link')+(t.bv||t.biliAudio?'Bilibili':L('网易云','網易雲','NetEase','NetEase')),()=>platform(t.biliAudio?{...t,bv:t.biliAudio}:t))
 set('play',label(playing?'pause':'play',playing?L('暂停','暫停','一時停止','Pause'):L('播放','播放','再生','Play')));for(let id of ['reset','skip','play'])$(id).disabled=!t||!can()
 $('record').disabled=!mine()
 $('stage').classList.toggle('stopped',!playing)
 micLabel()
 prepareQueue(changed);renderDeck();stageNextVideo();showVideoProgress();prepareBack();syncBacking();scheduleStems();document.getElementById("panel").dataset.count=a.queue.length
 renderLineup()
 if(a.autoStart&&t&&mine()&&!playing){
  const uid=t.uid
  const start=()=>startWhenReady(uid)
  if(t.bv)start()
  else readyMedia.get(uid)?.promise.then(start)
 }
 $('crowdTitle').textContent=L('在场朋友','在場朋友','メンバー','Guests')+'  '+a.people.length
 set('people',a.people.map((n,i)=>'<div class="person"><div class="avatar" style="filter:hue-rotate('+i*68+'deg)">'+esc(n[0])+'</div><div><b>'+esc(n)+'</b><small>'+[n===t?.by?sing:a.choir?.includes(n)?L('合唱','合唱','合唱','Duet'):'',!i&&a.privateLine?.owner!==false?L('房主','房主','ホスト','Host'):'',n===me?L('我','我','自分','You'):''].filter(Boolean).join(' · ')+'</small></div></div>').join(''))
 if(a.privateLine)privatePeople(a.privateLine)
 icons()
}
function syncMusic(force=false){
 if(!t||t.bv||!music.getAttribute('src'))return
 if(!playing||audience.remaining()>0){
  music.pause();mv.pause();music.playbackRate=1
  if(playing){
   music.currentTime=a.cue||0
   if(t.mv)mv.currentTime=music.currentTime
   return
  }
 }
 if(t.mv){mv.currentTime=roomClock();if(playing)mv.play().catch(()=>{})}
 if(force||!playing||Math.abs(music.currentTime-roomClock())>.15)music.currentTime=Math.max(0,roomClock())
 if(playing)music.play().catch(e=>{if(e.name==='NotAllowedError')toast(L('点击页面开启声音','撳一下開聲','タップで再生','Tap for sound'))})
}
function songbook(mode){document.body.classList.remove('showPanel')
 const practice=mode==='practice'&&!!window.addPractice
 if(practice)dialog.dataset.practice='1'
 else delete dialog.dataset.practice
 modal(add,'<form id="query"><input required id="q" placeholder="'+L('歌名、歌词、网易云链接或 BV 号','歌名、歌詞、網易雲連結或 BV 號','曲名・歌詞・NetEase URL・BV','Title, lyrics, NetEase link or BV')+'"><div class="row"><label><input id="words" type="checkbox"> '+L('按歌词','用歌詞','歌詞','Lyrics')+'</label><button type="submit" hidden></button><button class="primary" id="netSearch" type="button">'+icon('search')+L('网易云音乐','網易雲音樂','NetEase','NetEase')+'</button><button type="button" id="bsearch">'+icon('search')+'Bilibili</button></div></form><div id="results"></div><button id="local">'+icon('upload')+L('导入音频 / MV','匯入音訊 / MV','音楽 / MV','Import audio / MV')+'</button><div class="row"><div class="grow"><strong>'+demoTitle+'</strong><small>'+demoArtist+'</small></div><button id="demo">'+icon('plus')+'</button></div>')
 $('local').onclick=()=>localSong();neteaseButton()
 let saved=document.createElement('div');saved.id='saved';$('local').after(saved);loadLibrary(saved)
 $('demo').onclick=()=>{demo();dialog.close()}
 if(practice){
  $('heading').textContent='练习室 · 选曲分析'
  window.findPracticeFiles?.()
  $('local').textContent='选择音频 / MP4'
  $('local').onclick=()=>window.openPractice(null,true)
  $('demo').textContent='分析练习曲'
  $('demo').onclick=()=>window.openPractice({demo:true,title:demoTitle,duration:40})
  dialog.addEventListener('close',()=>{if(!dialog.open)delete dialog.dataset.practice},{once:true})
 }
 const searchVideos=initBiliSearch(),box=$('results'),input=$('q'),form=$('query')
 const invalidate=()=>{box.searchAbort?.abort();box.replaceChildren()}
 input.addEventListener('input',invalidate)
 $('words').addEventListener('change',invalidate)
 dialog.addEventListener('close',()=>{if(!dialog.open||!box.isConnected)invalidate()},{once:true})
 form.onsubmit=async e=>{
 e.preventDefault()
 const q=input.value.trim()
 if(!q){invalidate();input.focus();return}
 if(searchVideos())return
 if(!/^\d+$/.test(q)&&playlistAddress(q))return openLists(playlistAddress(q))
 if(/BV[\da-z]{10}|https?:\/\/b23\.tv\//i.test(q)){songVideoSearch(box,q);return}
 const ctrl=box.searchAbort=new AbortController()
 const live=()=>box.isConnected&&dialog.open&&!ctrl.signal.aborted&&input.value.trim()===q
 set('results','…')
 let results
 try{
  const signal=AbortSignal.any([ctrl.signal,AbortSignal.timeout(15000)])
  const response=await fetch('/find?q='+encodeURIComponent(q)+'&lyric='+Number($('words').checked),{signal})
  if(!response.ok)throw Error()
  results=await response.json()
  if(!Array.isArray(results))throw Error()
  results=results.filter(x=>x&&(x.id||x.bv)&&typeof x.title==='string')
 }catch{
  if(!live())return
  box.textContent=L('网易云搜索暂不可用。','網易雲搜尋暫不可用。','NetEase 検索は利用できません。','NetEase search unavailable. ')
  const retry=document.createElement('button');retry.type='button'
  retry.textContent=L('重试','重試','再試行','Retry')
  retry.onclick=()=>form.requestSubmit()
  box.append(retry)
  if(typeof webMusicFallback==='function')webMusicFallback(box,q)
  return
 }
 if(!live())return
 set('results',results.map((x,i)=>'<div class="row"><div class="grow"><strong>'+esc(x.title)+'</strong><small>'+esc(songSource(x))+' · '+esc(x.artist)+' · '+time(x.duration||0)+'</small></div>'+(!x.bv?'<button class="pairMV" id="pair'+i+'">'+(x.mvid?'网易云 MV':L('配 MV','配 MV','MV 選択','Pair MV'))+'</button><button id="edit'+i+'" title="MV / LRC">'+icon('sliders-horizontal')+'</button>':'')+'<button id="choice'+i+'">'+icon('plus')+'</button></div>').join('')||'<p>'+L('试试歌名或完整 BV 号','試吓歌名','曲名か BV を確認','Try a title or BV')+'</p>')
 results.forEach((x,i)=>{window.addPractice?.($('choice'+i).parentElement,x);if($('pair'+i))$('pair'+i).onclick=()=>chooseNetMV(x);if($('edit'+i))$('edit'+i).onclick=()=>localSong(x);$('choice'+i).onclick=()=>{
 if(x.bv)return matchBili(x)
 enqueue(x.title,(fb,signal)=>prepareSong(x,{ai:true,keep:false},fb,signal))
 }});icons()
 };$('q').focus()
}
function platformUrl(x){return x.bv?'https://www.bilibili.com/video/'+x.bv:'https://music.163.com/#/song?id='+x.id}
function platform(x){
 modal(x.title,'<p><a href="'+platformUrl(x)+'" target="_blank" rel="noopener">'+L('打开音源','開啟音源','音源を開く','Open source')+' ↗</a></p>'+(x.bv?manual:''))
}
const manual=L('B 站视频跟随房间播放，浏览器可能需要点击开声。','B站跟播，瀏覽器可能要撳一下開聲。','再生にはタップが必要な場合があります。','Tap the player if sound is blocked.')
function localSong(x={}){
 modal(x.title||add,(x.id||x.bv?'<p><a target="_blank" rel="noopener" href="'+platformUrl(x)+'">'+esc(x.artist)+' ↗</a></p>':'')+(x.bv?manual:'')+
 '<input id="title" value="'+esc(x.title)+'" placeholder="'+L('歌名','歌名','曲名','Title')+'"><p>'+L('伴奏、歌曲或 MV · 最多 300 MB','伴奏、歌曲或 MV · 最多 300 MB','伴奏・曲・MV · 300 MB','Backing track, song or MV · 300 MB')+'</p><input type="file" id="file" accept="audio/*,video/mp4,video/webm"><details><summary>'+L('另配无声 MV 画面（可选）','另配 MV 畫面（可選）','別の MV 映像（任意）','Optional separate muted MV')+'</summary><input type="file" id="visual" accept="video/mp4,video/webm"></details><p>'+L('同步歌词 .lrc（可选）','同步歌詞 .lrc（可選）','歌詞 .lrc（任意）','Timed lyrics .lrc (optional)')+'</p><input type="file" id="lrc" accept=".lrc,.txt"><p>'+L('AI 旋律参考 · 可选同时间轴的干声','AI 旋律 · 可揀同步清唱','AI ガイド用の同期ボーカル（任意）','Optional aligned vocal stem for AI guide')+'</p><input type="file" id="stem" accept="audio/*"><label><input type="checkbox" id="ai" checked> '+L('仅从所选独唱干声提取标准音高','只用獨唱人聲分析標準音高','独唱トラックのみを解析','Use only isolated vocals for guide pitch')+'</label><p><label><input type="checkbox" id="keep" checked> '+L('我有保存权限，缓存到此浏览器供下次点唱','我有儲存權限，留喺呢部機下次唱','保存許可があり、この端末に保存する','I have permission to save for replay on this browser')+'</label></p><p id="feedback"></p><button class="primary" id="submitSong">'+add+'</button>')
 if(!x.id&&!x.bv)$('lrc').insertAdjacentHTML('afterend','<label><input type="checkbox" id="lookupTitle"> '+L('用歌名在网易云匹配同步歌词','用歌名配對網易雲歌詞','曲名で歌詞を検索','Look up timed lyrics by title')+'</label>')
 // Keep only explicitly saved videos in the personal library.
 const temporary=()=>{$('keep').checked=!x.bv&&!$('visual').files.length&&!$('file').files[0]?.type.startsWith('video/')}
 $('file').addEventListener('change',temporary);$('visual').addEventListener('change',temporary);temporary()
 let matched=x.id?findMV(x):null
 $('submitSong').onclick=async()=>{
 let btn=$('submitSong'),fb=$('feedback'),visual=$('visual').files[0],file=$('file').files[0],stem=$('stem').files[0],lrc=$('lrc').files[0],ai=$('ai').checked,keep=$('keep').checked
 let song={...x,title:$('title').value||file?.name||x.title}
 if(!file&&!x.id&&!x.bv||file?.size>300000000||visual?.size>300000000||stem?.size>80000000||lrc?.size>1000000){fb.textContent=L('请选择有效文件','請揀有效檔案','ファイルを確認','Choose a valid file');return}
 const opts={file,stem,visual,lrc,ai,keep,lookup:$('lookupTitle')?.checked,matched,bvSelect:$('biliMV')}
 btn.disabled=true
 enqueue(song.title,(status,signal)=>prepareSong(song,opts,status,signal))
 }
}
async function extract(buffer,update,signal){
 let off=new OfflineAudioContext(1,Math.ceil(buffer.duration*22050),22050),src=off.createBufferSource();src.buffer=buffer;src.connect(off.destination);src.start()
 let data=(await off.startRendering()).getChannelData(0)
 return new Promise((resolve,reject)=>{signal?.throwIfAborted();let worker=new Worker('/worker.js');signal?.addEventListener('abort',()=>{worker.terminate();reject(signal.reason)},{once:true});worker.onerror=e=>{worker.terminate();reject(Error(e.message))};worker.onmessage=({data:d})=>{if(d.progress!=null)return update(d.progress);worker.terminate();if(d.error)reject(Error(d.error));else resolve(d.notes)};worker.postMessage(data,[data.buffer])})
}
const voiceTimes=new Map(),activeVoices=new Set()
function flushVoices(){
 voiceRelay.reset();network.reset()
 for(const src of activeVoices)src.stop()
 activeVoices.clear();voiceTimes.clear();voiceTime=0
}
let choirId=null,micSongId=null
// Only continue an already live lead input into the same person's next slot.
// A reservation keeps its UID as it loads. No frames leave while t is empty.
function handoffMic(old){
 const next=a.lineup[0]
 const sameSlot=next&&next.uid===micSongId
 const continuing=old?.by===me&&old.uid===micSongId&&a.autoStart&&localStorage.keepLeadMic!=='off'
 if(!choirId&&processor&&stream?.getAudioTracks().some(track=>track.readyState==='live')&&
    next?.by===me&&(sameSlot||continuing)){
  if(!sameSlot)finishRecording()
  micSongId=next.uid
  if(t&&s.connected)s.emit('choir',micSongId,true,voiceTiming.mixDelay())
  return
 }
 stopMic()
}
function finishRecording(){
 if(rec?.state!=='recording')return
 rec.stop()
 if(recordBus)try{input?.disconnect(recordBus)}catch{}
 recordBus=null
}
function micLabel(){
 $('mic').disabled=!t&&!stream
 const duet=t&&!mine()
 const caption=duet?(stream?L('退出合唱','退出合唱','退出','Leave'):L('合唱','合唱','合唱','Duet')):stream?L('关麦','關咪','ミュート','Mute'):micText
 $('mic').title=caption;$('mic').classList.toggle('chorus',!!duet)
 set('mic',label(stream?'mic':'mic-off',caption));$('mic').classList.toggle('live',!!stream);icons()}
function stopMic(){
 voiceRelay.resetSend()
 voiceTiming.stop();stopMonitor()
 if(micSongId&&s.connected)s.emit('choir',micSongId,false)
 choirId=null;micSongId=null;trace=[];previewTrace=[]
 finishRecording()
 stream?.getTracks().forEach(track=>track.stop());input?.disconnect();processor?.port?.close();processor?.disconnect();processor=null;stream=null;p=0;micLabel();paintAuto()
}
async function toggleMic(){
 if(stream)return stopMic()
 if(!t)return
 try{
 unlock()
 let uid=t.uid,media=await soundDevices.capture()
 if(!hall.active()||t?.uid!==uid||stream){media.getTracks().forEach(track=>track.stop());return}
 stream=media;micSongId=uid;audience.live();input=ctx.createMediaStreamSource(stream)
 try{
 if(!ctx.loadedCapture){await ctx.audioWorklet.addModule('/capture.js');ctx.loadedCapture=true}
 if(stream!==media)return
 processor=new AudioWorkletNode(ctx,'echo-input',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]})
 }catch{if(stream!==media)return;processor=ctx.createScriptProcessor(ctx.sampleRate>60000?2048:1024,1,1)}
 const size=ctx.sampleRate>60000?4096:2048
 const detector=Pitchy.PitchDetector.forFloat32Array(size),analysis=new Float32Array(size)
 const trackVoice=voiceTracker()
 const captureNode=processor,pcm24=speechSampler(ctx.sampleRate)
 const processFrame=(x,midpoint)=>{
 if(!stream||processor!==captureNode||!t||t.uid!==micSongId)return
 voiceTiming.taps(x,midpoint,ctx.sampleRate)
 // Keep the full pitch window while sending smaller, non-overlapping audio packets.
 analysis.copyWithin(0,x.length);analysis.set(x,analysis.length-x.length)
 const second=voiceTiming.second(midpoint-(analysis.length-x.length)/(2*ctx.sampleRate))
 if(second==null||playing&&music.seeking)return
 let [hz,c]=detector.findPitch(analysis,ctx.sampleRate)
 const [measured,display]=trackVoice(hz,c,analysis,midpoint)
 p=display
 if(!playing){if(base===0)previewPitch(midpoint,p);if(capture)capture.push(measureVoice(analysis,p?hz:0,ctx.sampleRate,pos()));return}
 // One timestamp per hop for the pitch trace, technique analysis and scoring.
 observeSinging(analysis,measured?hz:0,c,ctx.sampleRate,second)
 trackPitch(second,p)
 clip.push(x.slice());if(clip.length>ctx.sampleRate*20/x.length)clip.shift()
 const b=pcm24(x)
 const packetTime=mediaClock()-(Math.max(0,ctx.currentTime-midpoint)+voiceTiming.mixDelay()/1000)*(t.bv?1:music.playbackRate)
 transmit(t.uid,b.buffer,p,second,roomTime.capture(ctx,midpoint),[a.mixEpoch||0,packetTime])
 }
 if(processor.port)processor.port.onmessage=({data})=>{if(ctx.currentTime-data.at<.6)processFrame(data.x,data.at)}
 else processor.onaudioprocess=e=>processFrame(e.inputBuffer.getChannelData(0),ctx.currentTime-e.inputBuffer.duration/2)
 input.connect(processor);processor.connect(ctx.destination);trace=[];p=0
 if(!mine())choirId=uid
 soundDevices.observe(media);voiceTiming.refresh();paintAuto()
 s.emit('choir',uid,true,voiceTiming.mixDelay())
 micLabel()
 }catch(e){stopMic();toast(L('请允许麦克风并使用 HTTPS','請准許咪高峰並用 HTTPS','HTTPS とマイク権限を確認','Check HTTPS and microphone permission')+' · '+e.name)}
}
function hear(uid,buf,note,at,sender=t?.by,rate=24000,stamp,direct=false,mix=null){
 if(mix&&(mix[0]!==a?.mixEpoch||!Number.isFinite(mix[1])))return
 if(!ctx||!playing||uid!==t?.uid||buf.byteLength%2||Number.isFinite(at)&&Math.abs(mediaClock()-at)>1.6)return
 let decoded=buf instanceof Float32Array,x=decoded?buf:new Int16Array(buf),b=ctx.createBuffer(1,x.length,rate),y=b.getChannelData(0)
 if(decoded)y.set(x)
 else for(let i=0;i<x.length;i++)y[i]=x[i]/32768
 let src=ctx.createBufferSource();src.buffer=b;src.connect(ctx.destination)
 const scheduled=network.schedule(sender,ctx.currentTime,b.duration,stamp,direct,mix)
 if(scheduled==null){src.disconnect();return}
 voiceTime=scheduled
 let expected=uid
 if(sender===t.by&&!stream)setTimeout(()=>{if(activeVoices.has(src)&&!stream&&playing&&t?.uid===expected){p=note;lastVoice=performance.now();trackPitch(Number.isFinite(at)?at:mediaClock(),note)}},Math.max(0,(voiceTime-ctx.currentTime)*1000))
 activeVoices.add(src);src.onended=()=>activeVoices.delete(src);src.start(voiceTime);voiceTime+=b.duration;voiceTimes.set(sender,voiceTime)
}
async function record(){
 if(rec?.state==='recording'){finishRecording();return}
 if(!stream)await toggleMic()
 if(!stream||!mine()||!t)return
 const bus=recordBus=ctx.createMediaStreamDestination()
 bus.channelCount=1;input.connect(bus)
 let chunks=[],r=rec=new MediaRecorder(bus.stream),title=t.title
 r.ondataavailable=e=>chunks.push(e.data);r.onstop=()=>{
 try{input?.disconnect(bus)}catch{}
 bus.stream.getTracks().forEach(track=>track.stop());if(recordBus===bus)recordBus=null
 let link=document.createElement('a');link.href=URL.createObjectURL(new Blob(chunks,{type:r.mimeType}));link.download=title+(r.mimeType.includes('mp4')?'.m4a':'.webm');link.click();setTimeout(()=>URL.revokeObjectURL(link.href),60000);if(rec===r)$('record').classList.remove('live')
 };r.start();$('record').classList.add('live');toast(L('正在录制干声，再按一次保存','錄緊聲，再撳保存','録音中。もう一度押して保存','Recording vocals. Tap again to save'))
}
function review(r){
 if(r.score==null)return L('未评分','未評分','採点なし','Unscored')
 let msg=r.coverage<.6?L('试着把长音唱满','試吓唱足長音','ロングトーンを伸ばそう','Hold notes longer'):r.bias>.35?L('整体偏高，试着放松下行','有啲高，放鬆少少','少し高めです','Ease the pitch down'):r.bias<-.35?L('音高偏低，起音再抬一点','低咗少少，起音高啲','少し低めです','Lift your pitch slightly'):r.score>=85?L('音准很稳，继续保持！','音準好穩！','音程が安定しています','Great pitch control!'):L('跟着音轨练习换音','跟音軌練轉音','音の切替を練習しよう','Practice note transitions')
 const basis=r.keyRange?' · '+L('评分基准','評分基準','採点キー','Scoring key')+' '+[...new Set(r.keyRange)].map(keyName).join(' ~ '):''
 return (r.ai?'AI ≈ ':'')+r.score+'/100 · '+msg+basis
}
function finish(){
 let good=stats.filter(Number.isFinite),n=good.length
 const keyRange=features.reduce((span,f)=>f.ref==null?span:[Math.min(span[0],f.key),Math.max(span[1],f.key)],[Infinity,-Infinity])
 control('end',n<15?null:{keyRange,score:Math.round(good.reduce((v,d)=>v+100*Math.exp(-d*d/2),0)/stats.length),bias:good.reduce((a,b)=>a+b,0)/n,coverage:n/stats.length,ai:!t.demo})
}
async function showHistory(){
 let rows=await get('/history')
 await Promise.all(rows.map(async r=>{r.report=await library('get','report/'+prefix()+r.at).catch(()=>null)}))
 modal(historyText,rows.map(r=>'<div class="row"><div class="grow"><strong>'+esc(r.title)+'</strong><small>'+new Date(r.at).toLocaleString()+' · '+time(r.seconds)+'</small><div class="accent">'+review(r)+'</div>'+(r.report?'<details><summary>'+L('分析详情','分析詳情','詳細','Details')+'</summary>'+voiceReport(r.report)+'</details>':'')+'</div></div>').join('')||'<p>'+L('唱完第一首歌后在这里查看','唱完就有紀錄','歌うとここに表示されます','Finish a song to see it here')+'</p>')
}
const roll=$('roll'),g=roll.getContext('2d')
let lastDraw=0
function draw(now){
 requestAnimationFrame(draw)
 if(!hall.active()||now-lastDraw<14||!a)return;lastDraw=now
 let z=mediaClock(),end=t?.duration||0,notes=t?.notes||emptyGuide,clock=z+offset,plan=lyricTimeline(notes),i=plan.rows.findLastIndex(l=>l[0]<=clock)
 if(playing&&mine()&&end&&z>end+1){finish();playing=false}
 if(playing&&t?.mv&&!mv.seeking&&mv.readyState>=2&&z<mv.duration&&Math.abs(mv.currentTime-z)>.2){mv.currentTime=z;repairs++}
 correctDrift()
 paintLyrics(showEntry(i,clock,plan),clock,plan)
 showPosition(z,end,plan);syncBacking()
 let w=roll.clientWidth,h=roll.clientHeight
 if(roll.width!==w*2||roll.height!==h*2){roll.width=w*2;roll.height=h*2}
 g.setTransform(2,0,0,2,0,0);g.clearRect(0,0,w,h)
 drawGuide(w,h,z,notes,clock)
}
queueMicrotask(init)


async function recap(r){
 let samples=clip;clip=[]
 let info=describeVoice(features,profiles)
 if(info)info.technique=techniqueReview(features,lyricTimeline().rows)
 if(info)library('put','report/'+prefix()+r.at,info).catch(()=>{})
 const el=resultCard(r,info)
 if(!samples.length||!ctx)return
 let buffer=ctx.createBuffer(1,samples.length*samples[0].length,ctx.sampleRate)
 samples.forEach((v,i)=>buffer.copyToChannel(v,0,i*samples[0].length))
 try{
 let ns=await extract(buffer,v=>el.textContent='Basic Pitch · '+Math.round(v*100)+'%')
 if(!ns.length){el.textContent=L('清晰音符不足','清楚音符不足','音符が不足しています','Too few clear notes');return}
 let nsSorted=ns.map(x=>x[2]).sort((a,b)=>a-b)
 let note=q=>{let n=nsSorted[Math.floor(q*(ns.length-1))];return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1)}
 let longest=Math.max(...ns.map(n=>n[1]))
 el.innerHTML='<p>'+L('AI 人声分析 · 末段','AI 人聲分析 · 尾段','AI ボーカル分析 · 終盤','AI vocal analysis · last')+' '+buffer.duration.toFixed(1)+' s</p><h2>'+note(.1)+' – '+note(.9)+' · '+longest.toFixed(2)+' s</h2><p>'+L('常用音域（10%–90%）与最长连续同音','常用音域同最長同音','主な音域と最長持続音','Typical pitch range and longest steady note')+'</p>'
 }catch{el.textContent=L('本机 AI 不可用','本機 AI 無法使用','AI を利用できません','Local AI unavailable')}
}

function matchBili(video){
 const room=a.code
 modal(L('选择歌词','揀歌詞','歌詞を選択','Choose lyrics'),
  '<div id="lyricPick"><strong class="pickSource"></strong><small id="pickMeta"></small>'+
  '<form id="match"><input id="matchTitle" required maxlength="140" aria-label="NetEase"><div class="row"><label><input id="byWords" type="checkbox"> '+L('按歌词','按歌詞','歌詞','Lyrics')+'</label><button>'+L('搜索网易云','搜尋網易雲','NetEase 検索','Search NetEase')+'</button></div></form>'+
  '<div id="matches"></div><div id="pickPreview" role="status"></div>'+
  '<div class="pickActions"><button id="plain">'+L('不配歌词，直接点歌','唔配歌詞，直接點歌','歌詞なしで予約','Queue without lyrics')+'</button><button class="primary" disabled id="confirmLyrics">'+L('确认点歌','確認點歌','予約する','Confirm song')+'</button></div>'+
  '<div class="pickActions"><button id="pickLocal">'+L('本地音频 / LRC','本機音訊 / LRC','ローカル / LRC','Local audio / LRC')+'</button></div></div>')
 const root=$('lyricPick'),box=$('matches'),preview=$('pickPreview'),confirm=$('confirmLyrics')
 root.querySelector('.pickSource').textContent=video.title
 $('pickMeta').textContent=['Bilibili',video.artist,video.duration?time(video.duration):''].filter(Boolean).join(' · ')
 let request=0,selected=null,done=false,lookup
 const active=()=>!done&&dialog.open&&root.isConnected&&a?.code===room&&hall.active()
 const cancelLookup=()=>{lookup?.abort();lookup=null}
 const clear=()=>{cancelLookup();selected=null;confirm.disabled=true;preview.textContent=''}
 const startLookup=()=>{lookup=new AbortController();return AbortSignal.any([lookup.signal,AbortSignal.timeout(12000)])}
 dialog.addEventListener('close',()=>{if(!active())cancelLookup()},{once:true})
 function commit(song){
  if(!active())return
  done=true;cancelLookup();enqueue(song.title,(fb,signal)=>prepareSong(song,{},fb,signal))
 }
 $('pickLocal').onclick=()=>{cancelLookup();localSong(selected||video)}
 $('plain').onclick=()=>commit({...video,skipLyrics:true})
 confirm.onclick=()=>{if(selected)commit(selected)}
 $('matchTitle').value=songTerm(video)||video.title
 $('match').onsubmit=async e=>{
  e.preventDefault();clear();box.textContent='…'
  const seq=++request,q=$('matchTitle').value.trim(),lyric=$('byWords').checked
  if(!q){box.replaceChildren();return}
  let list
  try{list=await lyricCandidates(video,q,lyric,q===songTerm(video),startLookup())}
  catch{
   if(seq===request&&active())box.textContent=L('暂时无法搜索，请重试或直接点歌。','搜尋暫時無法使用。','検索できません。再試行してください。','Search unavailable. Retry or queue without lyrics.')
   return
  }
  if(seq!==request||!active())return
  box.replaceChildren();box.scrollTop=0
  if(!list.length)box.textContent=L('未找到歌曲，试试原文歌名或按歌词搜。','試下原文歌名或歌詞。','原題または歌詞で検索してください。','Try the original title or search by lyrics.')
  for(const {x,info} of list){
   const b=document.createElement('button')
   b.dataset.lyricId=x.id;b.setAttribute('aria-pressed','false')
   const delta=info.delta==null?'':Math.round(x.duration-video.duration)
   const diff=delta===''?'':delta===0?L('时长相同','時長相同','同じ長さ','Same length'):(delta>0?'+':'')+delta+' s'
   const hint=info.mismatch?L('版本可能不同','版本可能唔同','別バージョン','Check edition'):diff
   b.innerHTML='<span class="grow"><strong>'+esc(x.title)+'</strong><small>'+esc(x.artist||'')+'</small></span><span class="pickTime">'+(x.duration>0?time(x.duration):'—')+'<small>'+hint+'</small></span>'
   if(info.mismatch||info.delta>10)b.className='pickCheck'
   b.onclick=async()=>{
    const id=++request
    clear()
    for(const row of box.children)row.setAttribute('aria-pressed',String(row===b))
    preview.textContent=L('正在读取歌词…','讀取歌詞…','歌詞を取得中','Loading lyrics…')
    const words=await getWords(x.id,startLookup()).catch(()=>({}))
    if(id!==request||!active())return
    if(!words.lrc){preview.textContent=L('没有同步歌词，请换一个版本。','請揀其他版本。','別のバージョンを選んでください。','No timed lyrics. Try another version.');return}
    selected={...video,...words}
    preview.textContent=parse(words.lrc).filter(row=>row[1]).slice(0,2).map(row=>row[1]).join('\n')
    confirm.disabled=false
   }
   box.append(b)
  }
 }
 $('matchTitle').oninput=$('byWords').onchange=()=>{request++;clear();box.replaceChildren()}
 if(!$('matchTitle').value.startsWith('BV'))$('match').requestSubmit()
}
function durationOf(file,signal){
 return new Promise((resolve,reject)=>{
  signal?.throwIfAborted()
  const v=document.createElement('video'),url=URL.createObjectURL(file)
  function finish(error){
   const duration=v.duration
   clearTimeout(timeout)
   signal?.removeEventListener('abort',cancel)
   v.onloadedmetadata=v.onerror=null
   v.removeAttribute('src');v.load();URL.revokeObjectURL(url)
   if(error)reject(error)
   else if(!(duration>0&&duration<=3600))reject(Error('60 min max'))
   else resolve(duration)
  }
  const cancel=()=>finish(signal.reason)
  const timeout=setTimeout(()=>finish(Error(L('读取媒体超时','讀取媒體逾時','読み込みがタイムアウトしました','Media timeout'))),30000)
  signal?.addEventListener('abort',cancel,{once:true})
  v.preload='metadata'
  v.onloadedmetadata=()=>finish()
  v.onerror=()=>finish(Error('MP4 / WebM · '+L('无法解码','播唔到','再生不可','Unsupported codec')))
  v.src=url
 })
}
function uploadMedia(file,el,signal){
 return new Promise((resolve,reject)=>{
 let form=new FormData(),xhr=new XMLHttpRequest()
 form.append('file',file);xhr.open('POST','/audio')
 xhr.upload.onprogress=e=>{if(e.total)el.textContent='↑ '+Math.round(e.loaded/e.total*100)+'%'}
 xhr.onload=()=>{if(xhr.status!==200)return reject(Error('Upload '+xhr.status));let id=JSON.parse(xhr.responseText).file;localFiles.set(id,file);resolve(id)}
 signal?.throwIfAborted();signal?.addEventListener('abort',()=>xhr.abort(),{once:true});xhr.onabort=()=>reject(Error('Canceled'));xhr.timeout=300000;xhr.ontimeout=()=>reject(Error('Upload timeout'));xhr.onerror=()=>reject(Error('Upload error'));xhr.send(form)
 })
}
function paintLyrics(index,clock,plan){
 let j=Math.max(index,0),raw=lines[j]?.[1]??($('stage').classList.contains('cinema')?'':t?.title||add)
 let next=lines[j+1]?.[1]??(lines.length?'':t?L('暂无同步歌词 · 可在点歌区补齐','未有同步歌詞 · 點歌區可加入','歌詞を追加できます','Add timed lyrics in the queue'):'EchoParty')
 let line=$('line'),preview=$('next'),tag=/<(\d+):(\d+(?:\.\d+)?)>/g
 let text=raw.replace(tag,''),following=next.replace(tag,'')
 if(line.dataset.raw!==raw){
 line.dataset.raw=raw;line.replaceChildren()
 let chars=Array.from(text),fr=document.createDocumentFragment()
 for(let ch of chars){let span=document.createElement('span');span.textContent=ch;fr.append(span)}
 line.append(fr);line.classList.toggle('dense',chars.length>26)
 }
 if(preview.textContent!==following)preview.textContent=following
 paintAlbum(j,tag,clock)
 let n=line.children.length,points=lines.length?timingFor(j,plan).points:[]
 let k=points.findLastIndex(pair=>pair[1]<=clock),lit=0
 if(k>=0){let [x,u]=points[k],[y,v]=points[k+1]||[n,u];lit=x+(y-x)*Math.min(1,(clock-u)/Math.max(.001,v-u))}
 if(lines.length)followPhrase(line,lit/Math.max(n,1))
 for(let b=0;b<n;b++){
 let value=Math.min(100,Math.max(0,Math.round((lit-b)*100)))+'%'
 if(line.children[b].style.getPropertyValue('--lit')!==value)line.children[b].style.setProperty('--lit',value)
 }
}
const defaultInk='#54baff'
function applyLyricInk(color){
 if(!/^#[0-9a-f]{6}$/i.test(color))color=defaultInk
 document.documentElement.style.setProperty('--lyric-ink',color)
 return color
}
applyLyricInk(localStorage.echoLyricInk)
function lyricPalette(){
 const section=document.createElement('section')
 section.id='lyricPalette'
 const title=L('歌词高亮颜色','歌詞高亮顏色','歌詞のハイライト','Lyric highlight')
 const custom=L('自选','自訂','自由選択','Custom')
 section.innerHTML='<div><strong>'+title+'</strong><span><b>'+L('让星光','讓星光','星の光','Starlight')+'</b>'+L('落在肩上','落在肩上','を浴びて',' on me')+'</span></div><div role="group"></div>'
 const row=section.lastElementChild
 row.setAttribute('aria-label',title)
 const picker=document.createElement('input')
 picker.type='color';picker.id='lyricColor';picker.setAttribute('aria-label',custom)
 function select(color,save=true){
  picker.value=applyLyricInk(color)
  for(const button of row.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.value===picker.value))
  if(save)localStorage.echoLyricInk=picker.value
 }
 for(const [value,name] of [
  [defaultInk,L('亮蓝 · 默认','亮藍 · 預設','ブルー · 標準','Blue · Default')],
  ['#ffda71',L('金黄','金黃','ゴールド','Gold')],
  ['#ff84b8',L('粉红','粉紅','ピンク','Pink')],
  ['#65f2cd',L('薄荷绿','薄荷綠','ミント','Mint')],
  ['#c19aff',L('浅紫','淺紫','パープル','Purple')]
 ]){
  const swatch=document.createElement('button')
  swatch.type='button';swatch.value=value;swatch.title=name;swatch.setAttribute('aria-label',name)
  swatch.style.setProperty('--ink',value);swatch.onclick=()=>select(value)
  row.append(swatch)
 }
 const label=document.createElement('label')
 label.append(picker,custom);row.append(label)
 picker.oninput=()=>select(picker.value)
 select(localStorage.echoLyricInk,false)
 body.prepend(section)
}
async function settings(){
 modal($('device').title,'<p>'+L('歌词提前量（秒）','歌詞提前量（秒）','歌詞の先行時間（秒）','Lyrics advance (seconds)')+'</p><div class="row"><button id="minus">− 0.2 s</button><b id="shift">'+offset.toFixed(1)+'</b><button id="plus">+ 0.2 s</button><button id="zero">0</button></div><p>'+L('播放时开麦会把歌声发送到房间。暂停试唱仅本机可见，不计分。手动录音会持续到停止或切歌。','播放時開咪會傳聲到房間。暫停試唱只限本機，錄音持續到停止或切歌。','再生中は歌声を共有。停止中の練習は採点・送信しません。録音は停止または曲の変更まで続きます。','Vocals are shared during playback. Paused practice is local and unscored. Manual recording continues until stopped or the next song.')+'</p>')
 for(let [id,v] of [['minus',-.2],['plus',.2],['zero',0]])$(id).onclick=()=>{$('shift').textContent=(offset=v?offset+v:0).toFixed(1)}
 timingControl();soundDevices.open();mountCheck();inputSettings();voiceTiming.panel();bulletSettings();calibrationPanel();lyricPalette()

}
// Retain two playback slots. The room host also stages up to three eligible analyses.
let nextFrame=null
function videoKey(song){
 return JSON.stringify([song.uid,song.bv||song.biliMV,biliPlayerURL(),defaultQuality()])
}
function createVideoFrame(song,ahead){
 const frame=document.createElement('iframe')
 frame.id=ahead?'nextVideo':'video'
 frame.hidden=ahead
 frame.dataset.key=videoKey(song)
 restrictBiliFrame(frame);frame.allow='autoplay'
 const url=new URL(videoURL(song,!ahead&&playing),location.href)
 if(ahead){url.searchParams.set('muted','1');url.searchParams.set('t','0')}
 frame.src=url.href
 checkVideoStartup(frame)
 frame.style='width:100%;height:180px;border:none;border-radius:14px'
 $('lyric').before(frame)
 return frame
}
function discardNextVideo(){
 nextFrame?.remove();nextFrame=null
}
function stageNextVideo(){
 const next=a?.lineup?.[1]
 const eligible=next&&!next.loading&&(next.bv||next.biliMV)&&biliPlayerURL()===location.origin+'/echo-player'
 if(nextFrame&&(!eligible||nextFrame.dataset.key!==videoKey(next)))discardNextVideo()
 if(!eligible||!t||nextFrame||($('video')&&!videoBridge))return
 if(!t.bv&&!readyMedia.get(t.uid)?.ready)return
 nextFrame=createVideoFrame(next,true)
 nextFrame.dataset.uid=next.uid
}
window.addEventListener('message',e=>{
 if(!nextFrame||e.source!==nextFrame.contentWindow||e.origin!==location.origin||e.data?.echo!=='cache')return
 if(e.data.failed)nextFrame.dataset.failed='1'
 nextFrame.dataset.progress=e.data.failed?'':e.data.message||'✓'
 showVideoProgress()
})
function showVideoProgress(){
 if(!nextFrame)return
 const label=$('queue').querySelector('.isNext')
 if(label&&nextFrame.dataset.progress)label.textContent=L('下一首','下一首','次の曲','Next')+' '+(nextFrame.dataset.progress.match(/\d+%/)?.[0]||'✓')
}
let startWait=null
function startWhenReady(uid){
 if(!s.connected||!a.autoStart||t?.uid!==uid||!mine()||playing)return
 if(startWait?.uid!==uid)startWait={uid,since:performance.now()}
 if(startWait.sent)return
 const waitingVideo=$('video')&&playerOrigin($('video'))===location.origin&&!videoBridge
 const waitingAudio=!t.bv&&(music.readyState<3||t.mv&&mv.readyState<3)
 if(waitingVideo||waitingAudio){
  $('buffer').textContent=L('缓存后自动播放','快取後自動播放','準備後に再生','Waiting for media')
  clearTimeout(startWait.timer);startWait.timer=setTimeout(()=>startWhenReady(uid),200)
  return
 }
 const wait=(t.biliAudio||t.video||t.biliMV||t.mv)&&a.hasSeparator&&canSeparate(t)&&!t.notes?.length
 if(wait&&performance.now()-startWait.since<30000){
  clearTimeout(startWait.timer);startWait.timer=setTimeout(()=>startWhenReady(uid),250)
  $('buffer').textContent=L('等首段音高 · 可直接播放','等首段音高 · 可直接播放','ガイド待ち · 再生可','Waiting for guide · Play to skip')
  return
 }
 startWait.sent=true
 $('buffer').textContent=t.bv?'B站':'✓'
 control('readyNext')
}
const readyMedia=new Map()
function prepareQueue(changed){
 const list=a.lineup||a.queue
 for(const id of onlineMedia.keys())if(!list.some(item=>String(item.id)===id))onlineMedia.delete(id)
 const candidates=[...new Set([...a.queue.slice(0,2),...stemWindow()])]
 for(const [id,entry] of readyMedia)if(!candidates.some(x=>x.uid===id)){
  entry.abort.abort();for(const u of entry.urls)if(u.startsWith('blob:'))URL.revokeObjectURL(u)
  readyMedia.delete(id)
 }
 const entry=warm(t)
 if(!entry)$('buffer').textContent=t?.bv?L('B站','B站 · 請喺影片開聲','動画の音声をオン','Enable audio in the video'):''
 else{
  const id=t.uid
  $('play').disabled=!can()||(!entry.ready&&!playing)
  if(changed){
   $('buffer').textContent='↓'
   entry.promise.then(()=>{
    if(t?.uid!==id||entry.abort.signal.aborted)return
    music.src=entry.urls[0];if(t.mv)mv.src=entry.urls[1]
    $('play').disabled=!can();$('buffer').textContent=entry.fallback?'◌':'✓'
    syncMusic()
   })
  }
 }
 const later=()=>{for(const song of candidates)if(song!==t)warm(song);scheduleStems()}
 if(entry&&!entry.ready)entry.promise.then(()=>{if(!entry.abort.signal.aborted&&t?.uid===candidates[0]?.uid)prepareAhead()})
 else later()
}
function prepareAhead(){
 if(!a)return
 stageNextVideo()
 for(const song of [...a.queue.slice(1,2),...stemWindow()])warm(song)
 scheduleStems()
}
function warm(x){
 if(!x||x.bv)return
 if(readyMedia.has(x.uid))return readyMedia.get(x.uid)
 let e={abort:new AbortController,urls:[],ready:false}
 let audioDone
 e.audioReady=new Promise(resolve=>audioDone=resolve)
 readyMedia.set(x.uid,e)
 let urls=[x.demo?'/neon.mp3':x.file?'/audio/'+x.file:'/music/'+x.id]
 if(x.mv)urls.push('/audio/'+x.mv)
 e.promise=(async()=>{
 for(let url of urls){
 try{
 let direct=x.demo&&externalGuest?practiceBlob(guide):x.id&&url.startsWith('/music/')&&onlineMedia.has(String(x.id))?onlineMedia.get(String(x.id)):await directFile(x,url,e.abort.signal)
 if(e.abort.signal.aborted)return
 if(direct){if(!e.urls.length)e.audioBlob=direct;e.urls.push(URL.createObjectURL(direct));continue}
 let res=await fetch(url,{signal:AbortSignal.any([e.abort.signal,AbortSignal.timeout(120000)]),priority:x.uid===t?.uid?'high':'low'})
 if(!res.ok)throw Error('Media '+res.status)
 let size=Number(res.headers.get('content-length')),blob=await res.blob()
 if(!blob.size||(size&&size!==blob.size))throw Error('Incomplete download')
 if(e.abort.signal.aborted)return
 if(!e.urls.length)e.audioBlob=blob
 e.urls.push(URL.createObjectURL(blob))
 }catch{
 if(e.abort.signal.aborted)return
 e.fallback=true;e.urls.push(url)
 }finally{if(url===urls[0])audioDone()}
 }
 e.ready=true
 })()
 return e
}
function library(op,key,value){
 return new Promise((resolve,reject)=>{
 let open=indexedDB.open('EchoParty-library',1)
 open.onupgradeneeded=()=>open.result.createObjectStore('songs')
 open.onerror=()=>reject(open.error)
 open.onsuccess=()=>{
 let db=open.result,tx=db.transaction('songs',op==='get'||op==='getAllKeys'?'readonly':'readwrite')
 let store=tx.objectStore('songs'),req=op==='put'?store.put(value,key):op==='getAllKeys'?store.getAllKeys():store[op](key)
 tx.oncomplete=()=>{db.close();resolve(req.result)};tx.onabort=()=>{db.close();reject(tx.error)}
 }
 })
}
const prefix=()=>JSON.stringify(me)+'/'
function saveSong(song,file,visual){
 let key=prefix()+JSON.stringify([song.title,song.artist||'',song.id||song.bv||file?.name,song.duration,file?.size||0,visual?.size||0,songSource(song)])
 return library('put',key,{song,file,visual})
}
function savedSongIndex(keys){
 const scope=prefix(),index=[]
 for(const key of keys){
  if(typeof key!=='string'||!key.startsWith(scope))continue
  try{
   const [title,artist,id,duration,size,mvSize,origin]=JSON.parse(key.slice(scope.length))
   if(!title||typeof title!=='string')continue
   index.push({key,title,artist,id,duration,size,mvSize,origin,search:normSong([title,artist,id].join(' '))})
  }catch{}
 }
 return index
}
async function loadLibrary(box){
 const input=$('q'),index=savedSongIndex(await library('getAllKeys').catch(()=>[]))
 if(!index.length||!box.isConnected)return
 const label=L('本机收藏','本機收藏','保存済み','On this device'),batch=12
 let limit=batch,prior=''
 function draw(){
  const query=input.value.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if(prior!==input.value){prior=input.value;limit=query.length?3:batch}
  const rows=query.length?index.filter(row=>query.every(w=>row.search.includes(w))):index
  box.replaceChildren()
  if(!rows.length)return
  if(query.length)$('results').before(box)
  else $('local').after(box)
  box.innerHTML='<p>'+label+' · '+rows.length+'</p>'
  for(const {key,title,artist,id,duration,size,mvSize,origin} of rows.slice(0,limit)){
   const row=document.createElement('div')
   row.className='row'
   row.innerHTML='<div class="grow"><strong>'+esc(title)+'</strong><small>'+esc(origin||(/^BV/.test(String(id))?'Bilibili':label))+' · '+esc(artist||'')+' · '+time(duration||0)+' · '+(size||mvSize?(((size||0)+(mvSize||0))/1e6).toFixed(1)+' MB':'BV')+'</small></div><button>'+icon('plus')+'</button><button>'+icon('trash-2')+'</button>'
   box.append(row)
   const [play,remove]=row.querySelectorAll('button')
   play.setAttribute('aria-label',add+' · '+title)
   remove.setAttribute('aria-label',L('移除本机缓存','移除本機快取','保存分を削除','Remove local copy')+' · '+title)
   window.addPractice?.(row,{title,key,duration})
   play.onclick=()=>enqueue(title,async(status,signal)=>{
    let {song,file,visual}=await library('get',key)
    if(!song.vocalGuide)delete song.notes
    if(file){song.file=await uploadMedia(file,status,signal);delete song.id;delete song.bv}
    if(visual)song.mv=await uploadMedia(visual,status,signal)
    return song
   })
   remove.onclick=async()=>{
    if(!confirm(L('移除本机缓存？','移除本機快取？','保存分を削除？','Remove local copy?')))return
    await library('delete',key)
    const pos=index.findIndex(x=>x.key===key)
    if(pos>=0)index.splice(pos,1)
    if(box.isConnected)draw()
   }
  }
  if(rows.length>limit){
   const next=document.createElement('button')
   next.type='button';next.textContent=L('加载更多','載入更多','もっと見る','Load more')+' · '+(rows.length-limit)
   next.onclick=()=>{limit+=batch;draw()}
   box.append(next)
  }
  icons()
 }
 input.addEventListener('input',draw);draw()
}








