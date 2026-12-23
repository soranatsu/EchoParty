const assert=require('node:assert/strict')
const {release,compare}=require('./desktop/updates')
assert(compare('1.10.0','1.9.9')>0)
assert(compare('1.1.3','1.1.4')<0)
const info={tag_name:'v2.0.0',assets:['win-x64.exe','macOS-arm64.zip','macOS-x64.zip'].map(s=>({name:'EchoParty-v2.0.0-'+s,size:8888,state:'uploaded',digest:'sha256:'+'a'.repeat(64)}))}
for(const [os,arch,s] of [['win32','x64','win-x64.exe'],['darwin','arm64','macOS-arm64.zip'],['darwin','x64','macOS-x64.zip']]){
 const result=release(info,os,arch)
 assert(result.name.endsWith(s))
}
for(const patch of [{draft:true},{prerelease:true},{tag_name:'v2.0.0-rc1'},{assets:[]}]){
 assert.throws(()=>release({...info,...patch},'darwin','arm64'))
}
info.assets[0].digest=''
assert.throws(()=>release(info,'win32','x64'))
console.log('Release filtering and architecture selection OK')
