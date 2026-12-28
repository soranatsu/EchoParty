'use strict'
const fs=require('fs'),c=require('crypto'),assert=require('node:assert/strict')
const {verifier}=require('./desktop/sync/access.cjs')
const src=fs.readFileSync('website/identity.js','utf8').replace(/^import.*\r?\n/,'').replace('export default','const worker=').replace('export class','class')
const {worker,Account}=new Function('crypto','DurableObject',src+'\nreturn {worker,Account}')({randomUUID:c.randomUUID,getRandomValues:c.getRandomValues.bind(c),subtle:{importKey:c.subtle.importKey.bind(c.subtle),digest:c.subtle.digest.bind(c.subtle),deriveBits:c.subtle.deriveBits.bind(c.subtle),sign:c.subtle.sign.bind(c.subtle),timingSafeEqual:c.timingSafeEqual}},class{constructor(ctx){this.ctx=ctx}})
const users=new Map,rand=()=>c.randomBytes(32).toString('hex'),secret=rand()
const env={MANAGER_DIGEST:c.createHash('sha256').update(secret).digest('hex'),LIMIT:{limit:()=>({success:true})},USERS:{idFromName:x=>x,get:k=>{
 if(!users.has(k)){
 const m=new Map()
 const a=new Account({blockConcurrencyWhile:f=>f(),storage:{get:key=>structuredClone(m.get(key)),put:(key,row)=>m.set(key,structuredClone(row)),delete:key=>[key].flat().forEach(x=>m.delete(x)),list:o=>new Map([...m].filter(([k])=>k.startsWith(o.prefix)&&(!o.startAfter||k>o.startAfter)).sort().slice(0,o.limit))}})
 users.set(k,{fetch:(u,i)=>a.fetch(new Request(u,i))})
 }
 return users.get(k)
}}}
const name='Demo',proof=rand(),nonce=rand().slice(0,48)
let cookie=''
async function req(op,opts={},status=200,auth=secret){
 const r=await worker.fetch(new Request('https://example.test/identity/'+op,{method:'POST',body:JSON.stringify(opts),headers:{cookie,'x-echo-manager':auth}}),env)
 assert.equal(r.status,status,op+'/'+opts.action+' '+r.status)
 if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
 return r.json()
}
;(async()=>{
 await req('admin',{action:'list'},403,rand())
 await req('seat',{nonce},401)
 const {user}=await req('register',{name,proof})
 const id=user.id
 await req('request',{},403)
 await req('seat',{nonce},403)
 assert.equal((await req('admin',{action:'find',name})).id,id)
 await req('admin',{action:'grant',name,id})
 assert((await req('access')).user.allowed)
 const ticket=(await req('seat',{nonce})).user
 assert.equal(verifier(secret)(nonce,ticket).id,id)
 assert(!verifier(secret)(rand().slice(0,48),ticket))
 await req('request')
 const rid=(await req('admin',{action:'list'})).pending[0].rid
 const room={door:nonce,claim:rand()}
 await req('admin',{action:'approve',name,id,rid,room})
 assert.equal((await req('access')).user.room.rid,rid)
 await req('admin',{action:'revoke',name,id})
 await req('seat',{nonce},403)
 await req('admin',{action:'grant',name,id})
 await req('remove',{proof})
 assert.equal((await req('admin',{action:'list'})).rows.length,0)
 const next=(await req('register',{name,proof})).user
 assert.notEqual(id,next.id)
 await req('admin',{action:'grant',name,id},409)
 await req('seat',{nonce},403)
 console.log('PASS cloud: denial, registration, grant, nonce binding, owner request, approval, revoke, removal and re-registration')
})().catch(e=>{console.log(e.stack.split('\n').slice(0,3));process.exitCode=1})
