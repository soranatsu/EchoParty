// The room owns the sequence. UUIDs stay stable from reservation to playback.
function unpackLineup(v){
 v.lineup=v.queue
 v.queue=v.lineup[0]?.loading?[]:v.lineup.filter(song=>!song.loading)
}
function moveSong(uid,op){
 if(!s.connected)return
 s.timeout(4500).emit('moveSong',uid,op,(err,ok)=>{
  if(err||!ok)toast(L('麦序已改变，请重试','次序已更新','順番が変わりました','Queue changed. Try again.'))
 })
}
function renderLineup(){
 const list=a.lineup||a.queue,box=$('queue'),scroller=$('lineupScroll'),top=scroller.scrollTop
 $('panel').dataset.count=list.length
 $('queueTitle').textContent=L('已点歌曲','已點歌曲','予約リスト','Queue')+'  '+list.length
 const next=L('插队','插隊','次へ','Next')
 box.replaceChildren()
 if(!list.length){
  const empty=document.createElement('button');empty.textContent=add+' +';empty.className='queueEmpty'
  empty.onclick=songbook;box.append(empty)
 }
 list.forEach((x,i)=>{
  const mineOrHost=me===x.by||me===a.people[0]
  const el=document.createElement('div')
  el.className='row songRow'+(i===0&&!x.loading?' active':'')+(x.loading?' loading':'')
  el.dataset.song=x.uid
  const loadingJob=reservations.get(x.uid)
  const lyric=x.cc?captionName(x.cc==='ai'):x.lyricId?L('网易云歌词','網易雲歌詞','NetEase 歌詞','NetEase lyrics'):x.lrc?L('歌词','歌詞','歌詞','Lyrics'):''
  const desc=x.loading?x.by:[songSource(x),lyric,time(x.duration),x.by].filter(Boolean).join(' · ')
  el.innerHTML='<div class="thumb">'+(!i?icon(x.loading?'loader-circle':x.bv||x.biliMV||x.mv||x.video?'video':'music'):String(i+1).padStart(2,'0'))+'</div><div class="grow"><strong title="'+esc(x.title)+'">'+esc(x.title)+'</strong><small title="'+esc(desc)+'">'+esc(desc)+'</small><small id="job-'+x.uid+'"></small></div>'
  const actions=document.createElement('div')
  actions.className='queueActions'
  function button(ic,caption,fn,style){
   const b=document.createElement('button')
   b.className=style;b.title=caption;b.setAttribute('aria-label',caption+' · '+x.title)
   b.innerHTML=icon(ic);b.onclick=fn;actions.append(b)
   return b
  }
  if(!i&&!x.loading){
   actions.innerHTML=icon('audio-lines')
   if(window.openPractice)button('music','练习当前曲',()=>window.openPractice(x),'practiceHere')
  }
  if(x.loading){
   const line=el.querySelector('.grow small:last-child')
   if(loadingJob)line.replaceWith(loadingJob.status)
   else line.textContent=L('后台加载中…','載入緊…','準備中…','Loading…')
  }
  if(i===1){
   const b=document.createElement('span');b.className='isNext';b.textContent=L('下一首','下一首','次の曲','Next');actions.append(b)
  }
  if(mineOrHost&&(i>0||x.loading)){
   if(i>1){
    const b=button('list-start',next,()=>moveSong(x.uid,'next'),'jumpNext')
    b.append(next)
   }
   if(i>0&&list.length>2)button('ellipsis',L('调整顺序','調整次序','並べ替え','Reorder'),()=>orderMenu(x.uid),'moreOrder')
   const remove=button('x',x.loading?L('取消','取消','中止','Cancel'):L('移除','移除','削除','Remove'),()=>loadingJob?loadingJob.cancel():s.emit('remove',x.uid),x.loading?'cancel':'dropSong')
   remove.dataset.remove=x.uid;remove.disabled=!!loadingJob?.committing
  }
  el.append(actions);box.append(el)
  if(!x.loading)stemRow(x)
 })
 renderSung(a.recent||[])
 scroller.scrollTop=top
 if($('orderActions')&&dialog.open)orderMenu($('orderActions').dataset.uid)
}
const encorePending=new Set()
function renderSung(items){
 const box=$('sungList'),rows=$('sungRows')
 box.hidden=!items.length
 if(!items.length){rows.replaceChildren();return}
 box.querySelector('summary').textContent=L('已唱','已唱','歌唱済み','Sung')+' · '+items.length
 const again=L('再唱','再唱','もう一度','Again')
 rows.replaceChildren()
 for(const song of items){
  const row=document.createElement('div')
  row.className='row sungRow'
  const detail=[song.artist,songSource(song),time(song.duration)].filter(Boolean).join(' · ')
  row.innerHTML='<div class="grow"><strong title="'+esc(song.title)+'">'+esc(song.title)+'</strong><small title="'+esc(detail)+'">'+esc(detail)+'</small></div>'
  const button=document.createElement('button')
  button.textContent=again;button.setAttribute('aria-label',again+' · '+song.title)
  button.dataset.encore=song.uid;button.disabled=encorePending.has(song.uid)
  button.onclick=()=>{
   if(encorePending.has(song.uid))return
   if(!s.connected)return toast(L('请在重连后重试','請重新連線','再接続してください','Reconnect to try again'))
   encorePending.add(song.uid);button.disabled=true
   s.timeout(8000).emit('encore',song.uid,(err,result)=>{
    encorePending.delete(song.uid)
    for(const el of rows.querySelectorAll('button'))if(el.dataset.encore===song.uid)el.disabled=false
    if(!err&&result==='ok'){
     $('lineupScroll').scrollTop=0
     toast(L('已加入队列','已加入隊列','予約しました','Added to queue')+' · '+song.title)
    }else if(result==='full')toast(L('已点满 30 首','已點滿 30 首','予約は30曲まで','Queue full · 30 songs'))
    else if(result==='missing')toast(L('音源已过期，请重新点歌','音源已過期','音源を再追加してください','Source expired. Add the song again.'))
    else toast(L('请检查当前队列后重试','請檢查隊列後重試','リストを確認してください','Check the queue before trying again'))
   })
  }
  row.append(button);rows.append(row)
 }
}
function orderMenu(uid){
 const list=a.lineup||a.queue,i=list.findIndex(x=>x.uid===uid)
 if(i<1){dialog.close();return}
 const x=list[i]
 modal(x.title,'<div id="orderActions"></div>')
 const wrap=$('orderActions');wrap.dataset.uid=uid
 const pos=document.createElement('small');pos.textContent=L('当前顺序','目前次序','順番','Position')+' '+(i+1)+' / '+list.length;wrap.append(pos)
 for(const [op,ic,caption,disabled] of [
  ['next','list-start',L('插队到下一首','插隊至下一首','次に歌う','Sing next'),i===1],
  ['up','arrow-up',L('上移一位','上移一位','一つ上へ','Move up'),i===1],
  ['down','arrow-down',L('下移一位','下移一位','一つ下へ','Move down'),i===list.length-1]
 ]){
  const b=document.createElement('button');b.innerHTML=label(ic,caption);b.disabled=disabled;b.dataset.move=op
  b.onclick=()=>{moveSong(uid,op);if(op==='next')dialog.close()};wrap.append(b)
 }
 icons()
}
