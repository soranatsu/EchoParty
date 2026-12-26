// Ephemeral test signals only. Never use a real microphone or a user's media.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'echoparty-signal-'))
const tone=path.join(dir,'tone.wav'),video=path.join(dir,'mv-test.mp4'),words=path.join(dir,'mv-test.lrc')
process.once('exit',()=>{
 for(const file of [tone,video,words])try{fs.unlinkSync(file)}catch{}
 try{fs.rmdirSync(dir)}catch{}
})
const rate=48000,frames=rate*8
const b=Buffer.alloc(44+2*frames)
b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8)
b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22)
b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34)
b.write('data',36);b.writeUInt32LE(frames*2,40)
for(let i=0;i<frames;i++)b.writeInt16LE(Math.round(5600*Math.sin(2*Math.PI*262*i/rate)),44+2*i)
fs.writeFileSync(tone,b)
function movie(){
 require('node:child_process').execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=480x270:rate=15','-i',tone,'-t','8','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-g','15','-c:a','aac','-movflags','+faststart',video],{windowsHide:true})
 fs.writeFileSync(words,'[00:00.00]第一行同步练习\n[00:04.00]第二行同步练习\n')
 return {video,words}
}
module.exports={tone,movie}
