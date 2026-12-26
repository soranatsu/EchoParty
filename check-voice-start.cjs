// Startup on a desktop relay: two different uplinks deliver in batches.
// Same clock and synthetic timings for every run. No audio or network access.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const read=name=>fs.readFileSync('public/'+name+'.js','utf8')
const code=read('audience')+'\n'+read('network')+'\nfunction roomClock(){return audience.clock()}\n'+
 read('party').match(/function correctDrift\(\)\{[\s\S]*?\n\}/)[0]+'\nthis.net=network;this.aud=audience'
function setup(remote,web,solo){
 let time=.2
 const music={paused:false,seeking:false,readyState:4,playbackRate:1,currentTime:0}
 const env={performance:{now:()=>time*1000},localStorage:{},playing:true,hall:{active:()=>true},peers:new Map(),
  t:{uid:'example',by:'lead'},a:{mode:'ktv',people:['lead','guest','me'],mics:[['lead',55],['guest',55]],remote},
  mine:()=>!!solo,stream:null,me:'me',music,roomTime:{clock:()=>time*1000,rtt:()=>310},
  pos:()=>time,mediaClock:()=>music.currentTime,lastCorrection:0,repairs:0,clearTimeout(){},setTimeout(){}}
 if(web)env.webRoom={}
 vm.runInNewContext(code,env)
 env.net.rtt=name=>name==='lead'?0:310
 env.advance=seconds=>{
  while(time<seconds){
   const step=Math.min(.01,seconds-time)
   if(!env.aud.remaining())music.currentTime+=step*music.playbackRate
   time+=step
   if(!env.aud.remaining())env.correctDrift()
  }
 }
 return env
}
const ctx=setup(['guest','me'])
ctx.aud.begin()
const buffer=ctx.aud.offset()
assert(buffer>=.81&&buffer<=1.2)
const events=[]
for(let i=0;i<600;i++){
 const pos=i/50
 for(const [name,base,period] of [['lead',.21,4],['guest',.49,14]]){
  const arrival=Math.ceil(i/period)*period/50+base
  events.push({pos,name,arrival})
 }
}
events.sort((a,b)=>a.arrival-b.arrival)
const errors=[],totals={lead:0,guest:0}
for(const {pos,name,arrival} of events){
 ctx.advance(arrival)
 const at=ctx.net.schedule(name,arrival,.02,null,false,[0,pos+.01])
 if(at==null)continue
 totals[name]++
 errors.push(Math.abs(1000*(ctx.mediaClock()+ctx.music.playbackRate*(at-arrival-ctx.aud.remaining())-pos)))
}
errors.sort((a,b)=>a-b)
const p95=errors[Math.floor(errors.length*.95)]
console.log('Ordered burst fixture',totals,'p95 ms',p95.toFixed(1),'initial listener ms',1000*buffer)
assert(totals.guest>=585&&totals.lead>=585&&p95<32)
for(const [kind,env] of [['web',setup(['me','guest'],true)],['local',setup([])],['performer',setup(['me','guest'],false,true)],['direct',setup(['me','guest'])]]){
 if(kind==='direct')for(const who of ['lead','guest'])env.peers.set(who,{mic:{readyState:'open'},pc:{connectionState:'connected'}})
 env.aud.begin()
 const expected={web:.47,local:.15,performer:0,direct:.125}
 assert(Math.abs(env.aud.offset()-expected[kind])<.001,kind)
}
console.log('Single-hop, LAN, singer and direct startup controls OK')
