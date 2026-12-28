'use strict'
// The browser may see one guest pass. Owner and resumption credentials stay in this process.
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const {performance}=require('node:perf_hooks')
const {WebSocketServer,WebSocket}=require('ws')
const {readDevice,link,guestConfig}=require('./link.cjs')
const {createSeat}=require('./room-link.cjs')
const token=()=>randomBytes(32).toString('hex')
const send=(client,message)=>{if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify(message))}
const strictInt=(x,cap=86400000)=>Number.isInteger(x)&&x>=0&&x<=cap

function pack(cfg,hex){
  return 'EP3-'+Buffer.concat([Buffer.from(cfg.endpoint.split('.').map(Number)),Buffer.from(hex,'hex')]).toString('base64url')
}
function unpack(text){
  if(typeof text!=='string'||!/^EP3-[A-Za-z0-9_-]{48}$/.test(text))return null
  const b=Buffer.from(text.slice(4),'base64url'),[a,c]=b
  if([0,10,127].includes(a)||a>=224||a===169&&c===254||a===172&&c>=16&&c<=31||a===192&&c===168||a===100&&c>=64&&c<128)return null
  return {endpoint:Array.from(b.subarray(0,4)).join('.'),token:b.subarray(4).toString('hex')}
}
function allow(m,owner){
  if(!Array.isArray(m)||!strictInt(m[1],2147483647))return false
  if(['play','pause'].includes(m[0]))return m.length===2
  if(m[0]==='seek')return m.length===3&&strictInt(m[2])
  if(!owner)return false
  if(m[0]==='hall')return m.length===3&&['watch','ktv'].includes(m[2])
  if(m[0]==='lock')return m.length===3&&typeof m[2]==='boolean'
  if(m[0]==='item')return m.length===4&&typeof m[2]==='string'&&(
      (m[2]==='demo'&&m[3]===40000)||(/^[0-9a-f]{64}$/.test(m[2])&&strictInt(m[3])&&m[3]>0))
  return false
}

function serverForFiles(parent){
  const files=new Map(Object.entries({
    '/':['index.html','text/html; charset=utf-8'],'/desk.css':['desk.css','text/css; charset=utf-8'],
    '/desk.js':['desk.js','text/javascript; charset=utf-8'],'/sky.js':['sky.js','text/javascript; charset=utf-8'],
    '/icons.js':['icons.js','text/javascript; charset=utf-8'],'/logo.svg':['logo.svg','image/svg+xml'],
    '/neon.mp3':['neon.mp3','audio/mpeg']
  }).map(([key,[name,type]])=>[key,[fs.readFileSync(name==='neon.mp3'?path.join(__dirname,'../../public',name):path.join(__dirname,'ui',name)),type]]))
  return http.createServer((req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    if(!parent)res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Permissions-Policy','microphone=(), camera=(), geolocation=(), display-capture=()')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src ws://"+host+"; img-src 'self'; media-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors "+(parent||"'none'"))
    const f=files.get(req.url)
    if(req.headers.host!==host||!f||!['GET','HEAD'].includes(req.method)){res.writeHead(404);res.end();return}
    const [data,type]=f
    res.setHeader('Content-Type',type)
    if(!type.startsWith('audio/')){res.end(data);return}
    res.setHeader('Accept-Ranges','bytes')
    const unit=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
    if(unit){
      const from=Number(unit[1]),end=Math.min(data.length-1,unit[2]?Number(unit[2]):Infinity)
      if(from>end||from<0){res.writeHead(416);res.end();return}
      res.writeHead(206,{'Content-Range':'bytes '+from+'-'+end+'/'+data.length,'Content-Length':end-from+1})
      res.end(data.subarray(from,end+1))
    }else{res.setHeader('Content-Length',data.length);res.end(data)}
  })
}

function cachedBudget(){
  const root=process.env.LOCALAPPDATA
  if(!root||!path.isAbsolute(root))return []
  try{
    const file=path.join(root,'EchoParty','PrivateSyncTrial','budget.latest.json')
    const meta=fs.lstatSync(file)
    if(!meta.isFile()||meta.size>256)return []
    const {month,readAt,used}=JSON.parse(fs.readFileSync(file,'utf8'))
    const utc=v=>new Date(v).toISOString().slice(0,7).replace('-','')
    if(!Number.isSafeInteger(used)||used<0||used>2850000000||!Number.isSafeInteger(readAt)||readAt>Date.now()+120000||month!==utc(Date.now())||month!==utc(readAt))return []
    return [month,readAt,used]
  }catch{return []}
}

