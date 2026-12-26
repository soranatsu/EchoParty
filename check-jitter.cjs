// Reproducible trace replay in seconds. Simulates the listener, with ordered WebSocket delivery.
// To compare a previous checkout, pass its public directory as the first argument.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const source=process.argv[2]||'public'
const read=file=>fs.readFileSync(path.join(source,file+'.js'),'utf8')
function run(pattern,initial=.23,seconds=32,reserve=0){
 let now=1,media=now-initial-.04-reserve/1000
 const music={paused:false,seeking:false,readyState:4,playbackRate:1}
 const ctx={performance:{now:()=>now*1000},localStorage:{audienceReserve:String(reserve)},playing:true,hall:{active:()=>true},peers:new Map(),
  t:{uid:'example',by:'v'},a:{mode:'ktv',people:['v','me'],mics:[['v',0]],remote:['v']},mine:()=>false,stream:null,me:'me',music,
  roomTime:{clock:()=>now*1000,rtt:()=>initial*1000},pos:()=>now,mediaClock:()=>media,
  lastCorrection:0,repairs:0,clearTimeout(){},setTimeout(){}}
 vm.createContext(ctx)
 const code=read('audience')+'\n'+read('network')+'\nfunction roomClock(){return audience.clock()}\n'+read('party').match(/function correctDrift\(\)\{[\s\S]*?\n\}/)[0]+'\nthis.n=network;this.aud=audience'
 vm.runInContext(code,ctx)
 let arrival=0,prev=initial+.04+reserve/1000,prevDue=0,rendered=0,gaps=0,travel=0,peak=0,peakRate=0
 const err=[],targets=[],holds=[]
 for(let i=0;i<seconds*50;i++){
  const stamp=1+i*.02
  arrival=Math.max(arrival,stamp+pattern(i)+[.003,0,.008,.013,0,.005,.016][i%7])
  while(now<arrival){
   const dt=Math.min(.008,arrival-now);media+=dt*music.playbackRate;now+=dt;music.currentTime=media
   ctx.correctDrift();media=music.currentTime
  }
  const at=ctx.n.schedule('v',now,.02,(stamp+.01)*1000,false,[0,stamp+.01])
  const offset=ctx.aud.offset()
  if(i>150){
   peakRate=Math.max(peakRate,Math.abs(music.playbackRate-1))
   peak=Math.max(peak,offset)
   travel+=Math.abs(offset-prev)
   if(at!=null){
    holds.push(at-now);err.push(Math.abs(media+(at-now)*music.playbackRate-stamp))
    if(prevDue)gaps+=Math.max(0,at-prevDue)
    prevDue=at+.02;rendered++
   }
   targets.push(offset)
  }
  prev=offset
 }
 const pct=(values,f)=>Math.round(1000*values.sort((a,b)=>a-b)[Math.floor(values.length*f)])
 const out={rendered,drops:seconds*50-151-rendered,median:pct(err,.5),p95:pct(err,.95),p99:pct(err,.99),peak:Math.round(peak*1000),motion:Math.round(travel*1000),gap:Math.round(1000*gaps),end:Math.round(1000*prev)}
 if(ctx.n.skipped){
  const skipped=ctx.n.skipped('v')
  if(reserve)assert.equal(skipped,0)
  if(reserve&&ctx.aud.enabled()){
   ctx.stream={};assert.equal(ctx.aud.offset(),0)
   ctx.stream=null;ctx.a.choir=['me'];assert.equal(ctx.aud.offset(),0)
   ctx.a.choir=[];ctx.mine=()=>true;assert.equal(ctx.aud.offset(),0)
   ctx.mine=()=>false;ctx.aud.reset();assert.equal(ctx.aud.offset(),0)
  }
  ctx.n.reset();assert.equal(ctx.n.skipped('v'),0)
 }
 console.log(JSON.stringify(out))
 return out
}
const even=run(()=>.23)
const spike=run(i=>i%315===256?.94:.23)
const change=run(i=>i>=450&&i<985?.475:.23)
const wave=run(i=>.17+.045*Math.sin(i/40)+[0,.014,.04,.027][i%4],.17)
if(!process.argv[2]){
 const steady=run(i=>i%315===256?.94:.23,.23,32,750)
 const medium=run(i=>i%230===105?.5:.23,.23,32,300)
 assert(steady.drops===0&&steady.peak<=1200&&steady.p95<25&&steady.gap<45)
 assert(medium.drops===0&&medium.p95<25&&medium.gap<45)
 assert(even.p95<45&&even.drops<=2)
 assert(spike.peak<440&&spike.p99<190&&spike.motion<340)
 assert(change.p95<120&&change.peak>=470&&change.end<350)
 assert(wave.p95<60&&wave.drops<50)
}
