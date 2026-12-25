const tf=require('@tensorflow/tfjs'),wasm=require('../dev/bp-wasm/package')
const {BasicPitch,outputToNotesPoly,noteFramesToTime}=require('@spotify/basic-pitch')
const fs=require('node:fs'),path=require('node:path')
const dir=process.argv[2]
async function run(){
 wasm.setWasmPaths(__dirname+path.sep)
 wasm.setThreadsCount(1)
 if(!await tf.setBackend('wasm'))throw Error('WASM unavailable')
 await tf.ready()
 const root=path.resolve(__dirname,'../../node_modules/@spotify/basic-pitch/model')
 const json=JSON.parse(fs.readFileSync(path.join(root,'model.json')))
 const weights=fs.readFileSync(path.join(root,'group1-shard1of1.bin'))
 const model=new BasicPitch(tf.loadGraphModel(tf.io.fromMemory({modelTopology:json.modelTopology,weightSpecs:json.weightsManifest[0].weights,weightData:Uint8Array.from(weights).buffer})))
 const output={}
 for(const key of ['guitar','left','right','bass','harmony','strings','synth']){
  if(!fs.existsSync(path.join(dir,key+'.wav'))&&['harmony','strings','synth'].includes(key))continue
  const wave=fs.readFileSync(path.join(dir,key+'.wav'))
  // Only internal libsndfile stereo PCM16 at 44.1 kHz.
  if(wave.toString('ascii',36,40)!=='data'||wave.readUInt32LE(24)!==44100||wave.readUInt16LE(32)!==4)throw Error('Unexpected internal WAV')
  const mono=new Float32Array(Math.floor((wave.length-44)/8))
  const sample=i=>wave.readInt16LE(i)+wave.readInt16LE(i+2)
  let last=sample(44)
  for(let i=0;i<mono.length;i++){
   const pos=44+i*8,next=sample(pos+4)
   mono[i]=(last+2*sample(pos)+next)/262144;last=next
  }
  const events=output[key]=[],sr=22050
  for(let start=0;start<mono.length;start+=20*sr){
   const a=Math.max(0,start-sr),frames=[],ons=[]
   await model.evaluateModel(mono.subarray(a,start+21*sr),(f,o)=>{frames.push(...f);ons.push(...o)},()=>{})
   for(const x of noteFramesToTime(outputToNotesPoly(frames,ons))){
    const t=x.startTimeSeconds+a/sr
    if(t<start/sr||t>=Math.min(start/sr+20,mono.length/sr)||x.durationSeconds<.085)continue
    events.push([t,x.durationSeconds,x.pitchMidi,x.amplitude])
   }
   console.log('BP',key,Math.round(Math.min(1,(start+20*sr)/mono.length)*100))
  }
 }
 fs.writeFileSync(path.join(dir,'bp.json'),JSON.stringify(output))
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