async function start(cfg,{autoQuit=true,connect=link,parent=null,verify}={}){
  const secret=token(),seats=new Map(),active=new Set()
  let stopped=false,published=null,host=null,ticket=null,quit=null,count=0
  const server=serverForFiles(parent)
  server.on('clientError',(_e,s)=>s.destroy())
  server.maxConnections=48
  server.requestTimeout=7000
  const wss=new WebSocketServer({noServer:true,maxPayload:512,perMessageDeflate:false})
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  const addr='127.0.0.1:'+server.address().port
  const origin='http://'+addr
  function stop(){
    if(stopped)return
    stopped=true
    published?.stop()
    clearTimeout(quit)
    for(const c of wss.clients)c.terminate()
    server.close()
    server.closeAllConnections()
  }
  function finish(){if(autoQuit&&!stopped){clearTimeout(quit);quit=setTimeout(stop,active.size?90000:2200)}}
  if(autoQuit)quit=setTimeout(stop,90000)
  server.on('upgrade',(r,s,h)=>{
    if(r.headers.host!==addr||r.headers.origin!==origin||r.url!=='/sync'||wss.clients.size>=16){s.destroy();return}
    wss.handleUpgrade(r,s,h,c=>wss.emit('connection',c))
  })
  wss.on('connection',c=>{
    let auth=false,owner=false,session=null,lastMeter=-Infinity,primary=false,pass=null,nextJoin=0
    let strikes=0,lastAt=-1,canRequest=7
    const initial=setTimeout(()=>c.terminate(),4000)
    function drop(reason){
      clearTimeout(initial)
      session?.stop(reason)
    }
    function begin(){
      if(session)return
      if(owner&&host&&host!==c){send(c,['offline','busy']);return}
      if(!owner&&!pass&&!ticket){send(c,['offline','ended']);return}
      if(owner)host=c
      strikes=0;lastAt=-1;canRequest=7
      session=createSeat({owner,invite:pass?.token||ticket,device:pass?{guest:true,serverCert:cfg.serverCert,port:cfg.port,endpoint:pass.endpoint}:cfg,connect,
        emit:m=>send(c,m[0]==='grant'?['grant',pack(cfg,m[1])]:m),attempted:()=>{count++},
        opened:invite=>{if(owner)ticket=invite},
        ended:reason=>{
          if(c===host){host=null;ticket=null;seats.clear();published?.stop()}
          session=null;pass=null;owner=primary&&!cfg.guest;send(c,['offline',reason,owner])
        }
      })
      session.start()
    }
    c.on('error',()=>c.terminate())
    c.on('close',()=>{
      drop('closed')
      active.delete(c)
      if(!active.size)finish()
    })
    c.on('message',(data,binary)=>{
      if(binary)return c.terminate()
      let m
      try{m=JSON.parse(data.toString())}catch{return c.terminate()}
      if(!Array.isArray(m))return c.terminate()
      if(!auth){
        if(m.length!==2||m[0]!=='hello'||typeof m[1]!=='string')return c.terminate()
        primary=m[1]===secret;owner=primary&&!cfg.guest
        if(!primary&&!(ticket&&seats.get(m[1])>Date.now()))return c.terminate()
        if(!primary)seats.delete(m[1])
        auth=true;active.add(c);clearTimeout(initial);clearTimeout(quit)
        send(c,['ready',owner,cfg.until,primary])
        if(!primary)begin()
        return
      }
      if(!parent&&m[0]==='redeem'&&primary&&!session&&m.length===2){
        if(Date.now()<nextJoin){send(c,['offline','limited',owner]);return}
        nextJoin=Date.now()+1250
        pass=unpack(m[1])
        if(!pass){send(c,['offline','invalid',owner]);return}
        owner=false;begin();return
      }
      if(m[0]==='meter'&&owner&&m.length===1){
        if(performance.now()-lastMeter>=1000){
          lastMeter=performance.now()
          send(c,['meter',...cachedBudget()])
        }
        return
      }
      if(m[0]==='leave'){drop('left');return}
      if(m[0]==='start'&&owner){begin();return}
      if(m[0]==='shareNumber'&&m.length===2&&typeof m[1]==='boolean'&&owner&&host===c&&ticket){
        if(!m[1]){published?.stop();return}
        if(!published&&session?.isOnline()){
          try{
            published=require('./friends.cjs').publish({cfg,invite:ticket,connect,allow,verify,
              notify:(state,n)=>send(c,['shareStatus',state,n]),
              done:state=>{published=null;send(c,['shareStatus',state])}})
          }catch{send(c,['shareStatus','failed'])}
        }
        return
      }
      if(!parent&&m[0]==='seat'&&owner&&c===host&&ticket&&session?.isOnline()){
        for(const [id,exp] of seats)if(exp<=Date.now())seats.delete(id)
        if(seats.size>=7||active.size>=8){send(c,['full']);return}
        const id=token()
        seats.set(id,Date.now()+30000)
        send(c,['seat',id])
        return
      }
      const administration=!parent&&owner&&session?.isOnline()&&m.length===1&&['grant','revoke'].includes(m[0])
      if(!session||(!ticket&&!pass)||!(administration||allow(m,owner)))return
      const now=performance.now()
      if(lastAt>=0)canRequest=Math.min(7,canRequest+(now-lastAt)/360)
      lastAt=now
      if(canRequest<1){send(c,['limited']);if(++strikes>=6)drop('limited');return}
      canRequest--;strikes=0
      session.send(m)
    })
  })
  return {url:origin+'/#'+secret,stop,reinstate:id=>published?.reinstate(id),revoke:id=>published?.revoke(id),connections:()=>count}
}
module.exports={start,allow,pack,unpack,cachedBudget}
