import {DurableObject} from 'cloudflare:workers'
const enc=new TextEncoder()
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
const digest=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const reply=(status,user=null,cookie)=>Response.json({user},{status,headers:{
 'Cache-Control':'private, no-store',...(cookie===undefined?{}:{'Set-Cookie':'__Secure-echoSession='+cookie+'; Path=/identity/; Secure; HttpOnly; SameSite=Strict; Max-Age='+(cookie?2592000:0)})
}})
async function verifier(proof,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(proof),'PBKDF2',false,['deriveBits'])
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:100000},key,256))
}
export default {async fetch(req,env){
 const op=new URL(req.url).pathname.slice('/identity/'.length)
 if(!['login','register','session','logout','remove'].includes(op))return reply(404)
 const token=req.headers.get('cookie')?.match(/(?:^|; *)__Secure-echoSession=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/)
 const auth=op==='login'||op==='register'
 if(!auth&&!token)return op==='remove'?reply(401):reply(200)
 if(!(await env.LIMIT.limit({key:req.headers.get('cf-connecting-ip')||'local'})).success)return reply(429)
 const data=await req.json().catch(()=>null)
 const name=String(data?.name||'').trim().normalize('NFKC')
 if(auth&&!/^[\p{L}\p{N}_-]{3,24}$/u.test(name))return reply(400)
 const key=auth?await digest(name.toLowerCase()):token[1]
 return env.USERS.get(env.USERS.idFromName(key)).fetch('https://internal/',{method:'POST',body:JSON.stringify({key,op,name,proof:data?.proof,token:token?.[2]})})
}}
export class Account extends DurableObject{
 async fetch(req){
  const {op,key,name,proof,token}=await req.json()
  return this.ctx.blockConcurrencyWhile(async()=>{
   const db=this.ctx.storage,now=Date.now(),row=await db.get('user')
   const sessions=(row?.sessions||[]).filter(x=>x.until>now)
   const hash=token&&await digest(token)
   const valid=sessions.some(s=>s.hash===hash)
   const profile=row&&{name:row.name,id:row.id}
   if(op==='session')return reply(200,valid?profile:null)
   if(op==='logout'){
    if(valid)await db.put('user',{...row,sessions:sessions.filter(s=>s.hash!==hash)})
    return reply(200,null,'')
   }
   if(op==='remove'&&!valid)return reply(401)
   if(typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))return reply(400)
   if(op==='register'&&row)return reply(409)
   const salt=row?.salt||random()
   const value=await verifier(proof,salt)
   if(op!=='register'&&(!row||!crypto.subtle.timingSafeEqual(enc.encode(value),enc.encode(row.value))))return reply(401)
   if(op==='remove'){await db.delete('user');return reply(200,null,'')}
   const user=row||{id:crypto.randomUUID(),name,salt,value}
   const fresh=random()
   user.sessions=[...sessions.filter(s=>s.hash!==hash).slice(-9),{hash:await digest(fresh),until:now+2592000000}]
   await db.put('user',user)
   return reply(200,{name:user.name,id:user.id},key+'.'+fresh)
  })
 }
}
