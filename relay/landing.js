export const landing=String.raw`<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark"><title>EchoParty · 回声派对</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100svh;background:radial-gradient(ellipse at 18% 78%,#38165a77,transparent 54%),radial-gradient(ellipse at 78% 12%,#6e1c4355,transparent 56%),#0c0a16;color:#fff;font:16px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;display:grid;grid-template-rows:auto 1fr auto;overflow-x:hidden}
header,footer{display:flex;align-items:center;justify-content:space-between;padding:clamp(18px,4vw,42px) 6vw;gap:12px}
header strong{font-size:23px;letter-spacing:-.7px;display:flex;align-items:center;gap:10px}
.logo{display:flex;gap:3px;align-items:center;justify-content:center;background:linear-gradient(145deg,#ff5381,#8d56ff);width:36px;height:36px;border-radius:12px}
.logo i{height:10px;width:3px;background:white;border-radius:4px}.logo i:nth-child(2){height:23px}.logo i:nth-child(3){height:16px}
select{border:1px solid #ffffff1f;color:#dfd7ef;background:#1d182b;padding:9px;border-radius:12px;font-size:14px}
main{width:min(450px,88vw);margin:auto;text-align:center;padding:15px 0 28px}
#art{display:flex;height:110px;align-items:center;justify-content:center;gap:5px;position:relative;margin:0 auto 14px}
#art i{width:clamp(4px,1.3vw,8px);height:var(--size);border-radius:18px;background:linear-gradient(#ff90af,#fa4b9c 54%,#9768fe);opacity:var(--opacity);box-shadow:0 0 15px #e53e9a3d}
.waiting #art i{animation:pulse 1.3s infinite alternate;animation-delay:var(--lag)}
@keyframes pulse{to{transform:scaleY(.46)}}
@media(prefers-reduced-motion:reduce){#art i{animation:none!important}}
h1{font-size:clamp(30px,6vw,40px);letter-spacing:-1px;margin:0 0 6px}
p{margin:0;color:#bfb3d0;line-height:1.6}form{margin:30px auto 0;max-width:400px}
label{position:relative;display:block}input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:text;font-size:18px}
#slots{display:grid;grid-template-columns:repeat(6,1fr);gap:clamp(5px,1.4vw,10px)}
#slots span{border:1px solid #ffffff24;background:#241e33;border-radius:14px;display:grid;place-items:center;height:clamp(58px,15vw,80px);font:600 clamp(26px,7vw,38px) "Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
#slots span:empty:after{content:'';width:9px;height:3px;border-radius:4px;background:#635873}
label:focus-within #slots .current{border-color:#ff659e;box-shadow:0 0 0 3px #ff509b28}
button{font:inherit;font-weight:700;cursor:pointer;width:100%;border:0;color:white;border-radius:16px;padding:16px 8px;background:linear-gradient(104deg,#ff477c,#c13da9);margin:18px 0 0}
button:hover{filter:brightness(1.15)}button:disabled{opacity:.55;cursor:wait}
#notice{min-height:3.3em;font-size:14px;margin-top:15px;color:#ffb1c8}#back{background:transparent;color:#eabfea}
footer{font-size:13px;justify-content:center;color:#9486a9}
</style></head>
<body><header><strong><span class="logo"><i></i><i></i><i></i><i></i></span>EchoParty</strong><select id="language" aria-label="Language"><option value="0">简体中文</option><option value="2">日本語</option><option value="3">English</option></select></header>
<main><div id="art" aria-hidden="true"></div><h1></h1><p id="hint"></p>
<form><label><div id="slots" aria-hidden="true"></div><input type="text" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" autocomplete="one-time-code" required></label><button type="submit" id="join"></button></form>
<button id="back" hidden></button><p role="status" id="notice"></p></main><footer></footer>
<script>
const $=q=>document.querySelector(q),input=$('input'),lang=$('select'),form=$('form'),notice=$('#notice')
const L=(...t)=>t[lang.value]||t[0]
let ticket=location.pathname.startsWith('/join')&&/^[a-f0-9]{48}$/.test(location.hash.slice(1))?location.hash.slice(1):'',pending=false,timer,rev=0
try{lang.value=['2','3'].includes(localStorage.lang)?localStorage.lang:'0'}catch{}
const heights=[8,16,11,29,17,40,23,12,49,70,42,28,61,95,71,35,50,84,56,24,12,41,65,33,24,39,20,13,17,9,5]
heights.forEach((h,i)=>{const bar=document.createElement('i');bar.style.cssText='--size:'+h+'%;--opacity:'+(1-Math.abs(i-15)/19)+';--lag:-'+i*.13+'s';$('#art').append(bar)})
const boxes=Array.from({length:6},()=>$('#slots').appendChild(document.createElement('span')))
function fill(){input.value=input.value.replace(/\D/g,'');boxes.forEach((b,i)=>{b.textContent=input.value[i]||'';b.className=i===input.value.length?'current':''})}
function render(){
 document.documentElement.lang=['zh-CN','zh-HK','ja','en'][lang.value]
 document.body.classList.toggle('waiting',!!ticket)
 $('h1').textContent=ticket?L('正在找朋友的房间','搵緊朋友間房','ルームを探しています','Finding your room'):L('加入朋友的房间','加入朋友間房','友達のルームに入る','Join your friends')
 $('#hint').textContent=ticket?L('房主开房后会自动进入，保持此页打开即可。','房主開房就會自動加入。','このまま待つと自動で入室します。','Leave this tab open to join when your host is ready.'):L('输入六位房间号，最后一位填好就进房。','輸入六位房號，即刻入房。','6桁の番号を入力すると自動で参加します。','Enter the six-digit room number to join automatically.')
 input.setAttribute('aria-label',L('六位房间号','六位房號','6桁の番号','Six-digit room number'))
 $('#join').textContent=L('进入房间','入房','入室','Join room')
 $('footer').textContent=L('在线 KTV　·　同步观影　·　语音聊天','一齊唱歌　·　同步睇戲　·　傾偈','カラオケ　·　同時視聴　·　ボイスチャット','Karaoke　·　Watch parties　·　Voice chat')
 $('#back').textContent=L('改用房间号','改用房號','番号で参加','Use a room number')
 $('#back').hidden=!ticket;form.hidden=!!ticket;fill()
}
async function enter(){
 if(pending||!ticket&&!/^\d{6}$/.test(input.value))return
 const gen=++rev
 pending=true;$('#join').disabled=true;notice.textContent=L('正在连接…','連接緊…','接続中…','Connecting…')
 try{
  const res=await fetch('/lookup',{method:'POST',headers:{'x-echo':'join'},body:ticket||input.value,signal:AbortSignal.timeout(9000)})
  if(gen!==rev)return
  if(res.ok){
   const {go}=await res.json()
   if(gen===rev&&/^[a-f0-9]{48}$/.test(go)){location.replace('/enter/'+go);return}
  }
  if(res.status===429)notice.textContent=L('尝试较多，请稍后再试。','請稍後重試。','少し待って再試行してください。','Too many attempts. Please wait a minute.')
  else notice.textContent=ticket?L('房主尚未开房，正在等候…','等緊房主開房…','ホストを待っています…','Waiting for the host…'):L('房间未开放，请核对六位号。','未開房，請核對房號。','番号を確認してください。','No open room. Check the number.')
 }catch{if(gen===rev)notice.textContent=L('网络暂时不可用，请重试。','請檢查網絡。','接続を確認してください。','Check your connection.')}
 if(gen!==rev)return
 pending=false;$('#join').disabled=false
 if(ticket)timer=setTimeout(enter,document.hidden?30000:6000)
 else input.select()
}
input.oninput=()=>{rev++;pending=false;$('#join').disabled=false;notice.textContent='';fill();if(input.value.length===6)enter()}
form.onsubmit=e=>{e.preventDefault();enter()}
$('#back').onclick=()=>location.replace('/')
lang.onchange=()=>{try{localStorage.lang=lang.value}catch{}render()}
render();if(ticket)enter()
</script></body></html>`
