// At most three jobs per device. Reserve first, then replace that same slot on success.
const pending=new Set(),reservations=new Map(),waitingJobs=[]
const parallelJobs=navigator.hardwareConcurrency>=6?3:2
let activeJobs=0
function pumpJobs(){
 const list=a?.lineup||[]
 const rank=job=>list.findIndex(x=>x.uid===job.uid)
 waitingJobs.sort((x,y)=>rank(x)-rank(y))
 while(waitingJobs.length&&activeJobs<parallelJobs){
  const job=waitingJobs.shift()
  if(job.signal.aborted)continue
  const priority=activeJobs++?'low':'high'
  job.start(priority).finally(()=>{activeJobs--;pumpJobs()})
 }
}
function enqueue(title,prepare,stay=false){
 const code=a.code,row=document.createElement('div')
 row.className='row job'
 row.innerHTML='<div class="grow"><strong>'+esc(title)+'</strong><small></small></div><button class="retry" hidden>'+L('重试','重試','再試行','Retry')+'</button><button class="cancel">'+icon('x')+'</button>'
 const status=row.querySelector('small'),retry=row.querySelector('.retry'),cancel=row.querySelector('.cancel')
 let source,current
 function clear(){
  pending.delete(row);row.remove();jobLabel()
 }
 function run(){
  const controller=new AbortController(),signal=controller.signal
  const job=current={status,signal}
  source?.remove();retry.hidden=true;row.classList.remove('failed');cancel.disabled=false
  row.querySelector('.grow').append(status)
  status.title='';status.textContent=L('等待加载','等緊載入','待機中','Waiting')
  pending.add(row);$('jobs').append(row);jobLabel();icons()
  function release(){
   if(job.uid&&reservations.delete(job.uid))s.emit('remove',job.uid)
   controller.abort()
  }
  job.cancel=(remote=false)=>{
   if(current!==job||job.committing)return
   if(remote)reservations.delete(job.uid)
   release();clear()
  }
  cancel.onclick=()=>job.cancel()
  function failed(e){
   if(signal.aborted||job!==current)return
   job.committing=false;release()
   cancel.disabled=false;retry.hidden=false;row.classList.add('failed')
   row.querySelector('.grow').append(status);$('jobs').append(row)
   status.title=status.textContent=e.message||'Error'
   $('lineupScroll').scrollTop=0
   if(e.track){
    source=document.createElement('button');source.className='alternate'
    source.textContent=L('换音源','換音源','音源変更','Source')
    source.onclick=()=>{localSong(e.track);let confirm=$('submitSong'),submit=confirm.onclick
     confirm.onclick=()=>{submit();if(!dialog.open)clear()}}
    retry.before(source)
   }
   jobLabel()
  }
  job.start=async priority=>{
   try{
    status.priority=priority
    status.textContent=L('准备音源…','準備緊…','準備中…','Preparing…')
    const song=await prepare(status,signal)
    signal.throwIfAborted()
    if(!s.connected||a.code!==code)throw Error(L('重连后请重试','請重試','再接続後に再試行','Reconnect to retry'))
    status.textContent=L('正在加入队列','加入緊','追加中','Queuing')
    job.committing=true
    const ok=await s.timeout(15000).emitWithAck('add',{...song,ticket:job.uid,autoWords:pendingWords.has(song)})
    if(!ok)throw Error(L('音源或排位已失效','音源無效','追加できません','Source or reservation expired'))
    reservations.delete(job.uid);clear()
    finishWords(song,job.uid,code)
   }catch(e){
    if(job.committing&&a?.lineup?.some(x=>x.uid===job.uid&&!x.loading)){reservations.delete(job.uid);clear();return}
    failed(e)
   }
  }
  if(!s.connected||code!==a.code)return failed(Error(L('请在重连后重试','重連後再試','再接続後に再試行','Reconnect to retry')))
  // An already open pre-reservation host can still accept a normal add.
  if(!a.queueVersion){waitingJobs.push(job);pumpJobs();return}
  s.timeout(12000).emit('reserve',title,(err,uid,reason)=>{
   if(signal.aborted){if(uid)s.emit('remove',uid);return}
   if(err)return failed(Error(s.connected?L('房间响应超时，请重试','等候逾時','タイムアウト','Room timed out'):L('等待重新连接','等候重連','再接続中','Reconnecting')))
   if(!uid)return failed(Error(reason==='full'?L('已点满 30 首，请先移除歌曲','已滿 30 首','30 曲までです','Queue full · 30 songs'):reason==='title'?L('请填写歌名','請輸入歌名','曲名を入力','Enter a title'):L('请重新进入房间','請重新入房','再入室してください','Rejoin the room')))
   job.uid=uid;reservations.set(uid,job);row.remove()
   waitingJobs.push(job);pumpJobs()
  })
 }
 retry.onclick=run
 if(!stay)dialog.close()
 run()
}
function jobLabel(){
 const n=pending.size
 $('taskStatus').textContent=n?L('后台任务 ','背景工作 ','処理中 ','Tasks ')+n:''
 $('taskStatus').hidden=!n
}
