'use strict'
function clean(x){
 if(!x||!['ktv','watch'].includes(x.mode)||!Number.isSafeInteger(x.ms)||x.ms<0||x.ms>86400000)return
 const a={mode:x.mode,ms:x.ms,play:x.play===true,locked:x.locked===true}
 if(x.kind==='empty')return {...a,kind:x.kind,play:false}
 if(!Number.isSafeInteger(x.length)||x.length<1||x.length>86400000||x.ms>x.length)return
 if(!/^[a-f0-9]{32}$/.test(x.uid)||typeof x.uid!=='string')return
 Object.assign(a,{length:x.length,uid:x.uid,kind:x.kind})
 if(x.kind==='demo'&&x.mode==='ktv')return a
 if(x.kind==='file'&&typeof x.ref==='string'&&/^[a-f0-9]{64}$/.test(x.ref))return {...a,ref:x.ref}
 if(typeof x.title!=='string'||x.title.length>120)return
 if(x.kind==='bv'&&typeof x.ref==='string'&&/^BV[a-zA-Z0-9]{10}$/.test(x.ref)&&Number.isSafeInteger(x.part)&&x.part>0&&x.part<=9999)return {...a,ref:x.ref,part:x.part,title:x.title}
 if(x.kind==='net'&&x.mode==='ktv'&&Number.isSafeInteger(x.ref)&&x.ref>0)return {...a,ref:x.ref,title:x.title}
}
module.exports={clean}
