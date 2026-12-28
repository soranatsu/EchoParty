'use strict'
const tls = require('node:tls')
const {X509Certificate} = require('node:crypto')
const {isIP} = require('node:net')

function guestConfig(){
  const fs=require('node:fs'),path=require('node:path')
  const serverCert=fs.readFileSync(path.join(__dirname,'server.pem'),'ascii')
  const until=Date.parse(new X509Certificate(serverCert).validTo)/1000
  if(!(until>Date.now()/1000))throw Error('expired')
  return Object.freeze({guest:true,until,port:27641,serverCert})
}
async function readDevice() {
  let data=''
  process.stdin.setEncoding('utf8')
  for await(const chunk of process.stdin){data+=chunk;if(data.length>16000)throw Error('invalid device')}
  const o=JSON.parse(data.replace(/^\uFEFF/,''))
  if(!/^[a-f0-9]{64}$/.test(o.owner)||isIP(o.endpoint)!==4||o.port!==27641||
     !(o.until>Date.now()/1000)||!o.key||!o.cert||!o.serverCert)throw Error('invalid device')
  return Object.freeze(o)
}

function link(o, onPacket, onEnd, identity=true) {
  const trusted=new X509Certificate(o.serverCert).fingerprint256
  const s=tls.connect({host:o.endpoint,port:o.port,family:4,ca:o.serverCert,
    ...(identity&&!o.guest?{key:o.key,cert:o.cert}:{}),servername:'echoparty.private',minVersion:'TLSv1.2',
    rejectUnauthorized:true,ALPNProtocols:[],checkServerIdentity(host,cert){
      return tls.checkServerIdentity(host,cert)||(trusted===cert.fingerprint256?undefined:Error('Certificate mismatch'))
    }})
  let buf='',problem='closed',ready=false,pending=[],remoteCalls=0
  const limit=setTimeout(()=>{problem='timeout';s.destroy()},11500)
  s.setNoDelay(true)
  s.on('secureConnect',()=>{
    if(!s.authorized){problem='untrusted';s.destroy();return}
    clearTimeout(limit)
    ready=true
    for(const m of pending)s.write(m)
    pending=[]
  })
  s.on('data',data=>{
    buf+=data.toString('ascii')
    if(buf.length>12288){s.destroy();return}
    let i
    while((i=buf.indexOf('\n'))!==-1) {
      let m
      try{m=JSON.parse(buf.slice(0,i))}catch{s.destroy();return}
      if(!Array.isArray(m)||typeof m[0]!=='string'){s.destroy();return}
      buf=buf.slice(i+1)
      onPacket(m)
    }
  })
  s.on('error',err=>{problem=/^[A-Z0-9_]+$/.test(err.code||'')?err.code:'network'})
  s.once('close',()=>{clearTimeout(limit);onEnd(problem)})
  return {
    send(packet) {
      if(s.destroyed||s.writableEnded)return false
      const text=JSON.stringify(packet)+'\n'
      if(Buffer.byteLength(text,'utf8')>240||s.writableLength>4096||pending.length>1)return false
      if(ready)s.write(text)
      else pending.push(text)
      remoteCalls++
      return true
    },
    close(){
      clearTimeout(limit)
      if(s.destroyed)return
      if(ready)s.end()
      else s.destroy()
      setTimeout(()=>s.destroy(),900).unref()
    },
    stats(){return {tx:s.bytesWritten,rx:s.bytesRead,calls:remoteCalls,tls:s.getProtocol()}}
  }
}
module.exports={readDevice,link,guestConfig}
