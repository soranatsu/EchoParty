function songSource(song){
 if(!song)return ''
 const net=L('网易云音乐','網易雲音樂','NetEase','NetEase')
 const source=song.demo?L('内置练习曲','練習曲','練習曲','Practice'):song.bv?'Bilibili':song.biliAudio?'Bilibili':song.id?net:song.fromNet?net+L('缓存','快取',' 保存済み',' cache'):song.file?(song.video?L('本地视频','本機影片','動画','Local video'):L('本地音频','本機音訊','音声','Local audio')):song.loading?L('准备中','準備中','準備中','Preparing'):''
 return source+(song.biliMV?song.biliAudio===song.biliMV?' · MV':' · Bilibili MV':song.mv?L(' · 本地 MV',' · 本機 MV',' · ローカル MV',' · Local MV'):'')
}
function songRelevance(item,raw,artist='',duration=0){
 const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const title=norm(item.title),creator=norm(item.author),q=norm(raw),singer=norm(artist)
 let score=title===q?14:title.includes(q)?8:0
 if(singer&&(title.includes(singer)||creator.includes(singer)))score+=7
 for(const token of raw.split(/\s+/).map(norm).filter(Boolean))if(title.includes(token)||creator.includes(token))score+=2
 if(duration&&Math.abs(duration-item.duration)<=5)score+=6
 if(/\bMV\b|官方|原版|official|音乐录像|完整版/i.test(item.title))score+=3
 return score
}
function songVideoSearch(box,query,{select,artist='',duration=0}={}){
 const ctrl=new AbortController(),signal=ctrl.signal
 box.searchAbort?.abort();box.searchAbort=ctrl
 const live=()=>box.isConnected&&dialog.open&&!signal.aborted
 const original=query.trim()
 if(!original)return
 let page=0,items=[],more=false
 box.innerHTML='<div class="sortBili"><b></b><button type="button" data-order="relevance"></button><button type="button" data-order="views"></button></div><div class="songVideos"></div><button class="moreBili" type="button" hidden></button>'
 const ordering=box.querySelector('.sortBili'),count=ordering.querySelector('b'),list=box.querySelector('.songVideos'),load=box.querySelector('.moreBili')
 const rel=ordering.children[1],popular=ordering.children[2]
 rel.textContent=L('相关性','相關度','関連度','Relevance')
 popular.textContent=L('播放量','播放量','再生数','Views')
 let order='relevance'
 rel.onclick=()=>{order='relevance';draw()}
 popular.onclick=()=>{order='views';draw()}
 function draw(keep=false){
  rel.setAttribute('aria-pressed',String(order==='relevance'));popular.setAttribute('aria-pressed',String(order==='views'))
  const views=(x,y)=>(y.views??-1)-(x.views??-1),rank=(x,y)=>y.rank-x.rank
  const sorted=[...items].sort((x,y)=>order==='views'?views(x,y)||rank(x,y):rank(x,y)||views(x,y))
  const top=keep?list.scrollTop:0
  list.replaceChildren()
  count.textContent='Bilibili · '+items.length
  if(!items.length)list.textContent=L('暂无匹配视频，试试歌名加歌手','未有結果，試下歌名加歌手','曲名と歌手名で検索','Try the title and artist')
  for(const item of sorted){
   const row=document.createElement('div')
   row.className='songVideo';row.dataset.bv=item.bv;row.dataset.views=item.views??''
   const details=document.createElement('div')
   details.className='grow'
   const title=document.createElement('strong')
   title.title=title.textContent=item.title
   const up=document.createElement('small');up.textContent=item.author||'Bilibili'
   const published=document.createElement('small')
   published.className='published';published.textContent=L('发布 ','發佈 ','投稿 ','Published ')+publishedAt(item.published)
   const plays=document.createElement('small')
   plays.className='plays';plays.textContent=viewCount(item.views)+' '+L('播放','播放','再生','views')+(item.likes!=null?' · '+viewCount(item.likes)+' '+L('点赞','讚好','いいね','likes'):'')
   details.append(title,up,published,plays)
   if(!select){
    const hint=document.createElement('small')
    hint.textContent=L('点歌自动配词','點歌自動配詞','歌詞を自動検索','Auto-match lyrics')
    hint.style.color='#83e7d1';details.append(hint)
   }
   const actions=document.createElement('div');actions.className='songVideoOps'
   const b=document.createElement('button');b.type='button';b.className='primary'
   b.title=select?L('用作 MV','用作 MV','MV に設定','Set MV'):add
   b.innerHTML=select?label('film','MV'):label('plus',add)
   b.onclick=()=>{
    if(select)return select(item.bv)
    const song={bv:item.bv,title:item.title,artist:item.author,duration:item.duration,pic:item.pic,searchTitle:original}
    enqueue(song.title,(fb,signal)=>prepareSong(song,{},fb,signal))
   }
   actions.append(b)
   if(!select){
    const pair=document.createElement('button');pair.type='button'
    pair.textContent=L('手动选词','手動揀詞','歌詞を指定','Pick lyrics')
    pair.title=L('匹配网易云歌词或配对本地音频','配歌詞或本機音訊','歌詞と音声を選択','Match lyrics or pair local audio')
    pair.onclick=()=>matchBili({bv:item.bv,title:item.title,artist:item.author,duration:item.duration,pic:item.pic,searchTitle:original})
    actions.append(pair)
   }
   row.append(coverArt(item,true),details,actions);list.append(row)
  }
  load.hidden=!more;load.disabled=false;load.textContent=L('加载更多','載入更多','もっと見る','Load more')
  list.scrollTop=top;icons()
 }
 async function next(){
  load.disabled=true
  count.textContent=L('搜索中…','搜尋中…','検索中…','Searching…')
  try{
   const short=original.match(/https?:\/\/b23\.tv\/([a-zA-Z0-9]+)/)
   const raw=short?(await (await fetch('/bili-short/'+short[1],{signal})).json()).url:original
   if(!raw)throw Error()
   const bv=raw.match(/BV[\da-zA-Z]{10}/i)?.[0]?.replace(/^bv/i,'BV')
   const url=bv?'/watch-info/'+bv:'/watch-search?'+new URLSearchParams({q:(original+' '+artist).trim(),page:page+1})
   const response=await fetch(url,{signal})
   if(!response.ok)throw Error()
   const result=await response.json()
   if(!live())return
   const rows=bv?[{bv,title:result.title||bv,...result}]:result.items
   const seen=new Set(items.map(x=>x.bv))
   for(const item of rows)if(!seen.has(item.bv)){
    seen.add(item.bv);item.rank=songRelevance(item,original,artist,duration);items.push(item)
   }
   page++;more=!!result.more;draw(page>1)
  }catch{
   if(!live())return
   count.textContent=L('搜索暂不可用','搜尋暫不可用','検索できません','Search unavailable')
   load.disabled=false;load.hidden=false;load.textContent=L('重试','重試','再試行','Retry')
  }
 }
 load.onclick=next;next()
}
function initBiliSearch(){
 const box=$('results'),input=$('q'),source=$('bsearch'),net=$('netSearch'),form=$('query')
 let bili=false
 function setMode(enabled){
  bili=enabled
  source.classList.toggle('primary',bili);net.classList.toggle('primary',!bili)
  form.dataset.mode=bili?'bili':'net'
  if(enabled)$('words').checked=false
 }
 source.onclick=()=>{setMode(true);if(input.value.trim())form.requestSubmit();else input.focus()}
 net.onclick=()=>{setMode(false);form.requestSubmit()}
 $('words').onchange=()=>setMode(false)
 return ()=>{
  box.searchAbort?.abort()
  if(!bili)return false
  songVideoSearch(box,input.value)
  return true
 }
}
