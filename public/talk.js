// Mic capture is independent from the movie clock. No silence suppression or pitch gate.
let voiceCtx,talkStream,talkInput,talkNode,talkGain,talkBusy=false,listenVoices=true
const speakers=new Map(),meters=new Map()
function unlockTalk(){
 if(!voiceCtx){
 voiceCtx=new (window.AudioContext||window.webkitAudioContext)({latencyHint:'interactive'})
 soundDevices.contextReady()
 talkGain=voiceCtx.createGain();talkGain.connect(voiceCtx.destination)
 }
 if(voiceCtx.state!=='running')voiceCtx.resume()
}
function micButton(){
 btn('mic',talkStream?'mic':'mic-off',talkStream?L('关麦','關咪','ミュート','Mute'):L('开麦','開咪','マイク','Talk'),toggleTalk)
 $('mic').classList.toggle('on',!!talkStream)
 icons()
}
function meter(name){
 const el=$('list').children[a.people.indexOf(name)]
 if(!el)return
 el.classList.add('talk');clearTimeout(meters.get(name))
 meters.set(name,setTimeout(()=>el.classList.remove('talk'),240))
}
function stopTalk(){
 voiceRelay.resetSend()
 if(talkStream&&s.connected)s.emit('screenMic',false)
 talkStream?.getTracks().forEach(track=>track.stop());talkStream=null
 talkInput?.disconnect();talkNode?.port?.close();talkNode?.disconnect();talkNode=null
 micButton()
}
async function toggleTalk(){
 if(talkStream)return stopTalk()
 if(talkBusy||!s.connected)return
 talkBusy=true
 try{
 unlockTalk()
 let stream=await soundDevices.capture()
 if(!hall.active()||!s.connected){stream.getTracks().forEach(track=>track.stop());return}
 talkStream=stream
 soundDevices.observe(stream)
 talkInput=voiceCtx.createMediaStreamSource(stream)
 try{
 if(!voiceCtx.loaded){await voiceCtx.audioWorklet.addModule('/capture.js');voiceCtx.loaded=true}
 if(talkStream!==stream)return
 talkNode=new AudioWorkletNode(voiceCtx,'echo-input',{numberOfOutputs:1,outputChannelCount:[1]})
 }catch{talkNode=voiceCtx.createScriptProcessor(voiceCtx.sampleRate>60000?2048:1024,1,1)}
 const captureNode=talkNode,pcm24=speechSampler(voiceCtx.sampleRate)
 function speak(x,midpoint){
 if(talkNode!==captureNode||!talkStream||!s.connected)return
 const pcm=pcm24(x)
 if(pcm.some(v=>Math.abs(v)>240))meter(me)
 transmit('',pcm.buffer,0,0,roomTime.capture(voiceCtx,midpoint))
 }
 if(talkNode.port)talkNode.port.onmessage=e=>{if(voiceCtx.currentTime-e.data.at<.6)speak(e.data.x,e.data.at)}
 else talkNode.onaudioprocess=e=>speak(e.inputBuffer.getChannelData(0),voiceCtx.currentTime-e.inputBuffer.duration/2)
 s.emit('screenMic',true)
 talkInput.connect(talkNode);talkNode.connect(voiceCtx.destination);micButton()
 }catch(e){stopTalk();toast(L('请允许麦克风并使用 HTTPS 链接。','請允許咪高峰並用 HTTPS。','マイクと HTTPS を確認','Use HTTPS and allow microphone access.'))}
 finally{talkBusy=false}
}
function hearTalk(name,buf,rate=24000,stamp,direct=false){
 if(!hall.active()||!voiceCtx||!a?.choir.includes(name)||!buf?.byteLength||buf.byteLength%2||!listenVoices)return
 const decoded=buf instanceof Float32Array,raw=decoded?buf:new Int16Array(buf)
 const b=voiceCtx.createBuffer(1,raw.length,rate),data=b.getChannelData(0)
 if(decoded)data.set(raw)
 else for(let i=0;i<raw.length;i++)data[i]=raw[i]/32768
 if(data.some(v=>Math.abs(v)>.0073))meter(name)
 const src=voiceCtx.createBufferSource();src.buffer=b;src.connect(talkGain)
 const now=voiceCtx.currentTime
 const next=network.schedule(name,now,b.duration,stamp,direct)
 if(next==null){src.disconnect();return}
 network.track(src)
 src.start(next);speakers.set(name,next+b.duration)
}
function replaceTalk(next){
 const src=voiceCtx.createMediaStreamSource(next)
 src.connect(talkNode);talkInput.disconnect();talkStream=next;talkInput=src
}
function initTalk(){
 soundDevices.init({player:movie,current:()=>talkStream,context:()=>voiceCtx,stop:stopTalk,replace:replaceTalk})
 micButton()
 s.on('screenVoice',(who,buf,stamp)=>hearTalk(who,buf,24000,stamp))
 btn('voiceOut','sliders-horizontal',L('语音设置','語音設定','音声設定','Voice settings'),()=>{
 modal($('voiceOut').title,'<p>'+L('耳机直通保留轻声和尾音，使用外放时建议开启回声消除。','戴耳機用直通，外放可開回音消除。','ヘッドホン推奨。スピーカー使用時はエコー除去を選択。','Use headphones for raw mic input. Use echo cancellation with speakers.')+'</p><select id="voiceMode"><option value="off">'+L('耳机直通','耳機直通','ヘッドホン','Headphones · raw')+'</option><option value="on">'+L('扬声器防回声','外放防回音','スピーカー','Speaker · echo cancellation')+'</option></select><button id="muteTalk"></button>')
 soundDevices.open()
 bindInputMode($('voiceMode'),()=>talkStream,async()=>{stopTalk();await toggleTalk()})
 function refresh(){$('muteTalk').textContent=listenVoices?L('静音好友语音','靜音朋友語音','通話をミュート','Mute voices'):L('恢复好友语音','恢復語音','ミュート解除','Unmute voices')}
 $('muteTalk').onclick=()=>{listenVoices=!listenVoices;talkGain.gain.value=listenVoices?1:0;refresh()}
 refresh()
 },true);icons()
}
