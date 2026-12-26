// Short rehearsal loops. Only decode the selected part of each local PCM stem.
// Every source starts on the same audio quantum and wraps in the audio renderer.
async function clip(context,blob,begin,end){
 const head=new DataView(await blob.slice(0,4096).arrayBuffer())
 const u16=i=>head.getUint16(i,true),u32=i=>head.getUint32(i,true)
 if(head.byteLength<44||u32(0)!==0x46464952||u32(8)!==0x45564157)throw Error('RIFF')
 let pos=12,format=0,channels=0,hz=0,bits=0,size=0
 while(pos+8<=head.byteLength){
  const kind=u32(pos),bytes=u32(pos+4);pos+=8
  if(kind===0x20746d66&&bytes>=16){
   format=u16(pos);channels=u16(pos+2);hz=u32(pos+4);bits=u16(pos+14)
  }
  if(kind===0x61746164){size=bytes;break}
  pos+=bytes+(bytes&1)
 }
 if(!size||channels!==2||hz!==44100||format!==1||bits!==16)throw Error('PCM')
 const first=Math.round(hz*begin),last=Math.round(hz*end),count=last-first
 if(first<0||count<1||count>hz*20||last*4>size||pos+last*4>blob.size)throw Error('Clip bounds')
 const pcm=new Int16Array(await blob.slice(pos+first*4,pos+last*4).arrayBuffer())
 if(pcm.length!==2*count)throw Error('Incomplete stem')
 const out=context.createBuffer(2,count,hz)
 // 2 ms taper on either side of a cut prevents a discontinuity at non-zero samples.
 const fade=Math.round(.002*hz)
 for(let k=0;k<2;k++){
  const dest=out.getChannelData(k)
  for(let i=0;i<count;i++)dest[i]=pcm[2*i+k]/32768
  for(let i=0;i<fade;i++){
   const g=.5-.5*Math.cos(Math.PI*i/fade)
   dest[i]*=g;dest[count-1-i]*=g
  }
 }
 return out
}
let stretchLoader
async function processor(context){
 if(!window.SignalsmithStretch){
  stretchLoader??=new Promise((yes,no)=>{
   const tag=document.createElement('script')
   tag.src='/stretch.js';tag.onload=yes;tag.onerror=no
   document.head.append(tag)
  }).catch(e=>{stretchLoader=null;throw e})
  await stretchLoader
 }
 const node=await window.SignalsmithStretch(context)
 await node.configure({blockMs:112,intervalMs:28,splitComputation:true})
 return {node,latency:await node.latency()}
}
export class BandLoop{
 constructor(context){this.ctx=context;this.sources=[]}
 async prepare(tracks,assets,begin,end,rate){
  if(!Number.isFinite(begin)||!Number.isFinite(end)||begin<0||end-begin<.25||end-begin>20||
     !Number.isFinite(rate)||rate<.5||rate>1.25||!tracks.length||tracks.length>11)throw Error('Loop size')
  const files=tracks.map(t=>assets[t.key])
  if(begin!==this.from||end!==this.to||files.length!==this.files?.length||files.some((f,i)=>f!==this.files[i])){
   this.from=begin;this.to=end;this.files=files
   this.clipTask=Promise.all(files.map(f=>clip(this.ctx,f,begin,end)))
  }
  const clipTask=this.clipTask
  const [buffers,stretch]=await Promise.all([clipTask,rate===1?null:this.processor??=processor(this.ctx).catch(e=>{this.processor=null;throw e})])
  return {buffers,stretch,begin,end,rate,tracks}
 }
 start({buffers,stretch,begin,end,rate,tracks},at){
  this.stop()
  const ctx=this.ctx,output=stretch?.node||ctx.destination
  const delay=stretch?.latency||0
  const span=end-begin,offset=Math.min(span-.0001,Math.max(0,at-begin))
  if(stretch){
   // playbackRate holds the loop duration exactly. One pitch correction
   // after the mix preserves the tuning and keeps every stem in phase.
   output.connect(ctx.destination)
   this.shift=output
   output.schedule({active:true,semitones:-12*Math.log2(rate)})
  }
  try{
   for(const [i,track] of tracks.entries()){
    const sample=buffers[i],source=ctx.createBufferSource(),gain=ctx.createGain()
    source.buffer=sample;source.loop=true
    source.playbackRate.value=rate*sample.duration/span
    gain.gain.value=track.media.muted?0:track.media.volume
    source.connect(gain).connect(output)
    this.sources.push({source,gain,track})
   }
   const when=ctx.currentTime+.035
   this.rate=rate;this.span=span;this.begin=begin;this.end=end;this.initial=at
   this.origin=when+delay-offset/rate;this.begins=when+delay;this.period=span/rate
   for(const {source} of this.sources)source.start(when,offset*source.buffer.duration/span)
  }catch(e){this.stop();throw e}
 }
 volume(){
  for(const {gain,track} of this.sources){
   gain.gain.setTargetAtTime(track.media.muted?0:track.media.volume,this.ctx.currentTime,.005)
  }
 }
 position(delay=0){
  const at=this.ctx.currentTime-delay
  if(at<this.begins)return this.initial
  const elapsed=(at-this.origin)*this.rate
  return this.begin+elapsed%this.span
 }
 cycle(delay=0){return Math.max(0,Math.floor((this.ctx.currentTime-delay-this.origin)/this.period))}
 stop(){
  for(const {source,gain} of this.sources){
   try{source.stop()}catch{}
   source.disconnect();gain.disconnect()
  }
  this.sources=[]
  if(this.shift){this.shift.schedule({active:false});this.shift.disconnect();this.shift=null}
 }
 clear(){
  this.stop();this.files=this.clipTask=null
 }
}
