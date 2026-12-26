// Only listeners offset their local playhead. The room clock, lead clock and
// performers' monitor paths remain live. All times below are in seconds.
const audience=(()=>{
 const profiles=new Map()
 const limit=1.2
 const reserveValues=[0,300,750]
 let extra=reserveValues.includes(+localStorage.audienceReserve)?+localStorage.audienceReserve:0
 let startupUntil=0,startupFloor=0
 let target=0,holdUntil=0,timer=0,lastPlan=0,enabled=localStorage.audienceSync!=='off'
 const watching=()=>enabled&&hall.active()&&playing&&!!t&&!mine()&&!stream&&!a.choir?.includes(me)&&(!t.bv||videoBridge)
 const offset=()=>watching()?target:0
 const cue=()=>a?.cue||0
 const remaining=()=>watching()?Math.max(0,(holdUntil-performance.now())/1000):0
 const clock=()=>Math.max(0,offset()?Math.max(cue(),pos()-target):pos())
 function reset(keepMeasurements=false){
  clearTimeout(timer);timer=holdUntil=target=lastPlan=startupUntil=startupFloor=0
  if(!keepMeasurements)profiles.clear()
 }
 const viaDesktop=name=>typeof webRoom==='undefined'&&a.remote?.includes(name)&&a.remote.includes(me)
 function estimate(name,device){
  const peer=peers.get(name)
  const direct=peer?.mic?.readyState==='open'&&peer.pc.connectionState==='connected'&&!peer.voice?.blocked
  const internet=a.remote?.includes(name)||a.remote?.includes(me)
  const relay=(network.rtt(name)??(a.remote?.includes(name)?300:0))+(roomTime.rtt()??(a.remote?.includes(me)?300:0))
  // With a desktop host, two remote singers/listeners traverse the uplink
  // twice. Before any observations exist, allow for delivery in bursts. Never
  // apply that extra to direct peers, the host or a single-hop web room.
  const twoLegs=!direct&&viaDesktop(name)
  if(twoLegs&&relay>240){
   const reserve=Math.min(.98,.105+relay/2000+Math.min(.42,(relay-240)/1000))
   return Math.min(limit,device/1000+reserve)
  }
  return Math.min(limit,device/1000+(direct ? .07 : internet?Math.min(.65,.105+relay/2000):.095))
 }
 function plan(initial=false){
  if(!watching()){target=0;return}
  const now=performance.now()
  if(!initial&&now-lastPlan<160)return
  const elapsed=Math.min(1,(now-lastPlan)/1000)
  lastPlan=now
  let need=0
  for(const [name,device] of a.mics||[]){
   const p=profiles.get(name)
   need=Math.max(need,p&&now-p.updated<5000?required(p,now):estimate(name,device))
  }
  for(const [name,p] of profiles){
   if(!a.people.includes(name)||now-p.updated>5000){profiles.delete(name);continue}
   if(now-p.updated<1200)need=Math.max(need,required(p,now))
  }
  // Rise quickly under real congestion. A small hysteresis and slow release
  // keep a single late datagram from making the accompaniment hunt for tempo.
  if(initial){
   startupFloor=need
   startupUntil=now+1950
  }else if(need&&now<startupUntil)need=Math.max(need,startupFloor)
  if(need)need=Math.min(limit,need+extra/1000)
  if(initial||need>target+.009)target=need
  else if(need<target-.025)target=Math.max(need,target-(target-need>.08 ? .072 : .036)*elapsed)
  else if(!need&&target<=.025)target=0
 }
 function required(p,now){
  // Ignore a single stall. When the same route stalls repeatedly, keep a
  // modest reserve across the bursts, then release it as the link recovers.
  const margin=!extra&&p.until>now?Math.min(p.batched?.08:.116,p.reserve):0
  return Math.min(limit,p.need+margin)
 }
 function begin(){
  clearTimeout(timer);timer=holdUntil=0
  plan(true)
  if(!target||t.bv)return
  const wait=Math.max(0,Math.min(target,cue()+target-pos()))
  if(wait<.008)return
  holdUntil=performance.now()+wait*1000
  const uid=t.uid,epoch=a.mixEpoch
  timer=setTimeout(()=>{
   holdUntil=0;timer=0
   if(watching()&&uid===t.uid&&epoch===a.mixEpoch)syncMusic(true)
  },Math.ceil(wait*1000))
 }
 function refresh(){
  if(!watching()){
   clearTimeout(timer);timer=holdUntil=target=0
  }else plan(!target)
 }
 function live(){
  const had=target||holdUntil
  reset()
  if(!had||!playing||!t)return
  flushVoices();music.playbackRate=1
  if(t.bv){if(videoBridge)driveVideo(pos(),true)}
  else syncMusic(true)
 }
 function set(value){
  enabled=!!value;localStorage.audienceSync=enabled?'on':'off'
  if(!enabled)live()
  else replan()
 }
 function replan(){
  if(!watching())return
  const previous=target
  begin()
  if(Math.abs(previous-target)<.008)return
  flushVoices()
  music.playbackRate=1
  if(t.bv){if(videoBridge)driveVideo(clock(),true)}
  else syncMusic(true)
 }
 function reserve(value){
  if(!reserveValues.includes(value)||value===extra)return
  extra=value;localStorage.audienceReserve=String(value)
  replan()
 }
 // Compare the song position of this actual PCM block to the unshifted room
 // position on arrival. This includes the singer's own playback skew, input
 // calibration, encoder delay, path and jitter. Wall-clock offset is secondary.
 function observe(name,mix,duration,direct){
  if(!watching()||!mix)return null
  const now=performance.now(),start=mix[1]-duration/2,age=pos()-start
  if(age>1.65||age<-.6)return {drop:true}
  let p=profiles.get(name)
  if(!p||now-p.updated>1500||p.direct!==direct){
   p={direct,ages:[],bucket:-Infinity,updated:now,computed:now,need:Math.min(limit,Math.max(.055,age+.028))}
   profiles.set(name,p)
  }
  const delay=age-p.need
  if(!direct&&delay>.06&&now-p.updated>95){
   if(now-p.stall<12000){
    p.reserve=Math.min(.116,Math.max(p.reserve||0,delay+.012))
    p.until=now+13000
   }
   p.stall=now
  }
  p.updated=now
  // One fresh observation per arrival interval. A stall can release 30 old
  // packets in a single callback burst; they do not represent 30 slow trips.
  if(now-p.bucket>=15){
   p.bucket=now;p.ages.push({time:now,age:Math.max(0,age),peak:Math.max(0,age)})
  }else{
   const current=p.ages.at(-1)
   current.age=Math.max(0,Math.min(current.age,age))
   current.peak=Math.max(current.peak,age)
  }
  if(now-p.computed>=155&&p.ages.length>=4){
   while(p.ages.length>4&&now-p.ages[0].time>1850)p.ages.shift()
   // For two-hop relays preserve the head of each batch: taking only
   // its youngest packet hides a recurring wait of hundreds of milliseconds.
   p.batched=!direct&&viaDesktop(name)
   const sorted=p.ages.map(x=>p.batched?x.peak:x.age).sort((a,b)=>a-b)
   const high=Math.max(sorted[Math.floor((sorted.length-1)*.92)],Math.min(...p.ages.slice(-5).map(x=>x.age)))
   const spread=high-sorted[Math.floor((sorted.length-1)*.5)]
   p.need=Math.min(limit,high+Math.min(.075,(direct ? .020 : .039)+spread*.22))
   p.computed=now
  }
  plan()
  if(!t.bv&&(music.seeking||music.readyState<2||music.paused&&!remaining()))return {drop:true}
  const rate=t.bv?1:music.playbackRate
  const wait=remaining()+(start-mediaClock())/rate
  if(wait>limit+.22||wait<-.245)return {drop:true,expired:wait<-.245}
  return {wait,rate,profile:p}
 }
 function info(name){
  const p=profiles.get(name)
  if(!watching()||!p||performance.now()-p.updated>1500)return null
  return p
 }
 return {begin,refresh,reset,remaining,live,observe,offset,clock,watching,info,set,plan,enabled:()=>enabled,reserve,extra:()=>extra}
})()
