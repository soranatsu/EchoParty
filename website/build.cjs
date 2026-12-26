const fs=require('node:fs'),path=require('node:path')
process.chdir(__dirname)
const src=fs.readFileSync('../relay/landing.js','utf8')
const home=src.slice(src.indexOf('<!doctype'),src.lastIndexOf('</html>')+7)
const read=f=>fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'')
const html=home.replace("input=$('input')","input=$('form input')")
 .replace("const res=await fetch('/lookup'", `let live
  if(!ticket&&/^[1-9][0-9]{5}$/.test(input.value)){
   const n=input.value
   live=await fetch('/web-channel/'+n,{method:'POST',headers:{'x-echo':'join'},signal:AbortSignal.timeout(7000)}).catch(()=>null)
   if(gen!==rev)return
   const route=live?.headers.get('X-Echo-Route')
   if(live?.ok&&route!=='desktop')return location.replace('/?room='+n+(route==='bridge'?'&via=bridge':''))
   if(live?.status===409){
    notice.textContent=L('房主正在重连，稍后自动进入…','房主重連中…','ホスト再接続中…','Host reconnecting…')
    pending=false;$('#join').disabled=false
    timer=setTimeout(()=>{if(gen===rev)enter()},3500);return
   }
   if(route!=='desktop')live=null
  }
  const res=live||await fetch('/lookup'`)
 .replace("else notice.textContent=ticket?", "else if(res.status>=500&&!ticket)notice.textContent=L('查房暂时不可用，请稍后重试。','請稍後重試。','再試行してください。','Try again later.');else notice.textContent=ticket?")
 .replace('</style>',read('room.css')+'</style>')
 .replace('<main>', '<div class="rooms">'+read('room.html')+'<main>').replace('</main>', '</main></div>')
 .replace('render();if(ticket)enter()',read('room.js')+'\nrender();if(ticket)enter()')
 .replace('function render(){','function render(){\n renderPractice()')
fs.writeFileSync('site/index.html',html)

