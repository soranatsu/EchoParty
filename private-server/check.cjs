'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {once}=require('node:events')
const WebSocket=require('ws'),{serve,issue,clean}=require('./server.cjs')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'echo-private-check-'))
const hub=serve({port:0,dir})
const sockets=[]
async function run(){
 await once(hub,'listening')
 const address='ws://127.0.0.1:'+hub.address().port+'/party'
 function dial(key){
  const w=new WebSocket(address,{headers:{authorization:'Bearer '+key}})
  sockets.push(w);w.on('error',()=>{})
  w.on('message',d=>{const m=JSON.parse(d);w.emit('msg:'+m[0],m)})
  return w
 }
 const send=(w,m)=>w.send(JSON.stringify(m))
 const next=(w,op)=>once(w,'msg:'+op).then(([v])=>v)
 const h=issue('host',dir),g=issue('member',dir)
 const bad=dial('invalid')
 await once(bad,'error')
 const wrong=dial(g);await once(wrong,'open');send(wrong,['open'])
 assert.equal((await once(wrong,'close'))[0],4003)
 const a=dial(h);await once(a,'open');send(a,['open'])
 const [,num]=await next(a,'ready')
 const b=dial(g);await once(b,'open');send(b,['join',num])
 assert.equal((await next(b,'ready'))[2],false)
 const state={mode:'ktv',ms:1245,kind:'demo',length:40000,uid:'c'.repeat(32),play:false,locked:false}
 send(a,['state',{...state,path:'local-only',files:[1],cookie:'drop'}])
 assert.deepEqual((await next(b,'state'))[1],state)
 send(b,['control',{uid:state.uid,ms:3210,play:true}])
 assert.equal((await next(a,'control'))[1].ms,3210)
 assert(!clean({...state,kind:'net',ref:'file://example'}))
 send(b,['pick',{...state,kind:'net',title:'Test',ref:123}])
 assert.equal((await next(a,'pick'))[1].ref,123)
 const id=require('node:crypto').createHash('sha256').update(g).digest('hex')
 fs.renameSync(path.join(dir,id+'.role'),path.join(dir,id+'.revoked'))
 send(b,['ping']);assert.equal((await once(b,'close'))[0],4003)
 console.log('PASS private server roles, pairing, member seek, request, field filtering and revocation')
}
const limit=setTimeout(()=>process.exit(1),9000)
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 clearTimeout(limit);for(const w of sockets)w.terminate();hub.close()
 for(const name of fs.readdirSync(dir))if(/^[a-f0-9]{64}\.(role|revoked)$/.test(name))fs.unlinkSync(path.join(dir,name))
 fs.rmdirSync(dir)
})

