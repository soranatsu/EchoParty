// Only listeners offset their local playhead. The room clock, lead clock and
// performers' monitor paths remain live. All times below are in seconds.
const audience=(()=>{
 const profiles=new Map()
 const limit=1.2
 let target=0,holdUntil=0,timer=0,lastPlan=0,enabled=localStorage.audienceSync!=='off'
 const watching=()=>enabled&&hall.active()&&playing&&!!t&&!mine()&&!stream&&!a.choir?.includes(me)&&(!t.bv||videoBridge)
 const offset=()=>watching()?target:0
 const cue=()=>a?.cue||0
 const remaining=()=>watching()?Math.max(0,(holdUntil-performance.now())/1000):0
 const clock=()=>Math.max(0,offset()?Math.max(cue(),pos()-target):pos())
 function reset(keepMeasurements=false){
  clearTimeout(timer);timer=holdUntil=target=lastPlan=0
  if(!keepMeasurements)profiles.clear()
 }
 function estimate(name,device){
  const peer=peers.get(name)
  const direct=peer?.mic?.readyState==='open'&&peer.pc.connectionState==='connected'
  const internet=a.remote?.includes(name)||a.remote?.includes(me)
  const relay=(network.rtt(name)??(a.remote?.includes(name)?300:0))+(roomTime.rtt()??(a.remote?.includes(me)?300:0))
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
   need=Math.max(need,p&&now-p.updated<5000?p.need:estimate(name,device))
  }
  for(const [name,p] of profiles){
   if(!a.people.includes(name)||now-p.updated>5000){profiles.delete(name);continue}
   if(now-p.updated<1200)need=Math.max(need,p.need)
  }
  // Rise quickly under real congestion. A small hysteresis and slow release
  // keep a single late datagram from making the accompaniment hunt for tempo.
  need=Math.min(limit,need)
  if(initial||need>target+.009)target=need
  else if(need<target-.025)target=Math.max(need,target-.025*elapsed)
  else if(!need&&target<=.025)target=0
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
  else refresh()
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
   p={direct,ages:[],updated:now,computed:0,need:Math.max(.055,age+.035)}
   profiles.set(name,p)
  }
  p.updated=now
  p.ages.push(Math.max(0,age));if(p.ages.length>90)p.ages.shift()
  if(p.ages.length===6||now-p.computed>180){
   const sorted=p.ages.slice().sort((a,b)=>a-b)
   const high=sorted[Math.floor((sorted.length-1)*.92)]
   const spread=high-sorted[Math.floor((sorted.length-1)*.5)]
   p.need=Math.min(limit,high+Math.min(.09,.033+spread*.35))
   p.computed=now
  }
  plan()
  if(!t.bv&&(music.seeking||music.readyState<2||music.paused&&!remaining()))return {drop:true}
  const rate=t.bv?1:music.playbackRate
  const wait=remaining()+(start-mediaClock())/rate
  if(wait>limit+.22||wait<-.65)return {drop:true}
  return {wait,rate,profile:p}
 }
 function info(name){
  const p=profiles.get(name)
  if(!watching()||!p||performance.now()-p.updated>1500)return null
  return p
 }
 return {begin,refresh,reset,remaining,live,observe,offset,clock,watching,info,set,plan,enabled:()=>enabled}
})()
