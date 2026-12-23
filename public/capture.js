class VoiceInput extends AudioWorkletProcessor {
 constructor(){super();this.size=sampleRate<=102400&&sampleRate%50===0 ? sampleRate/50 : sampleRate>60000?2048:1024;this.frame=new Float32Array(this.size);this.cursor=0}
 process(inputs){
  const x=inputs[0]?.[0]
  if(x)for(let i=0;i<x.length;i++){
   this.frame[this.cursor++]=x[i]
   if(this.cursor===this.size){
    // Use the midpoint of the analysis window, not the time the UI handles it.
    const at=(currentFrame+i+1-this.frame.length/2)/sampleRate
    this.port.postMessage({x:this.frame,at},[this.frame.buffer])
    this.frame=new Float32Array(this.size);this.cursor=0
   }
  }
  return true
 }
}
registerProcessor('echo-input',VoiceInput)
