const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),WS=require('ws')
function configuration(){
 const env=process.env,file=path.join(env.ECHO_DATA||'data','server.json')
 const custom=env.ECHO_RELAY_URL!==undefined||env.ECHO_RELAY_KEY!==undefined
 if(custom||fs.existsSync(file)){
  const {url,key}=custom?{url:env.ECHO_RELAY_URL,key:env.ECHO_RELAY_KEY}:JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
  const target=new URL(url)
  if(target.protocol!=='https:'||![target.origin,target.origin+'/'].includes(url)||typeof key!=='string'||!/^[0-9a-f]{80}$/.test(key)||/^([0-9a-f])\1+$/.test(key))throw Error('Invalid server.json')
  return {url:target.origin,key,privateOnly:true}
 }
 try{
  const read=f=>fs.readFileSync(path.join(process.env.ECHO_DATA||'data',f),'utf8').trim()
  const url=read('relay-url'),key=read('relay-key')
  if(/^https:\/\/echoparty-room-v1\.[a-z0-9-]+\.workers\.dev$/.test(url)&&/^[0-9a-f]{80}$/.test(key))return {url,key}
 }catch{}
}
module.exports=async function open(b,port,closed){
 let config
 try{config=configuration()}catch{b.privateOnly=true;return false}
 if(!config)return false
 b.privateOnly=!!config.privateOnly
 const {url,key}=config,host=new URL(url).host
 const https=require('node:https')
 let agent=new https.Agent(b.privateOnly?{keepAlive:true}:{proxyEnv:process.env,keepAlive:true})
 let stopped=false,ws,heartbeat,retry,deadline,failures=0
 // This lightweight registration channel is independent from the media relay.
 // If registration is down, one-time invitations and in-progress audio keep working.
 let lobby,reopen,pulse,preferred=''
 function unlist(){
  clearTimeout(reopen);clearInterval(pulse)
  const old=lobby;lobby=null
  if(old?.readyState===WS.OPEN){old.send(JSON.stringify({close:true}));old.close()}
  else old?.terminate()
  b.setNumber?.('')
 }
 function register(){
  if(stopped||!b.fixed||b.privateOnly||ws?.readyState!==WS.OPEN)return Promise.resolve()
  unlist()
  return new Promise(resolve=>{
   const socket=lobby=new WS('wss://'+host+'/host/lobby',{headers:{Authorization:'Bearer '+key},agent,perMessageDeflate:false,handshakeTimeout:9500,maxPayload:1024})
   const timer=setTimeout(resolve,5200)
   const done=()=>{clearTimeout(timer);resolve()}
   let alive=true
   b.publish=()=>{
    if(lobby===socket&&socket.readyState===WS.OPEN)socket.send(JSON.stringify({session:b.secret,fixed:b.fixed,code:preferred}))
   }
   socket.on('open',()=>{
    if(socket!==lobby||stopped)return socket.close()
    b.publish()
    pulse=setInterval(()=>{if(!alive)return socket.terminate();alive=false;socket.ping()},18000)
   })
   socket.on('pong',()=>{alive=true})
   socket.on('message',raw=>{
    if(stopped||socket!==lobby)return
    let data;try{data=JSON.parse(raw.toString())}catch{return}
    if(!/^[1-9][0-9]{5}$/.test(data.code))return
    preferred=data.code;b.setNumber(preferred);done()
   })
   socket.on('error',()=>{})
   socket.on('close',()=>{
    done()
    if(socket!==lobby)return
    clearInterval(pulse);lobby=null;b.setNumber('')
    if(!stopped)reopen=setTimeout(register,2400+Math.random()*1500)
   })
  })
 }
 const debug=(...args)=>{if(process.env.LIVE_CHECK)console.log('Relay',...args)}
 const channels=new Map()
 function end(id){
  const c=channels.get(id)
  if(!c)return
  channels.delete(id);c.flow?.cancel();c.req?.destroy();c.res?.destroy();c.socket?.terminate()
 }
 function stop(){
  stopped=true;unlist()
  clearInterval(heartbeat);clearTimeout(retry)
  for(const id of channels.keys())end(id)
  if(ws?.readyState===WS.OPEN){
   ws.send(JSON.stringify({op:'shutdown'}))
   ws.close(1000,'Room closed')
   setTimeout(()=>ws.terminate(),4500).unref()
  }else ws?.terminate()
 }
 b.stopRelay=stop
 function connect(){
  return new Promise(resolve=>{
   let online=false,alive=true,pingAt=0,watchdog
   const socket=ws=new WS('wss://'+host+'/host/'+b.secret,{headers:{Authorization:'Bearer '+key},agent,perMessageDeflate:false,handshakeTimeout:deadline?8500:16500,maxPayload:8*1024*1024})
   const media=require('./relay-flow')(socket)
   const send=data=>{if(socket.readyState===WS.OPEN)socket.send(data)}
   const json=obj=>send(JSON.stringify(obj))
   function binary(id,chunk){
    const buf=Buffer.allocUnsafe(4+chunk.length)
    buf.writeUInt32BE(id,0);chunk.copy(buf,4);send(buf)
   }
   socket.on('open',()=>{
    if(socket!==ws||stopped)return socket.terminate()
    debug('online');online=true;deadline=failures=0;b.recovering=false
    if(b.url)register()
    // Use WebSocket control frames on the actual relay, not the room directory.
    const probe=()=>{
     if(stopped||socket!==ws||socket.readyState!==WS.OPEN)return
     if(!alive)return socket.terminate()
     alive=false;pingAt=performance.now();socket.ping()
     clearTimeout(watchdog)
     watchdog=setTimeout(()=>{if(!alive&&socket===ws)socket.terminate()},9000)
    }
    b.health?.({state:'online',rtt:null})
    heartbeat=setInterval(probe,15000);probe()
    resolve(true)
   })
   socket.on('pong',()=>{
    if(alive||socket!==ws||stopped)return
    alive=true;clearTimeout(watchdog)
    b.health?.({state:'online',rtt:Math.round(performance.now()-pingAt)})
   })
   socket.on('error',e=>debug('network',e.code||e.message.replace(/[\w.-]+\.workers\.dev|[a-z0-9]{22,}/gi,'[redacted]')))
   socket.on('close',()=>{
    media.close()
    clearTimeout(watchdog)
    if(socket!==ws)return resolve(false)
    clearInterval(heartbeat);unlist()
    for(const id of channels.keys())end(id)
    if(stopped||(!online&&!deadline))return resolve(false)
    if(!deadline)deadline=Date.now()+60000
    if(Date.now()>deadline){stop();closed();return}
    b.recovering=true
    const delay=Math.min(5200,450*2**Math.min(4,failures++))*(.75+.5*Math.random())
    b.health?.({state:'retry',attempt:failures})
    retry=setTimeout(()=>{if(!stopped)connect()},delay)
   })
   socket.on('message',(data,isBinary)=>{
    if(socket!==ws||stopped)return
    try{
     if(isBinary){
      const c=channels.get(data.readUInt32BE()),chunk=data.subarray(4)
      if(c?.req)c.req.write(chunk)
      else if(c?.socket?.readyState===WS.OPEN)c.socket.send(chunk)
      return
     }
     const m=JSON.parse(data),{id,op}=m
     const c=channels.get(id)
     if(c){
      if(op==='finish')c.req?.end()
      if(op==='pause')c.flow?.pause()
      if(op==='resume')c.flow?.resume()
      if(op==='text'&&c.socket?.readyState===WS.OPEN)c.socket.send(m.data)
      if(op==='end')end(id)
      return
     }
     if(!['http','ws'].includes(op)||!/^\/(?!\/)/.test(m.path)||channels.size>=96)return
     // A reconnected Worker can reuse an old channel number.
     const channel={}
     const active=()=>socket===ws&&!stopped&&channels.get(id)===channel
     const finish=()=>{if(active()){json({id,op:'end'});end(id)}}
     const headers={host,'x-forwarded-proto':'https'}
     for(const name of ['cookie','content-type','content-length','range','origin','accept'])if(m.headers?.[name])headers[name]=m.headers[name]
     if(op==='ws'){
      if(!m.path.startsWith('/socket.io/'))return
      const peer=new WS('ws://127.0.0.1:'+port+m.path,{headers:{host,origin:url,cookie:headers.cookie||''},perMessageDeflate:false,handshakeTimeout:6000})
      channel.socket=peer;channels.set(id,channel)
      peer.on('message',(buf,bin)=>{if(active())bin?binary(id,buf):json({id,op:'text',data:buf.toString()})})
      peer.on('error',finish);peer.on('close',finish)
      return
     }
     const route=m.path==='/probe/'+b.secret?'/health/'+b.check:m.path
     const req=http.request({hostname:'127.0.0.1',port,path:route,method:m.method,headers,timeout:85000},res=>{
      if(!active()){res.destroy();return}
      channel.res=res
      const values=[]
      for(const name of ['content-type','content-range','accept-ranges','set-cookie','x-frame-options','x-content-type-options','cross-origin-resource-policy']){
       const v=res.headers[name]
       if(v)for(const item of [].concat(v))values.push([name,item])
      }
      json({id,op:'reply',headers:values,status:res.statusCode})
      channel.flow=media.attach(id,res)
      res.on('error',finish);res.on('end',finish);res.on('close',finish)
     })
     channel.req=req;channels.set(id,channel)
     req.on('error',finish);req.on('timeout',finish)
    }catch{socket.terminate()}
   })
  })
 }
 try{
  let opened=await connect()
  if(!opened&&!stopped){
   await new Promise(res=>setTimeout(res,520))
   if(!stopped)opened=await connect()
  }
  if(!opened||stopped){stop();return false}
  const r=await new Promise((resolve,reject)=>{
   https.get(url+'/probe/'+b.secret,{agent,signal:AbortSignal.timeout(8500)},res=>{
    let text='';res.on('data',d=>text+=d);res.on('end',()=>resolve({status:res.statusCode,text}));res.on('error',reject)
   }).on('error',reject)
  })
  if(r.status===200&&r.text===b.check&&!stopped){b.url=b.privateOnly?url:'https://echoparty.pages.dev';b.provider=b.privateOnly?'Personal Relay':'Cloudflare Relay';await register();return !stopped}
  debug('probe',r.status,r.text.length,/^[a-f0-9]+$/.test(r.text),stopped)
 }catch(e){debug('probe failed',e.cause?.code||e.name)}
 stop();return false
}
