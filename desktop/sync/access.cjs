'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const {start,allow}=require('./local.cjs'),{link}=require('./link.cjs')
const {publish}=require('./friends.cjs')
const idOf=row=>row&&crypto.createHash('sha256').update(row.name+'\0'+row.salt).digest('hex')
const fail=code=>{throw Object.assign(Error('Access unavailable'),{status:code})}
async function unseal(device=false){
 const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const {stdout}=await exec(exe,['-NoLogo','-NoProfile','-NonInteractive','-File',path.join(__dirname,'unseal.ps1'),...(device?['-Device']:[])],{windowsHide:true,maxBuffer:24000,timeout:11000})
 const cfg=JSON.parse(stdout.trim())
 if(device&&!(cfg.until>Date.now()/1000))fail(410)
 return cfg
}
async function cloud(secret,body){
 const r=await fetch('https://echoparty.pages.dev/identity/admin',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{'content-type':'application/json','origin':'https://echoparty.pages.dev','x-echo-manager':secret},body:JSON.stringify(body)})
 if(!r.ok)fail(r.status)
 return r.json()
}
function verifier(secret){
 const key=crypto.createHash('sha256').update(secret).digest('hex')
 return (nonce,proof)=>{
  if(typeof nonce!=='string'||!/^[0-9a-f]{48}$/.test(nonce)||typeof proof!=='string'||!/^[0-9a-f-]{36}\.\d{13}\.[0-9a-f]{64}$/.test(proof))return null
  const [id,ts,sig]=proof.split('.'),until=Number(ts)
  if(until<=Date.now()||until>Date.now()+125000)return null
  const expected=crypto.createHmac('sha256',key).update('seat:'+nonce+':'+id+'.'+ts).digest()
  return crypto.timingSafeEqual(expected,Buffer.from(sig,'hex'))?{id,until}:null
 }
}
function install({app,user,db,remote,guard,read=unseal,request=cloud}){
 if(!guard||read===unseal&&(process.platform!=='win32'||!fs.existsSync(path.join(process.env.LOCALAPPDATA||'','EchoParty','PrivateSyncTrial','access.dpapi'))))return
 db.exec('CREATE TABLE IF NOT EXISTS host_rights(id TEXT PRIMARY KEY, created INTEGER, allowed INTEGER DEFAULT 0)')
 const record=db.prepare('SELECT name,salt FROM users WHERE name=?')
 const info=db.prepare('SELECT created,allowed FROM host_rights WHERE id=?')
 const right=db.prepare('INSERT INTO host_rights(id,allowed) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET allowed=excluded.allowed')
 let master,session=null
 const keys=async()=>{if(!master)master=read(false).catch(e=>{master=null;throw e});return master}
 const present=(row,m)=>{
  if(!row)fail(404)
  const id=idOf(row),a=info.get(id),admin=id===m.primary
  return {name:row.name,id,created:a?.created||null,allowed:admin||!!a?.allowed,admin}
 }
 function stop(s){
  if(!s||session!==s)return
  session=null;clearInterval(s.timer);clearTimeout(s.deadline);s.service?.stop()
  if(s.pending)s.clear?.()
 }
 function mine(s){if(session!==s||!s.valid()){stop(s);fail(403)}}
 function reserve(valid){
  if(session)fail(409)
  const s=session={valid}
  s.timer=setInterval(()=>{if(!valid())stop(s)},1500);s.timer.unref()
  return s
 }
 app.post('/host-access',async(q,r)=>{
  r.set('Cache-Control','private, no-store')
  if(!remote.local(q)||remote.external(q)||q.socket.remoteAddress!=='127.0.0.1'||q.headers.origin!=='http://'+q.headers.host||q.headers['x-echo-host']!==guard||!q.is('application/json'))return r.sendStatus(403)
  try{
   const {action,source,name,id,rid,cursor}=q.body||{}
   const who=user(q),me=who&&record.get(who)
   if(!me)fail(403)
   const m=await keys(),current=present(me,m),valid=()=>user(q)===who&&present(me,m).allowed
   if(!valid())fail(403)
   if(action==='status')return r.json({admin:current.admin,allowed:true})
   if(action==='stop'&&(current.admin||session?.valid&&session.who===who)){stop(session);return r.json({ok:true})}
   if(action==='open'){
    const s=reserve(valid);s.who=who
    try{
     const cfg=await read(true);mine(s)
     const svc=await start(cfg,{verify:verifier(m.manager),autoQuit:false,parent:q.headers.origin})
     if(session!==s){svc.stop();fail(403)}
     s.service=svc;mine(s)
     return r.json({url:svc.url})
    }catch(e){stop(s);throw e}
   }
   if(!current.admin)fail(403)
   if(!['list','find','grant','revoke','approve','decline'].includes(action))fail(400)
   if(action!=='list'&&(typeof name!=='string'||!name||name.length>48))fail(400)
   if(source==='local'){
    if(action==='list')return r.json({rows:db.prepare('SELECT name,salt FROM users ORDER BY name LIMIT 31 OFFSET ?').all(Number.isSafeInteger(cursor)&&cursor>0?cursor:0).map(x=>present(x,m)).slice(0,30),cursor:db.prepare('SELECT COUNT(*) AS n FROM users').get().n>(Number(cursor)||0)+30?(Number(cursor)||0)+30:null})
    const target=present(record.get(name),m)
    if(action==='find')return r.json(target)
    if(!['grant','revoke'].includes(action)||id!==target.id||target.admin)fail(403)
    right.run(id,action==='grant'?1:0)
    if(action==='revoke'&&session?.who===name)stop(session)
    return r.json({...target,allowed:action==='grant'})
   }
   if(source!=='web')fail(400)
   const call=(act,params={})=>request(m.manager,{action:act,name,id,rid,cursor,...params})
   if(action!=='approve'){
    const result=await call(action)
    if(action==='grant')session?.service?.reinstate(id)
    if(action==='revoke'){if(session?.remoteId===id)stop(session);else session?.service?.revoke(id)}
    if(action==='list')result.active=session?.remoteId?session.name:null
    if(!valid())fail(403)
    return r.json(result)
   }
   if(typeof rid!=='string'||!rid)fail(400)
   const list=await call('list')
   if(!valid()||!list.pending.some(x=>x.rid===rid&&x.id===id&&x.name===name))fail(409)
   const s=reserve(valid)
   try{
    const cfg=await read(true);mine(s)
    s.remoteId=id;s.name=name
    const claim=crypto.randomBytes(32).toString('hex')
    const delegate={id,claim,until:Date.now()+150000,started(){clearTimeout(s.deadline);s.clear()}}
    s.clear=()=>{s.pending=false;call('close').catch(()=>{})}
    const door=await new Promise((resolve,reject)=>{
     const timeout=setTimeout(()=>reject(Error('offline')),42000)
     s.service=publish({cfg,verify:verifier(m.manager),connect:link,allow,delegate,
      notify:(state,n,d)=>{if(state==='ready'){clearTimeout(timeout);resolve(d)}},
      done(){clearTimeout(timeout);reject(Error('closed'));stop(s)}})
    })
    mine(s)
    await call('approve',{room:{door,claim}})
    if(session!==s){s.clear();fail(409)}
    if(delegate.claim){
     s.pending=true
     delegate.until=Date.now()+100000
     s.deadline=setTimeout(()=>stop(s),101000)
    }
    return r.json({ok:true})
   }catch(e){stop(s);throw e}
  }catch(e){if(!r.headersSent)r.status(e.status||503).json({ok:false})}
 })
 return {
  registered(name){const id=idOf(record.get(name));if(id)db.prepare('INSERT OR IGNORE INTO host_rights(id,created) VALUES(?,?)').run(id,Date.now())},
  changed(){if(session&&!session.valid())stop(session)}
 }
}
module.exports={install,unseal,cloud,idOf,verifier}
