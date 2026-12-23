// Selection and queue actions never seek the currently playing film.
let lastResults=null
function filmAction(ic,text,fn,compact=false){
 const b=document.createElement('button')
 b.type='button';b.innerHTML=compact?icon(ic):label(ic,text);b.title=text;b.setAttribute('aria-label',text)
 b.onclick=fn
 return b
}
function queueAllowed(){return !!a&&(owner()||!a.locked)}
function inRoom(x){return [a.film,...a.upNext||[]].some(y=>y?.bv===x.bv&&(y.part||1)===(x.part||1))}
function addToQueue(x,button){
 if(!queueAllowed())return toast(L('房主已锁定播放列表','房主已鎖定','ホストがロック中です','The host locked the queue'))
 button.disabled=true
 s.timeout(8000).emit('screenAdd',{...x,kind:'bili'},(err,status)=>{
  if(err||!['queued','ready','duplicate'].includes(status)){
   button.disabled=false
   return toast(status==='full'?L('播放列表已满','播放清單已滿','リストがいっぱいです','Queue full'):L('未能加入，请重试','未能加入','追加できません','Could not add video'))
  }
  button.innerHTML=owner()?icon('check'):label('check',L('已点','已點','追加済み','Added'));button.classList.add('picked');icons()
  if(button.isConnected&&dialog.open){
   const note=$('foundState')
   if(note)note.textContent=status==='ready'?L('已选片，回到放映厅即可播放','已選片','再生待ち','Ready to play'):L('已加入待播列表','已加入播放清單','追加しました','Added to queue')
  }
 })
}
function openBili(){
 setPanel(false)
 modal(L('点片','點片','動画を探す','Find a video'),'<form id="bvForm"><input type="search" id="bv" required maxlength="500" autocomplete="off"><button class="primary" id="findVideo"></button></form>'+
 '<div class="line libraryTools"><span id="foundState" role="status"></span><span class="grow"></span><select id="sortVideos" hidden></select><button id="libraryLocal"></button></div>'+
 '<div id="videoResults"></div><button id="loadFilms" hidden></button>')
 const form=$('bvForm'),input=$('bv'),list=$('videoResults'),sort=$('sortVideos'),note=$('foundState'),more=$('loadFilms')
 input.placeholder=L('搜视频名、UP 主、关键词，或粘贴链接 / BV 号','搜尋片名、UP 主、關鍵字或連結','キーワード・投稿者・URL / BV','Title, creator, keyword, URL or BV')
 input.setAttribute('aria-label',input.placeholder)
 btn('findVideo','search',L('搜索','搜尋','検索','Search'))
 btn('libraryLocal','folder-open',L('本地电影','本機電影','ローカル','Local file'),openFile)
 $('libraryLocal').hidden=!owner()
 sort.setAttribute('aria-label',L('已加载结果排序','已載入排序','読み込み済みを並べ替え','Sort loaded videos'))
 for(const [key,text] of [['rank',L('综合排序','綜合排序','関連順','Relevance')],['views',L('播放最多','播放最多','再生回数順','Most views')],['published',L('最新发布','最新發佈','新着順','Newest')],['duration',L('时长优先','時長優先','長い順','Longest')]])sort.add(new Option(text,key))
 const hint=L('输入关键词搜索 B 站视频','輸入關鍵字搜尋 B 站影片','Bilibili で検索','Search Bilibili videos')
 let collection=lastResults,query=null
 function draw(){
  const ordered=[...collection.items]
  if(sort.value!=='rank')ordered.sort((x,y)=>(y[sort.value]??-1)-(x[sort.value]??-1))
  note.textContent=L('已加载 ','已載入 ','読み込み ','Loaded ')+ordered.length+L(' 条',' 條',' 件','')
  sort.hidden=!ordered.length;more.hidden=!collection.more
  more.textContent=L('加载更多','載入更多','もっと見る','Load more')
  list.replaceChildren()
  if(!ordered.length)note.textContent=L('没有找到相关视频，换个关键词试试','未搵到，試下其他關鍵字','別のキーワードでお試しください','No results. Try another keyword.')
  for(const x of ordered){
   const row=document.createElement('article')
   row.className='filmResult';row.dataset.bv=x.bv
   const info=document.createElement('div');info.className='resultInfo'
   const title=document.createElement('strong');title.textContent=title.title=x.title
   const creator=document.createElement('small');creator.textContent=x.author||'Bilibili'
   const stamp=document.createElement('small');stamp.className='videoDate'
   stamp.textContent=L('发布于 ','發佈於 ','投稿 ','Published ')+publishedAt(x.published)
   const metrics=document.createElement('div');metrics.className='metrics'
   for(const [key,ic,caption] of [['views','circle-play',L('播放','播放','再生','views')],['comments','message-square',L('弹幕','彈幕','コメント','comments')],['likes','thumbs-up',L('点赞','讚好','いいね','likes')]]){
    if(key!=='views'&&x[key]==null)continue
    const el=document.createElement('span')
    el.innerHTML=icon(ic);el.title=viewCount(x[key])+' '+caption
    el.append(viewCount(x[key])+(key==='views'?' '+caption:''));metrics.append(el)
   }
   const select=filmAction('list-video',L('选分 P','分 P','パート','Parts'),()=>filmOptions.browse(x))
   select.className='browseParts'
   info.append(title,creator,stamp,metrics,select)
   const actions=document.createElement('div');actions.className='filmActions'
   if(owner()){
    const play=filmAction('play',L('立即播放','即刻播放','今すぐ再生','Play now'),()=>sendFilm({...x,kind:'bili',playNow:true}))
    play.className='playFilm primary';actions.append(play)
   }
   const added=inRoom(x)
   const add=filmAction(added?'check':'plus',added?L('已点','已點','追加済み','Added'):L('加入待播','加入待播','リストに追加','Add to queue'),()=>addToQueue(x,add),owner())
   add.className='queueFilm'+(added?' picked':'');add.disabled=added||!queueAllowed()
   actions.append(add)
   row.append(coverArt(x,true),info,actions);list.append(row)
  }
  icons()
 }
 function refreshButtons(){
  if(!collection||!sort.isConnected)return
  for(const row of list.querySelectorAll('article')){
   const x=collection.items.find(item=>item.bv===row.dataset.bv)
   if(!x)continue
   const add=row.querySelector('.queueFilm'),picked=inRoom(x)
   if(add.classList.contains('picked')!==picked){
    add.classList.toggle('picked',picked)
    const text=picked?L('已点','已點','追加済み','Added'):L('加入待播','加入待播','リストに追加','Add to queue')
    add.setAttribute('aria-label',text);add.title=text
    add.innerHTML=owner()?icon(picked?'check':'plus'):label(picked?'check':'plus',text)
   }
   add.disabled=picked||!queueAllowed()
  }
 }
 form.refreshButtons=refreshButtons
 sort.onchange=()=>{draw();list.scrollTop=0}
 if(collection){input.value=collection.term;draw()}
 else note.textContent=hint
 async function search(term,page){
  query?.abort()
  const task=query=new AbortController()
  const live=()=>!task.signal.aborted&&dialog.open&&form.isConnected
  const json=async url=>{
   const res=await fetch(url,{signal:task.signal})
   if(!res.ok)throw Error()
   return res.json()
  }
  note.textContent=L('正在搜索…','搜尋中…','検索中…','Searching…')
  more.disabled=true;sort.disabled=true
  if(page===1){list.replaceChildren();sort.hidden=more.hidden=true;sort.value='rank'}
  try{
   let raw=term
   const short=raw.match(/https?:\/\/b23\.tv\/([a-zA-Z0-9]+)/)
   if(short)raw=(await json('/bili-short/'+short[1])).url
   const bv=raw.match(/BV[a-z0-9]{10}/i)?.[0]?.replace(/^bv/i,'BV')
   if(short&&!bv)throw Error()
   if(bv){
    const part=+(raw.match(/[?&]p=(\d+)/)?.[1]||1)
    const meta=await json('/watch-info/'+bv+'?p='+part)
    if(!live())return
    const {parts,...summary}=meta
    const item={bv,part,title:meta.title||bv,duration:meta.duration||0,...summary}
    if(parts?.length>1&&!/[?&]p=\d+/.test(raw))return filmOptions.browse(item,meta)
    if(owner())return sendFilm({kind:'bili',...item})
    collection={term,page,items:[item],more:false}
   }else{
    const data=await json('/watch-search?q='+encodeURIComponent(term)+'&page='+page)
    if(!live())return
    const all=new Map((page>1?collection.items:[]).map(x=>[x.bv,x]))
    for(const x of data.items)all.set(x.bv,x)
    collection={term,page,items:[...all.values()],more:data.more}
   }
   lastResults=collection
   const top=page>1?list.scrollTop:0
   draw();list.scrollTop=top
  }catch{
   if(live())note.textContent=L('搜索暂不可用，请重试或粘贴 B 站链接','搜尋失敗，請重試或貼上連結','再検索または URL を入力','Retry or paste a Bilibili link')
  }finally{if(live()){more.disabled=false;sort.disabled=false}}
 }
 form.onsubmit=e=>{e.preventDefault();if(input.value.trim())search(input.value.trim(),1)}
 more.onclick=()=>search(collection.term,collection.page+1)
 dialog.addEventListener('close',()=>{if(!dialog.open||!form.isConnected)query?.abort()},{once:true})
 icons();input.focus();input.select()
}
function setPanel(open){
 document.body.classList.toggle('queueOpen',open)
 $('showQueue').setAttribute('aria-expanded',String(open))
 if(open)$('closeQueue').focus()
}
function initLibrary(){
 $('messages').dataset.hint=$('message').placeholder
 const pick=L('点片','點片','選択','Browse')
 btn('quickPick','plus',pick,openBili,true)
 btn('pickVideo','plus',pick,openBili)
 btn('showQueue','list-video',L('播放列表','播放清單','再生リスト','Queue'),()=>setPanel(true),true)
 btn('closeQueue','x',L('关闭列表','關閉清單','閉じる','Close queue'),()=>setPanel(false),true)
 btn('restartWatch','rotate-ccw',L('重播','重播','最初から','Restart'),()=>controls('seek',0))
 btn('skipWatch','skip-forward',L('下一部','下一套','次へ','Next'),()=>nextFilm(a?.upNext?.[0]))
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open)setPanel(false)})
 $('shade').onclick=()=>setPanel(false)
 const phone=matchMedia('(max-width:850px)')
 phone.addEventListener('change',()=>setPanel(false))
}
function nextFilm(x){
 if(x&&queueAllowed()&&a.film){s.emit('screenNext',a.film.uid,x.uid);setPanel(false)}
}
function renderLibrary(){
 const waiting=a.upNext||[],items=a.film?[a.film,...waiting]:[]
 $('nowLabel').hidden=!a.film||!!a.film.bv||!a.available
 $('nowSub').textContent=a.film?.author||''
 $('queueTitle').textContent=L('已点视频','已點影片','再生リスト','Queue')+' '+items.length
 $('showQueue').dataset.count=items.length
 btn('deckPlay',playing?'pause':'play',playing?L('暂停','暫停','一時停止','Pause'):L('播放','播放','再生','Play'),togglePlay)
 $('deckPlay').disabled=$('restartWatch').disabled=!can()
 $('skipWatch').disabled=!waiting.length||!queueAllowed()
 const list=$('filmQueue')
 const digest=JSON.stringify([items,queueAllowed()])
 if(list.rendered===digest)return
 list.rendered=digest
 $('bvForm')?.refreshButtons?.()
 const top=list.scrollTop;list.replaceChildren()
 if(!items.length){
  const el=filmAction('search',L('搜索 B 站视频','搜尋 B 站影片','Bilibili で検索','Search Bilibili'),openBili)
  el.className='emptyQueue';list.append(el)
 }
 items.forEach((x,i)=>{
  const row=document.createElement('div')
  row.className='filmRow'+(i?'':' active')
  const detail=document.createElement('div');detail.className='grow'
  const title=document.createElement('strong');title.textContent=title.title=x.title
  const stamp=document.createElement('small')
  stamp.textContent=[x.author||x.by||'',x.duration?time(x.duration):''].filter(Boolean).join(' · ')
  detail.append(title,stamp);row.append(coverArt(x),detail)
  if(!i)row.insertAdjacentHTML('beforeend',icon('audio-lines'))
  else if(queueAllowed()){
   row.append(filmAction('play',L('播放这部','播放呢套','再生','Play this'),()=>nextFilm(x),true))
   if(owner()||x.by===me)row.append(filmAction('x',L('移除','移除','削除','Remove'),()=>s.emit('screenDrop',x.uid),true))
  }
  list.append(row)
 })
 list.scrollTop=top
}
