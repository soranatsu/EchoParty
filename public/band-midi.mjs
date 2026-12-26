// Standard MIDI files, type 0 for the selected part and type 1 for an ensemble.
// Use one shared wall clock for every part. Pitch numbers are sounding pitches.
const ppq=960
const instruments={
 guitar:['Guitar',27],left:['Guitar L',27],right:['Guitar R',27],
 bass:['Bass',33],piano:['Piano',0],vocals:['Voice',53],harmony:['Harmony',52],
 strings:['Strings',48],synth:['Synth',81],pad:['Pad',89],other:['Other',0],drums:['Drums',null]
}
function vlq(n){
 if(!Number.isSafeInteger(n)||n<0||n>0x0fffffff)throw Error('Invalid MIDI length')
 const bytes=[n&127]
 while((n>>=7)>0)bytes.unshift(128|(n&127))
 return bytes
}
function label(type,value){
 const text=new TextEncoder().encode(value)
 return [255,type,...vlq(text.length),...text]
}
function timeline(db,changes,auto,bpm){
 const events=[],segments=[]
 const marks=[...changes].sort((a,b)=>a.start-b.start)
 const first=marks[0]?.start??Infinity
 const speeds=new Map([[0,(auto?db.tempo?.[0]?.[1]||db.bpm:bpm)||120]])
 if(auto)for(const [at,speed] of db.tempo||[])if(at>=0&&at<first)speeds.set(at,speed)
 for(const m of marks)speeds.set(m.start,m.bpm)
 const advance=(s,t)=>(t-s.at)*ppq*1e6/s.us+s.tick
 for(const [at,speed] of [...speeds].sort(([a],[b])=>a-b)){
  if(!Number.isFinite(speed)||speed<4||speed>1000)throw Error('Invalid tempo')
  const us=Math.round(60000000/speed)
  const tick=segments.length?advance(segments.at(-1),at):0
  events.push([Math.round(tick),0,[255,81,3,us>>16,us>>8&255,us&255]])
  segments.push({at,us,tick})
 }
 function tick(t){
  let a=0,b=segments.length
  while(b-a>1){
   const i=(a+b)>>1
   if(segments[i].at<=t)a=i
   else b=i
  }
  return Math.round(advance(segments[a],t))
 }
 if(first>0)events.push([0,1,[255,88,4,4,2,24,8]])
 for(const m of marks){
  const t=tick(m.start)
  events.push([t,1,[255,88,4,m.num,Math.log2(m.den),96/m.den,8]],[t,2,label(6,m.meter)])
 }
 return {events,tick}
}
function chunk(name,events,end){
 const buf=[0,...label(3,name)]
 let time=0
 for(const [at,,bytes] of events.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){
  buf.push(...vlq(at-time),...bytes)
  time=at
 }
 buf.push(...vlq(end-time),255,47,0)
 const n=buf.length
 return Uint8Array.from([77,84,114,107,n>>24,n>>16,n>>8,n,...buf])
}
function partTrack({key,rows},db,tick,ch){
 const [instrument,program]=instruments[key]
 const role=db.guitars?.mode==='roles'&&({left:'Lead guitar',right:'Rhythm guitar'})[key]
 const name=role||instrument
 const events=program===null?[]:[[0,3,[192+ch,program]]]
 // Retrigger a repeated pitch without leaving a delayed note-off in its successor.
 const sounding=new Map()
 let end=0
 for(const [t,d,n] of rows){
  const start=tick(t),stop=Math.max(start+1,tick(t+d))
  const old=sounding.get(n)
  if(old?.start===start){old.off[0]=Math.max(old.off[0],stop);continue}
  if(old&&old.off[0]>start)old.off[0]=start
  const off=[stop,4,[128+ch,n,0]]
  events.push([start,5,[144+ch,n,80]],off)
  sounding.set(n,{start,off})
 }
 for(const [t] of events)end=Math.max(end,t)
 return {name,events,end}
}
export function transcribedMidi(parts,db,changes,auto,bpm,ensemble=false){
 if(!parts.length||!ensemble&&parts.length!==1)throw Error('Invalid parts')
 const map=timeline(db,changes,auto,bpm)
 let melodic=0
 const tracks=parts.map(part=>{
  if(melodic===9)melodic++
  const channel=part.key==='drums'?9:melodic++
  if(channel>15)throw Error('Too many channels')
  return partTrack(part,db,map.tick,channel)
 })
 if(ensemble)tracks.unshift({name:'Tempo',events:map.events,end:0})
 else tracks[0].events=map.events.concat(tracks[0].events)
 const end=map.events.reduce((t,[at])=>Math.max(t,at),Math.max(...tracks.map(t=>t.end)))
 const chunks=tracks.map(t=>chunk(t.name,t.events,end))
 const out=new Uint8Array(chunks.reduce((len,c)=>len+c.length,14))
 out.set([77,84,104,100,0,0,0,6,0,+ensemble,0,chunks.length,ppq>>8,ppq&255])
 let offset=14
 for(const c of chunks){out.set(c,offset);offset+=c.length}
 return out
}
