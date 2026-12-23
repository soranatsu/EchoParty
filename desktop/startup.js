const fs=require('node:fs')
const base=Number(process.env.PORT||3786),bind=process.env.BIND||'127.0.0.1'
async function existing(port){
 const url='http://127.0.0.1:'+port
 async function read(path){
 const r=await fetch(url+path,{signal:AbortSignal.timeout(900),redirect:'error',headers:{Connection:'close'}})
 if(!r.ok)throw Error()
 return r.text()
 }
 try{
 let info
 try{info=JSON.parse(await read('/.well-known/echoparty'))}catch{}
 if(info?.app==='EchoParty'&&info.api===11&&info.http===port&&(bind==='127.0.0.1'||bind===info.bind))return info
 }catch{}
}
async function boot(){
 let last
 if(!process.env.TESTING)try{last=Number(fs.readFileSync(require('node:path').join(process.env.ECHO_DATA||'data','local-port'),'utf8'))}catch{}
 for(let p of new Set([base,last])){
 if(process.env.ECHO_VIDEO_KEY)break // This WebView and cache share a per-launch secret.
 if(!Number.isInteger(p)||p<1024||p>65535)continue
 const found=await existing(p)
 if(found)return {...found,reused:true}
 }
 if(last>=3786&&last<=3826&&base===3786)process.env.PORT=String(last)
 const info=await require('../server')
 if(!process.env.TESTING)fs.writeFileSync(require('node:path').join(process.env.ECHO_DATA||'data','local-port'),String(info.http))
 return info
}
module.exports=boot


