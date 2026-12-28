const os=require('node:os'),https=require('node:https'),crypto=require('node:crypto')
function adapters(){
 const rows=Object.entries(os.networkInterfaces()).flatMap(([name,items])=>items.filter(d=>d.family==='IPv4'&&!d.internal&&!d.address.startsWith('169.254.')).map(d=>({ip:d.address,name,mask:d.netmask})))
 if(process.env.TESTING)return [{ip:'127.0.0.1',name:'Loopback test',mask:'255.0.0.0'}]
 const rank=row=>{
  const virtual=/virtual|vmware|vEthernet|TAP|VPN|WSL|Hyper-V|docker|clash|tun|tailscale|zerotier|虚拟/i.test(row.name)
  const prefix=/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(row.ip)
  return (prefix?12:0)+(virtual?-40:0)+(/wi-?fi|wlan|无线/i.test(row.name)?5:/ethernet|以太网/i.test(row.name)?4:0)+(row.mask==='255.255.255.255'?-15:0)
 }
 return rows.filter(x=>x.mask&&x.mask!=='0.0.0.0').sort((x,y)=>rank(y)-rank(x))
}
const ip4=v=>v.split('.').reduce((n,x)=>(n<<8)|Number(x),0)
module.exports=({app,io,rooms,user,local})=>{
 let active,cert,pending=false
 const from=q=>q.socket.echoLan
 function verify(link){
  const fingerprint=new crypto.X509Certificate(cert.cert).fingerprint256
  return new Promise(resolve=>{
   const opt={ca:cert.cert,agent:false,signal:AbortSignal.timeout(2500),
    checkServerIdentity:(_,peer)=>peer.fingerprint256===fingerprint?undefined:Error('Unexpected LAN listener')}
   https.get(link.url+'/health/'+link.check,opt,res=>{
    let text='';res.on('data',x=>text+=x)
    res.on('end',()=>resolve(res.statusCode===200&&text===link.check))
    res.on('error',()=>resolve(false))
   }).on('error',()=>resolve(false))
  })
 }
 function close(){
  const prev=active;active=null
  if(!prev)return
  for(const s of io.sockets.sockets.values())if(from(s.request)===prev)s.disconnect(true)
  prev.server.close();prev.server.closeAllConnections()
 }
 app.post('/lan/:op',require('express').json(),async(q,r)=>{
  const code=q.body?.code,a=rooms.get(code),name=user(q)
  if(a?.privateLine||!cert||!local(q)||q.headers.origin!=='http://'+q.headers.host||q.headers['x-echo']!=='host'||!name||!a||(a.owner||a.people[0])!==name)return r.sendStatus(403)
  if(pending||active&&active.code!==code)return r.sendStatus(409)
  const list=adapters()
  if(active&&!list.some(n=>n.ip===active.ip))close()
  if(q.params.op==='stop')close()
  if(q.params.op==='open'&&!active){
   const nic=list.find(item=>item.ip===q.body.ip)
   if(!nic)return r.sendStatus(400)
   pending=true
   const server=https.createServer(cert,app)
   const key=()=>crypto.randomBytes(24).toString('hex')
   const link={server,secret:key(),check:key(),ip:nic.ip,code,name}
   server.on('secureConnection',socket=>{
    socket.echoLan=link
    if((ip4(socket.remoteAddress||'')&ip4(nic.mask))!==(ip4(nic.ip)&ip4(nic.mask)))socket.destroy()
   })
   io.attach(server)
   try{
    await new Promise((ok,fail)=>{
     function onError(err){
      if(err.code!=='EADDRINUSE'&&err.code!=='EACCES')return fail(err)
      server.once('error',fail);server.listen(0,nic.ip)
     }
     server.once('error',onError)
     server.once('listening',()=>{server.off('error',onError);server.off('error',fail);ok()})
     server.listen(3788,nic.ip)
    })
    link.url='https://'+nic.ip+':'+server.address().port
    active=link
    if(!await verify(link))throw Error('LAN self-check')
    server.on('error',()=>{if(active===link)close()})
   }catch{if(active===link)close();else server.close();return r.sendStatus(503)}
   finally{pending=false}
  }
  const online=active?[...io.sockets.sockets.values()].filter(s=>from(s.request)===active&&s.rooms.has(code)).length:0
  r.json({online,adapters:list.map(({name,ip})=>({name,ip})),url:active?active.url+'/enter/'+active.secret:null})
 })
 setInterval(()=>{if(active&&(!rooms.get(active.code)?.people.includes(active.name)||!adapters().some(n=>n.ip===active.ip)))close()},3000).unref()
 return {sharing:code=>pending||active?.code===code,from,match:q=>from(q)===active&&active,certificate:value=>cert=value}
}
