// Keep display statistics separate from the low-RTT samples used for clock alignment.
const roomTime=hall.shared.time??=(()=>{
 const now=()=>performance.timeOrigin+performance.now()
 const web=typeof webRoom==='undefined'?null:webRoom
 let history=[],samples=[],origin=0,sequence=0,stamp=0,hasClock=false,last=0,received=0
 let burst=[]
 function init(serverNow){
  if(!hasClock&&Number.isFinite(serverNow)){origin=serverNow-now();hasClock=true}
 }
 function ping(){
  if(!s?.connected||!hall.shared.latest||s.recovery?.state&&s.recovery.state!=='online')return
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
  return {rtt:stale?null:recent[Math.floor(recent.length/2)]??null,
   latest:values.at(-1)??null,p90:all.length>3?all[Math.ceil(all.length*.90)-1]:null,
   jitter:variations.length?Math.round(variations.reduce((a,b)=>a+b)/variations.length):null,timeouts:values.length-ok.length}
 }
 const calibrated=()=>samples.length&&now()-received<45000
 return {start,ping,init,metrics,capture:(ctx,mid)=>calibrated()?now()+origin-1000*Math.max(0,ctx.currentTime-mid):null,clock:()=>now()+origin,age:ts=>calibrated()&&Number.isFinite(ts)?Math.max(0,Math.min(1.6,(now()+origin-ts)/1000)):0,rtt:()=>calibrated()?samples[0].rtt:undefined}
})()
