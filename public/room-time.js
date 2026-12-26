// Keep display statistics separate from the low-RTT samples used for clock alignment.
const roomTime=hall.shared.time??=(()=>{
 const now=()=>performance.timeOrigin+performance.now()
 const web=typeof webRoom==='undefined'?null:webRoom
 let history=[],samples=[],origin=0,sequence=0,stamp=0,hasClock=false,last=0,received=0
 let burst=[]
 // The room RTT remains the latency of the actual server route. A separate
 // sample from the host can refine clock offset on asymmetric relay paths.
 let link,anchor,lastPoint,serial=0,lastAttempt=0
 const pending=new Map()
 function direct(){
  const room=hall.shared.latest
  if(!anchor||!room||!s?.connected||room.owner!==anchor.name||room.code!==anchor.code||
     room.reconnecting?.includes(anchor.name)||now()-anchor.at>16000||
     link?.readyState!=='open'||hall.shared.peers.get(anchor.name)?.control!==link)return
  const best=samples[0]
  if(!best||now()-best.at>40000||anchor.rtt+8>=best.rtt||
     Math.abs(anchor.offset-best.offset)>.5*best.rtt+8)return
  return anchor
 }
 const clock=()=>now()+(direct()?.offset??origin)
 function probe(){
  const room=hall.shared.latest
  if(!room||room.owner===me||!s?.connected||room.reconnecting?.includes(room.owner))return
  const ch=hall.shared.peers.get(room.owner)?.control
  if(!ch||ch.readyState!=='open'||ch.bufferedAmount>1024)return
  if(ch!==link){link=ch;anchor=lastPoint=null;pending.clear();lastAttempt=0}
  const sent=now()
  if(sent-lastAttempt<120)return
  for(const [id,q] of pending)if(sent-q.sent>1500)pending.delete(id)
  const key=++serial
  lastAttempt=sent
  pending.set(key,{sent,code:room.code})
  try{ch.send('ep-time?'+key)}catch{pending.delete(key)}
 }
 function directMessage(name,ch,raw){
  if(typeof raw!=='string'||!raw.startsWith('ep-time'))return false
  const room=hall.shared.latest
  if(raw.length>64||!s?.connected||!room?.people.includes(name)||hall.shared.peers.get(name)?.control!==ch)return true
  if(room.owner===me&&/^ep-time\?\d{1,12}$/.test(raw)){
   if(ch.bufferedAmount<=1024&&(web?.created||calibrated())){
    try{ch.send('ep-time!'+raw.slice(8)+' '+clock())}catch{}
   }
   return true
  }
  if(name!==room.owner||link!==ch)return true
  const echo=/^ep-time!(\d{1,12}) (\d{10,16}(?:\.\d+)?)$/.exec(raw)
  if(!echo)return true
  const q=pending.get(+echo[1])
  if(!q||q.code!==room.code)return true
  pending.delete(+echo[1])
  const at=now(),rtt=at-q.sent
  if(rtt<0||rtt>320)return true
  const offset=+echo[2]-(q.sent+at)/2
  const point={name,code:room.code,at,rtt,offset}
  // Only a matching pair of independent echoes, from this same channel.
  const prev=lastPoint
  if(prev&&at-prev.at<16000&&prev.code===room.code&&prev.name===name&&
     Math.abs(prev.offset-offset)<=8+.2*Math.min(rtt,prev.rtt))anchor=prev.rtt<rtt?prev:point
  lastPoint=point
  return true
 }
 function init(serverNow){
  if(!hasClock&&Number.isFinite(serverNow)){origin=serverNow-now();hasClock=true}
 }
 function ping(){
  if(!s?.connected||!hall.shared.latest||s.recovery?.state&&s.recovery.state!=='online')return
  probe()
  const sent=last=now(),session=sequence,owner=web?.created&&web.number
  s.timeout(3800).emit(owner?'bridgePing':'syncPing',(err,server)=>{
   if(session!==sequence)return
   const returned=now(),rtt=returned-sent
   const ok=!err&&Number.isFinite(server)&&rtt>=0&&rtt<3800
   history.push(ok?Math.round(rtt):null)
   if(history.length>20)history.shift()
   if(!ok)return
   received=returned
   // A web host's own browser owns the clock. The bridge only measures its link.
   if(web?.created)server=(sent+returned)/2
   samples=samples.filter(x=>returned-x.at<40000)
   samples.push({at:returned,rtt,offset:server-(sent+returned)/2})
   samples.sort((a,b)=>a.rtt-b.rtt)
   samples=samples.slice(0,8)
   const best=samples.slice(0,3).sort((a,b)=>a.offset-b.offset)
   origin=best.length===2?samples[0].offset:best[Math.floor(best.length/2)].offset
   hasClock=true
  })
 }
 function start(){
  if(stamp)clearInterval(stamp)
  for(const timer of burst)clearTimeout(timer)
  samples=[];history=[];received=last=0;sequence++
  pending.clear();anchor=lastPoint=null;lastAttempt=0
  burst=[100,430,980,2000].map(delay=>setTimeout(ping,delay))
  stamp=setInterval(()=>{
   const a=hall.shared.latest
   if(!web||web.number&&(a?.start||a?.mics?.length||a?.choir?.length||now()-last>=30000))ping()
  },3500)
 }
 function metrics(){
  const relay=hall.shared.relay,active=relay&&Date.now()-relay.at<25000
  const values=relay?active?relay.history:[]:history
  const ok=values.filter(Number.isFinite)
  const variations=ok.slice(1).map((n,i)=>Math.abs(n-ok[i]))
  const recent=ok.slice(-5).sort((a,b)=>a-b)
  const all=ok.slice().sort((a,b)=>a-b)
  const stale=!relay&&(!received||now()-received>45000||values.length>=2&&values.slice(-2).every(x=>x==null))
  return {directRtt:direct()?.rtt,rtt:stale?null:recent[Math.floor(recent.length/2)]??null,
   latest:values.at(-1)??null,p90:all.length>3?all[Math.ceil(all.length*.90)-1]:null,
   jitter:variations.length?Math.round(variations.reduce((a,b)=>a+b)/variations.length):null,timeouts:values.length-ok.length}
 }
 const calibrated=()=>samples.length&&now()-received<45000
 return {start,ping,init,metrics,probe,directMessage,clock,
  capture:(ctx,mid)=>calibrated()?clock()-1000*Math.max(0,ctx.currentTime-mid):null,
  age:ts=>calibrated()&&Number.isFinite(ts)?Math.max(0,Math.min(1.6,(clock()-ts)/1000)):0,
  rtt:()=>calibrated()?samples[0].rtt:undefined}
})()
