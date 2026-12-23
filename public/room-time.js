// Synchronize against the host's clock. Short round trips are less sensitive to relay queuing.
const roomTime=hall.shared.time??=(()=>{
 const now=()=>performance.timeOrigin+performance.now()
 let history=[],samples=[],origin=0,sequence=0,stamp=0,hasClock=false
 let burst=[]
 function init(serverNow){
  if(!hasClock&&Number.isFinite(serverNow)){origin=serverNow-now();hasClock=true}
 }
 function ping(){
  if(!s?.connected||!hall.shared.latest)return
  const sent=now(),session=sequence
  s.timeout(3800).emit('syncPing',(err,server)=>{
   if(session!==sequence)return
   history.push(err||!Number.isFinite(server)?null:Math.round(now()-sent))
   if(history.length>10)history.shift()
   if(history.at(-1)==null)return
   const returned=now(),rtt=returned-sent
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
  samples=[];history=[];sequence++
  burst=[100,430,980,2000].map(delay=>setTimeout(ping,delay))
  stamp=setInterval(ping,3500)
 }
 function metrics(){
  const ok=history.filter(Number.isFinite)
  const variations=ok.slice(1).map((n,i)=>Math.abs(n-ok[i]))
  const sorted=ok.slice(-5).sort((a,b)=>a-b)
  return {rtt:sorted[Math.floor(sorted.length/2)]??null,jitter:variations.length?Math.round(variations.reduce((a,b)=>a+b)/variations.length):null,timeouts:history.length-ok.length}
 }
 return {start,ping,init,metrics,capture:(ctx,mid)=>samples.length?now()+origin-1000*Math.max(0,ctx.currentTime-mid):null,clock:()=>now()+origin,age:ts=>samples.length&&Number.isFinite(ts)?Math.max(0,Math.min(1.6,(now()+origin-ts)/1000)):0,rtt:()=>samples[0]?.rtt}
})()
