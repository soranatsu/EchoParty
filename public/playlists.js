// Only the signed-in identity may read or change this public profile shortcut.
let cloudHome=null,cloudBound=null,sessionProfile=false
async function cloudProfile(uid){
 const r=await post('/cloud-profile',{account:me,uid})
 if(!r.ok)throw Error('profile')
 const info=await r.json()
 sessionProfile=info.transient
 cloudBound=info.uid?{kind:'user',id:info.uid}:null
 return cloudBound
}
function cloudProblem(){
 toast(L('未能保存或读取绑定，请检查登录状态','未能存取綁定，請檢查登入','アカウント設定を確認してください','Could not access binding. Check your sign-in.'))
}
function playlistAddress(value){
 const s=value.trim()
 if(/^\d{1,15}$/.test(s))return {kind:'user',id:s}
 const url=s.match(/https?:\/\/(?:y\.)?music\.163\.com\/[^\s]+/i)?.[0]
 if(!url)return
 const type=url.match(/\/(user\/home|user|playlist)(?:\?|\/)/i)?.[1]
 const id=url.match(/[?&]id=(\d{1,15})(?!\d)/)?.[1]||url.match(/\/(?:playlist|user)\/(\d{1,15})(?!\d)/)?.[1]
 if(type&&id)return {kind:type==='playlist'?'list':'user',id}
}
function neteaseButton(){
 const b=document.createElement('button')
 b.id='cloudLists';b.textContent=L('网易云歌单','網易雲歌單','NetEase リスト','NetEase playlists')
 $('local').before(b)
 b.onclick=async()=>{
  const typed=playlistAddress($('q').value)
  b.disabled=true
  try{cloudHome=await cloudProfile()}
  catch{cloudHome=cloudBound=null;cloudProblem()}
  finally{b.disabled=false}
  if(b.isConnected&&dialog.open)openLists(typed||cloudHome)
 }
}
function openLists(addr,bind=false){
 const name=L('网易云歌单','網易雲歌單','NetEase リスト','NetEase playlists')
 modal(name,'<div id="cloudNav"><button id="cloudBack"></button><button id="changeCloud"></button></div><div id="cloudBody"></div>')
 const box=$('cloudBody'),back=$('cloudBack'),change=$('changeCloud')
 change.textContent=L('切换主页','切換主頁','切替','Switch profile')
 change.onclick=()=>openLists()
 function binding(){
  $('cloudBinding')?.remove()
  if(!cloudBound)return
  const row=document.createElement('div'),text=document.createElement('button'),detach=document.createElement('button')
  row.id='cloudBinding'
  text.textContent=(sessionProfile?L('本次登录','今次登入','今回のみ','This session'):L('已绑定','已綁定','登録済み','Linked'))+' · '+cloudBound.id
  text.onclick=()=>openLists(cloudBound)
  detach.id='unbindCloud'
  detach.textContent=L('解绑','解除綁定','解除','Unlink')
  detach.onclick=async()=>{
   detach.disabled=true
   try{await cloudProfile(null);cloudHome=null;if(row.isConnected)openLists()}
   catch{detach.disabled=false;cloudProblem()}
  }
  row.append(text,detach);box.before(row)
 }
 binding()
 back.textContent='‹ '+(addr?.kind==='list'&&cloudHome?name:add)
 back.onclick=()=>addr?.kind==='list'&&cloudHome?openLists(cloudHome):songbook(dialog.dataset.practice?'practice':undefined)
 if(!addr){
  change.hidden=true
  box.innerHTML='<form><input required id="cloudId" autocomplete="off"><button class="primary">'+L('读取歌单','讀取歌單','開く','Open')+'</button></form><p>'+L('输入网易云用户 ID 或主页链接，成功读取后绑定到当前身份。只读取公开歌单。单独打开歌单链接不会更换绑定。','輸入用戶 ID 或主頁連結即可綁定，僅讀取公開歌單。歌單連結唔會改綁定。','公開プロフィール URL または ID を登録。プレイリスト URL は登録を変更しません。','Opening a profile or user ID links it to your current identity. Only public playlists are read. Playlist URLs do not change your link.')+'</p>'
  $('cloudId').placeholder=L('用户 ID / 主页或歌单链接','用戶 ID / 歌單連結','ユーザー ID / URL','User ID / URL')
  box.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   const value=playlistAddress($('cloudId').value)
   if(value)openLists(value,value.kind==='user')
   else toast(L('请使用完整的 music.163.com 链接或数字用户 ID','請用完整連結或數字 ID','完全な URL か ID を入力','Use a complete music.163.com link or numeric user ID'))
  }
  $('cloudId').focus()
  return
 }
 const ctrl=new AbortController()
 dialog.addEventListener('close',()=>ctrl.abort(),{once:true})
 const listMode=addr.kind==='list'
 box.innerHTML='<strong id="cloudTitle"></strong><input id="cloudFilter" type="search"><div id="cloudItems"></div><button id="cloudMore"></button>'
 const field=$('cloudFilter'),items=$('cloudItems'),more=$('cloudMore')
 field.placeholder=L('筛选已加载的名称或歌手','篩選已載入名稱或歌手','読込済みの曲名・歌手を検索','Filter loaded titles or artists')
 let rows=[],offset=0,limit=50,hasMore=false
 function draw(){
  items.replaceChildren()
  const word=field.value.trim().toLowerCase()
  const matches=rows.filter(x=>(x.title+' '+(x.artist||'')).toLowerCase().includes(word))
  if(!matches.length){
   const empty=document.createElement('p')
   empty.textContent=L('已加载的列表中没有匹配项','已載入清單中無結果','読み込んだ一覧に該当なし','No matches in the loaded list')
   items.append(empty)
  }
  for(const item of matches.slice(0,limit)){
   const row=document.createElement('button')
   row.className='cloudRow'
   const sub=listMode?item.artist+' · '+time(item.duration):item.count+' '+L('首','首','曲','tracks')
   row.innerHTML='<span><strong>'+esc(item.title)+'</strong><small>'+esc(sub)+'</small></span><i>'+(listMode?'＋':'›')+'</i>'
   if(listMode){
    const index=document.createElement('b')
    index.textContent=String(rows.indexOf(item)+1).padStart(2,'0')
    row.prepend(index)
   }else if(item.pic){
    const cover=document.createElement('img')
    cover.width=42;cover.height=42;cover.alt='';cover.loading='lazy';cover.referrerPolicy='no-referrer';cover.src=item.pic+'?param=100y100'
    cover.onerror=()=>cover.remove();row.prepend(cover)
   }
   row.onclick=()=>{
    if(!listMode)return openLists({kind:'list',id:item.id})
    enqueue(item.title,(fb,signal)=>prepareSong(item,{},fb,signal),true)
    const icon=row.querySelector('i');icon.textContent='✓';row.disabled=true
    setTimeout(()=>{row.disabled=false;icon.textContent='＋'},1400)
   }
   if(listMode){
    const pair=document.createElement('button'),wrap=document.createElement('div')
    pair.className='pairMV';pair.textContent=item.mvid?'网易云 MV':L('配 MV','配 MV','MV 選択','Pair MV')
    pair.onclick=()=>chooseNetMV(item)
    wrap.className='cloudTrack';wrap.append(row,pair);window.addPractice?.(wrap,item);items.append(wrap)
   }else items.append(row)
  }
  more.hidden=!hasMore&&matches.length<=limit;more.disabled=false
  more.textContent=L('加载更多','載入更多','もっと見る','Load more')
  more.onclick=()=>{limit+=50;if(matches.length<limit&&hasMore)load();else draw()}
 }
 field.oninput=()=>{limit=50;items.scrollTop=0;draw()}
 async function load(){
  more.hidden=true
  const title=$('cloudTitle');title.textContent=L('读取中…','讀取中…','読込中…','Loading…')
  try{
   const r=await fetch('/cloud-lists/'+addr.kind+'/'+addr.id+'?offset='+offset,{signal:ctrl.signal})
   const data=await r.json()
   if(!box.isConnected||ctrl.signal.aborted)return
   if(!r.ok||!data.items?.length)throw Error()
   if(!listMode){
    cloudHome=addr
    if(!offset&&bind&&cloudBound?.id!==addr.id){
     try{await cloudProfile(addr.id)}catch{cloudProblem()}
     if(!box.isConnected||ctrl.signal.aborted)return
     binding()
    }
    if(!offset&&cloudBound?.id!==addr.id){
     const link=document.createElement('button')
     link.textContent=L('绑定此主页','綁定此主頁','登録','Link profile')
     link.onclick=()=>openLists(addr,true)
     change.before(link)
    }
   }
   offset=data.next??offset+data.items.length;hasMore=data.more
   rows=Array.from(new Map([...rows,...data.items].map(x=>[x.id,x])).values())
   title.textContent=(data.title||name)+' · '+rows.length+(data.total?(' / '+data.total):'')
   draw()
  }catch{
   if(!box.isConnected)return
   title.textContent=L('暂无可读取内容，请确认公开权限或使用完整歌单链接','未能讀取公開歌單','公開リストを確認してください','No visible playlists. Check public access or the playlist URL.')
   more.hidden=false;more.textContent=L('重试','重試','再試行','Retry');more.onclick=load
  }
 }
 load()
}
