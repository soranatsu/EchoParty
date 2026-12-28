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
const out=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const validName=name=>/^[\p{L}\p{N}_-]{3,24}$/u.test(name)
const canonical=name=>name.trim().normalize('NFKC').toLowerCase()
const call=(env,key,data)=>env.USERS.get(env.USERS.idFromName(key)).fetch('https://internal/',{method:'POST',body:JSON.stringify(data)})
const directory=(env,data)=>call(env,'access-directory-v1',{directory:true,...data})
export default {async fetch(req,env){
 const op=new URL(req.url).pathname.slice('/identity/'.length)
 if(!['login','register','session','logout','remove','access','request','cancel','seat','admin'].includes(op))return reply(404)
 const data=await req.json().catch(()=>null)
 if(op==='admin'){
  const secret=req.headers.get('X-Echo-Manager')||''
  if(!/^[a-f0-9]{64}$/.test(secret)||!env.MANAGER_DIGEST||!crypto.subtle.timingSafeEqual(enc.encode(await digest(secret)),enc.encode(env.MANAGER_DIGEST)))return out({},403)
  const name=String(data?.name||'').trim().normalize('NFKC')
  const action=data?.action
  if(action==='list')return directory(env,{action,cursor:data.cursor})
  if(!['find','grant','revoke','approve','decline','close'].includes(action)||!validName(name))return out({},400)
  const key=await digest(canonical(name))
  const row=await (await call(env,key,{op:'internalInfo'})).json()
  if(!row.id)return out({},404)
  if(action!=='find'&&row.id!==data.id)return out({},409)
  return directory(env,{action,row,rid:data.rid,room:data.room})
 }
 const token=req.headers.get('cookie')?.match(/(?:^|; *)__Secure-echoSession=([a-f0-9]{64})\.([a-f0-9]{64})(?:;|$)/)
 const auth=op==='login'||op==='register'
 if(!auth&&!token)return ['session','logout'].includes(op)?reply(200):reply(401)
 if(!(await env.LIMIT.limit({key:req.headers.get('cf-connecting-ip')||'local'})).success)return reply(429)
 const name=String(data?.name||'').trim().normalize('NFKC')
 if(auth&&!validName(name))return reply(400)
 const key=auth?await digest(canonical(name)):token[1]
 const gated=['access','request','cancel','seat'].includes(op)
 const result=await call(env,key,{key,op:gated?'session':op,name,proof:data?.proof,token:token?.[2]})
 if(!result.ok||op==='logout')return result
 if(op==='remove'){
  const old=result.headers.get('X-Removed')
  if(old)await directory(env,{action:'forget',key,id:old})
  return reply(200,null,'')
 }
 const profile=(await result.clone().json()).user
 if(!profile)return gated?reply(401):result
 if(op==='seat'){
  const nonce=data?.nonce
  if(!env.MANAGER_DIGEST||!/^([a-f0-9]{48})$/.test(nonce))return reply(403)
  const state=await (await directory(env,{action:'access',row:profile})).json()
  if(!state.user?.allowed)return reply(403)
  const until=Date.now()+95000
  const payload=profile.id+'.'+until
  const signing=await crypto.subtle.importKey('raw',enc.encode(env.MANAGER_DIGEST),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const sig=hex(await crypto.subtle.sign('HMAC',signing,enc.encode('seat:'+nonce+':'+payload)))
  return reply(200,payload+'.'+sig)
 }
 if(gated)return directory(env,{action:op,row:profile})
 if(auth||op==='session'){
  // Session restoration still works if the optional directory is unavailable.
  try{await directory(env,{action:'remember',row:profile})}catch{}
 }
 return result
}}
async function roster(db,input){
 const {action,row,rid,room}=input,now=Date.now()
 if(action==='list'){
  const opts={prefix:'member:',limit:31}
  if(/^member:[a-f0-9]{64}$/.test(input.cursor))opts.startAfter=input.cursor
  const entries=[...(await db.list(opts))]
  const pending=[...(await db.list({prefix:'pending:',limit:100})).values()].filter(x=>x.until>now)
  return out({rows:entries.slice(0,30).map(([,v])=>v),cursor:entries.length>30?entries[29][0]:null,pending})
 }
 const key=row?await digest(canonical(row.name)):input.key
 const slot='member:'+key,wait='pending:'+key,ready='approved:'+key
 let item=await db.get(slot)
 if(action==='forget'){
  if(item?.id===input.id)await db.delete([slot,wait,ready])
  return out({})
 }
 if(item?.id!==row.id){
  if(item)await db.delete([wait,ready])
  item={id:row.id,name:row.name,created:row.created||null,allowed:false}
  await db.put(slot,item)
 }
 if(action==='remember')return out({})
 if(action==='find')return out(item)
 if(action==='grant'||action==='revoke'){
  item.allowed=action==='grant'
  await db.put(slot,item)
  if(!item.allowed)await db.delete([wait,ready])
  return out(item)
 }
 if(!item.allowed)return action==='access'?out({user:{allowed:false}}):out({},403)
 let request=await db.get(wait),approved=await db.get(ready)
 if(request&&request.until<=now){await db.delete(wait);request=null}
 if(approved&&approved.until<=now){await db.delete(ready);approved=null}
 if(action==='cancel'){await db.delete([wait,ready]);return out({user:{allowed:true}})}
 if(action==='close'){
  if(approved&&approved.rid===rid)await db.delete(ready)
  return out({})
 }
 if(action==='request'&&!request&&!approved){
  request={rid:crypto.randomUUID(),id:row.id,name:row.name,until:now+600000}
  await db.put(wait,request)
 }
 if(action==='approve'||action==='decline'){
  if(!request||rid!==request.rid||request.id!==item.id)return out({},409)
  if(action==='approve'){
   if(!/^[a-f0-9]{48}$/.test(room?.door)||!/^[a-f0-9]{64}$/.test(room?.claim))return out({},400)
   await db.put(ready,{rid,door:room.door,claim:room.claim,until:now+100000})
  }
  await db.delete(wait)
  return out({ok:true})
 }
 return out({user:{allowed:true,pending:request?.until||null,room:approved||null}})
}
export class Account extends DurableObject{
 async fetch(req){
  const input=await req.json(),{op,key,name,proof,token}=input
  return this.ctx.blockConcurrencyWhile(async()=>{
   const db=this.ctx.storage,now=Date.now()
   if(input.directory)return roster(db,input)
   const row=await db.get('user')
   const sessions=(row?.sessions||[]).filter(x=>x.until>now)
   const hash=token&&await digest(token)
   const valid=sessions.some(s=>s.hash===hash)
   const profile=row&&{name:row.name,id:row.id,created:row.created||null}
   if(op==='internalInfo')return out(profile||{})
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
   if(op==='remove'){await db.delete('user');return new Response('{}',{headers:{'X-Removed':row.id}})}
   const user=row||{id:crypto.randomUUID(),name,salt,value,created:now}
   const fresh=random()
   user.sessions=[...sessions.filter(s=>s.hash!==hash).slice(-9),{hash:await digest(fresh),until:now+2592000000}]
   await db.put('user',user)
   return reply(200,{name:user.name,id:user.id,created:user.created||null},key+'.'+fresh)
  })
 }
}
