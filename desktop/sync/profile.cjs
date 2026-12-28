'use strict'
const crypto=require('node:crypto')
const {spawn}=require('node:child_process')
const path=require('node:path')
const vault=process.env.ECHO_VAULT
delete process.env.ECHO_VAULT
function address(value){
 const u=new URL(value)
 if(u.username||u.password||u.hash||u.search||u.pathname!=='/'&&u.pathname!=='/party'||
  !['https:','wss:'].includes(u.protocol)&&!(u.protocol==='ws:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error()
 return 'ws'+(u.protocol==='ws:'?'':'s')+'://'+u.host+'/party'
}
async function protect(data,seal){
 if(process.platform==='win32'){
  return new Promise((resolve,reject)=>{
   const proc=spawn(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security; $v=[Convert]::FromBase64String([Console]::ReadLine()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+(seal?'Protect':'Unprotect')+"($v,$null,'CurrentUser'))"],
    {windowsHide:true,timeout:8500,stdio:['pipe','pipe','ignore']})
   let result=''
   proc.stdout.on('data',d=>result+=d)
   proc.on('error',reject);proc.stdin.on('error',reject)
   proc.on('close',code=>code||!result.trim()?reject(Error()):resolve(Buffer.from(result.trim(),'base64')))
   proc.stdin.end(data.toString('base64')+'\n')
  })
 }
 if(!vault)throw Error('No local keychain')
 const key=Buffer.from(vault,'hex')
 if(seal){
  const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv)
  return Buffer.concat([iv,c.update(data),c.final(),c.getAuthTag()])
 }
 const c=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
 c.setAuthTag(data.subarray(-16))
 return Buffer.concat([c.update(data.subarray(12,-16)),c.final()])
}
function profiles(db){
 db.exec('CREATE TABLE IF NOT EXISTS private_servers(id TEXT PRIMARY KEY, value BLOB NOT NULL)')
 function id(name){
  const row=db.prepare('SELECT salt FROM users WHERE name=?').get(name)
  if(!row)throw Error()
  return crypto.createHash('sha256').update(name+'\0'+row.salt).digest('hex')
 }
 return {
  async load(name){
   const owner=id(name),data=db.prepare('SELECT value FROM private_servers WHERE id=?').get(owner)
   if(!data)return null
   const p=JSON.parse((await protect(Buffer.from(data.value),false)).toString())
   if(p.owner!==owner||address(p.url)!==p.url)throw Error()
   return p
  },
  async save(name,p){
   const owner=id(name),sealed=await protect(Buffer.from(JSON.stringify({...p,owner})),true)
   db.prepare('INSERT OR REPLACE INTO private_servers VALUES(?,?)').run(owner,sealed)
  },
  forget(name){db.prepare('DELETE FROM private_servers WHERE id=?').run(id(name))}
 }
}
module.exports={profiles,address}

