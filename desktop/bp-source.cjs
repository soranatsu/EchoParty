// Analyse the stems from a single local job. A worker loads one model and reuses it
// for its whole batch. Processing 20 s at a time caps input memory on long songs.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const all=['guitar','left','right','bass','harmony','strings','synth']
const sr=22050
function read(fd,at,n){
 const buf=Buffer.allocUnsafe(n)
 let used=0
 while(used<n){
  const got=fs.readSync(fd,buf,used,n-used,at+used)
  if(!got)throw Error('Truncated internal WAV')
  used+=got
 }
 return buf
}
function samples(fd,start,end){
 // Stereo 44.1 kHz -> mono 22.05 kHz. Preserve the previous stereo
 // frame at chunk boundaries so the filter is independent of partitioning.
 const before=start?4:0
 const wave=read(fd,44+start*8-before,(end-start)*8+before)
 const sample=i=>wave.readInt16LE(i)+wave.readInt16LE(i+2)
 let last=sample(0)
 const mono=new Float32Array(end-start)
 for(let i=0;i<mono.length;i++){
  const pos=before+i*8,next=sample(pos+4)
  mono[i]=(last+2*sample(pos)+next)/262144;last=next
 }
 return mono
}
async function analyse(dir,keys,progress){
 const tf=require('@tensorflow/tfjs'),wasm=require('../dev/bp-wasm/package')
 const {BasicPitch,outputToNotesPoly,noteFramesToTime}=require('@spotify/basic-pitch')
 wasm.setWasmPaths(__dirname+path.sep)
 wasm.setThreadsCount(1)
 if(!await tf.setBackend('wasm'))throw Error('WASM unavailable')
 await tf.ready()
 const root=path.resolve(__dirname,'../../node_modules/@spotify/basic-pitch/model')
 const json=JSON.parse(fs.readFileSync(path.join(root,'model.json')))
 const weights=fs.readFileSync(path.join(root,'group1-shard1of1.bin'))
 const model=new BasicPitch(tf.loadGraphModel(tf.io.fromMemory({modelTopology:json.modelTopology,weightSpecs:json.weightsManifest[0].weights,weightData:Uint8Array.from(weights).buffer})))
 const output={}
 for(const key of keys){
  const fd=fs.openSync(path.join(dir,key+'.wav'),'r')
  try{
   const wave=read(fd,0,44),size=fs.fstatSync(fd).size
   if(wave.toString('ascii',0,4)!=='RIFF'||wave.toString('ascii',36,40)!=='data'||wave.readUInt16LE(20)!==1||
     wave.readUInt16LE(22)!==2||wave.readUInt32LE(24)!==44100||wave.readUInt16LE(32)!==4||wave.readUInt16LE(34)!==16||
     size<52||size!==44+wave.readUInt32LE(40))throw Error('Unexpected internal WAV')
   const count=Math.floor((size-44)/8),events=output[key]=[]
   for(let start=0;start<count;start+=20*sr){
    const a=Math.max(0,start-sr),frames=[],ons=[]
    await model.evaluateModel(samples(fd,a,Math.min(count,start+21*sr)),(f,o)=>{frames.push(...f);ons.push(...o)},()=>{})
    for(const x of noteFramesToTime(outputToNotesPoly(frames,ons))){
     const t=x.startTimeSeconds+a/sr
     if(t<start/sr||t>=Math.min(start/sr+20,count/sr)||x.durationSeconds<.085)continue
     events.push([t,x.durationSeconds,x.pitchMidi,x.amplitude])
    }
    progress(key,Math.round(Math.min(1,(start+20*sr)/count)*100))
   }
  }finally{fs.closeSync(fd)}
 }
 return output
}
function concurrency(n){
 // Leave resources available for the room, the WebView and the rest of the PC.
 const cpu=Math.floor(os.availableParallelism()/3)
 const memory=Math.floor((os.freemem()/1048576-900)/620)
 const cap=Number(process.env.ECHO_PITCH_WORKERS)
 return Math.max(1,Math.min(4,cpu,memory,n,Number.isInteger(cap)&&cap>0?cap:4))
}
async function run(dir){
 const keys=all.filter((key,i)=>i<4||fs.existsSync(path.join(dir,key+'.wav')))
 const n=concurrency(keys.length),workers=[],done=new Map()
 const progress=(key,percent)=>{
  if((done.get(key)||0)>=percent)return
  done.set(key,percent)
  console.log('BP',key,percent)
 }
 const output={}
 if(n>1){
  try{
   await Promise.all(Array.from({length:n},(_,k)=>new Promise((resolve,reject)=>{
    const batch=keys.filter((_,i)=>i%n===k)
    const worker=new Worker(__filename,{workerData:{dir,keys:batch}})
    workers.push(worker)
    worker.on('message',m=>{
     if(m.output)Object.assign(output,m.output)
     else progress(m.key,m.percent)
    })
    worker.once('error',reject)
    worker.once('exit',code=>code||batch.some(key=>!output[key])?reject(Error('Incomplete worker')):resolve())
   })))
  }catch{
   await Promise.allSettled(workers.map(w=>w.terminate()))
   console.log('BP_RETRY')
  }
 }
 const pending=keys.filter(key=>!output[key])
 if(pending.length)Object.assign(output,await analyse(dir,pending,progress))
 fs.writeFileSync(path.join(dir,'bp.json'),JSON.stringify(Object.fromEntries(keys.map(k=>[k,output[k]]))))
}
if(isMainThread)run(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1})
else analyse(workerData.dir,workerData.keys,(key,percent)=>parentPort.postMessage({key,percent}))
 .then(output=>parentPort.postMessage({output}),e=>{throw e})
