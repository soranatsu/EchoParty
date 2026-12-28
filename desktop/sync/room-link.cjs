'use strict'
const {performance}=require('node:perf_hooks')
const {randomBytes}=require('node:crypto')
const now=()=>performance.now()
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const median=arr=>[...arr].sort((a,b)=>a-b)[Math.floor(arr.length/2)]
class Clock {
  constructor(){this.pings=[];this.offset=null}
  record(sent,received,server){
    const rtt=received-sent
    if(!(rtt>=0&&rtt<=3500&&Number.isFinite(server)))return
    this.pings.push({rtt,offset:server-(received+sent)/2})
    if(this.pings.length>9)this.pings.shift()
    const fast=[...this.pings].sort((a,b)=>a.rtt-b.rtt).slice(0,this.pings.length>=5?3:1)
    const estimate=median(fast.map(v=>v.offset))
    this.offset=this.offset==null||Math.abs(estimate-this.offset)>140?estimate:this.offset+(estimate-this.offset)*.55
    const central=median(this.pings.map(v=>v.rtt))
    return [Math.round(rtt),Math.round(central),Math.round(median(this.pings.map(v=>Math.abs(v.rtt-central))))]
  }
  age(received,stamp){
    return this.offset==null?null:clamp(received+this.offset-stamp,0,3500)
  }
}

// A private, RAM-only seat capability survives transport loss, never an explicit leave.
// Only the resume handshake is retried. Previous control messages are never resubmitted.
function createSeat({owner,invite,device,connect,emit,opened,ended,attempted}){
  const seat=randomBytes(32).toString('hex')
  let wire,connected=false,closed=false,wasOpen=false,deadline=0,tries=0,timer,pulse,watch,handshake
  let latest=null,n=0,timing=new Clock(),sent=new Map(),awaitingControl
  function discard(graceful){
    clearTimeout(timer);clearTimeout(pulse);clearTimeout(watch);clearTimeout(handshake);clearTimeout(awaitingControl)
    const old=wire
    wire=null
    connected=false
    sent.clear()
    if(old){if(graceful)old.send(['leave']);old.close()}
  }
  function stop(reason,graceful=true){
    if(closed)return
    closed=true;discard(graceful);ended(reason)
  }
  function recover(reason){
    if(closed)return
    discard(false)
    if(!wasOpen)return stop(reason,false)
    if(!deadline)deadline=now()+20000
    const left=deadline-now()
    if(left<=120)return stop('expired',false)
    // Six small probes in the first six seconds, then a slower cadence on lengthy outages.
    const waits=[240,525,850,1100,1150,1150,1400,1750,2250]
    const wait=Math.min(waits[Math.min(tries,waits.length-1)]+Math.random()*110,left)
    emit(['recover',Math.round(left),++tries])
    timer=setTimeout(()=>dial(true),wait)
  }
  function tick(){
    if(!connected||!wire||closed)return
    clearTimeout(pulse)
    sent.set(++n,now())
    if(!wire.send(['time',n])){recover('network');return}
    clearTimeout(watch)
    watch=setTimeout(()=>recover('network'),3900)
  }
  function pace(){
    clearTimeout(pulse)
    if(!connected||sent.size)return
    pulse=setTimeout(tick,timing.pings.length<3?560:(latest?.[6]?6400:11900))
  }
  function dial(resume){
    if(closed||wire)return
    if(resume&&deadline<=now())return stop('expired',false)
    attempted()
    timing=new Clock()
    sent.clear()
    latest=null
    const candidate=connect(device,m=>{
      if(candidate!==wire||closed)return
      const t=now(),op=m[0]
      if(op==='state'||op==='denied'||op==='stale')clearTimeout(awaitingControl)
      if(op==='invalid'||op==='full'&&!connected)return stop(op,false)
      if(op==='expired')return stop('expired',false)
      if(op==='occupied')return stop('busy',false)
      if(op==='closed')return stop(['expired','idle','replaced'].includes(m[1])?m[1]:'ended',false)
      if((op==='hosted'&&owner)||(op==='joined'&&!owner)){
        clearTimeout(handshake)
        wasOpen=connected=true
        deadline=tries=0
        opened(owner?m[2]:null)
        emit(['connected',m[1],owner,resume])
        tick()
      }else if(!connected){
        stop('network',false)
      }else if(owner&&['grant','revoked','full'].includes(op)){
        clearTimeout(awaitingControl)
        emit(m)
      }else if(op==='time'){
        const start=sent.get(m[1])
        if(start==null)return
        sent.delete(m[1]);clearTimeout(watch)
        const measures=timing.record(start,t,m[2])
        if(measures){
          const projected=latest?.[6]?Math.min(latest[4],latest[5]+Math.max(0,t+timing.offset-latest[9])):null
          if(timing.pings.length<3)measures[2]=null
          emit(['clock',...measures,latest?.[1]??-1,projected==null?null:Math.round(projected)])
        }
        pace()
      }else if(op==='state'){
        const changed=latest?.[6]!==m[6]
        latest=m
        const age=timing.age(t,m[9])
        emit([...m.slice(0,9),age==null?null:Math.round(age),...m.slice(10,13)])
        if(changed)pace()
      }else if(op==='denied'||op==='stale')emit([op])
    },reason=>{
      if(candidate!==wire||closed)return
      if(String(reason).includes('CERT')||String(reason).includes('SSL'))stop('identity',false)
      else recover(reason==='timeout'?'timeout':'network')
    })
    wire=candidate
    handshake=setTimeout(()=>recover('timeout'),resume?clamp(deadline-now(),20,3200):12600)
    if(!candidate.send(resume?['resume',seat]:owner?['open',device.owner,seat]:[device.guest?'redeem':'join',invite,seat]))recover('network')
  }
  return {
    start(){dial(false)},
    send(packet){
      if(connected&&!closed&&wire){
        if(!wire.send(packet))recover('network')
        else{
          // On an unacknowledged control, test the path now instead of waiting for the idle ping.
          // Never replay a seek or a toggle. The next state is authoritative.
          clearTimeout(awaitingControl)
          awaitingControl=setTimeout(()=>{if(!sent.size&&connected)tick()},810)
        }
      }else emit(['blocked'])
    },
    isOnline(){return connected&&!closed},
    stop
  }
}
module.exports={Clock,createSeat}
