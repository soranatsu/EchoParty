// The directory holds only live, authenticated host sockets. No account or media storage.
const hex=/^[a-f0-9]{48}$/
const digits=/^[1-9]\d{5}$/
const reply=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','referrer-policy':'no-referrer'}})
function number(){
 const buf=new Uint32Array(1)
 crypto.getRandomValues(buf)
 return String(100000+buf[0]%900000)
}
export class Directory{
 constructor(){this.links=new Map();this.limits=new Map()}
 attach(req){
  if(req.headers.get('upgrade')?.toLowerCase()!=='websocket')return reply({},404)
  const [client,socket]=Object.values(new WebSocketPair())
  socket.accept()
  let current
  const clear=()=>{
   if(!current)return
   for(const key of [current.code,current.fixed])if(this.links.get(key)===current)this.links.delete(key)
  }
  socket.addEventListener('message',({data})=>{
   if(typeof data!=='string'||data.length>320)return
   let msg
   try{msg=JSON.parse(data)}catch{return}
   if(msg.close){clear();socket.close(1000,'Closed');return}
   if(!hex.test(msg.session)||!hex.test(msg.fixed)||msg.fixed===msg.session)return
   const prior=this.links.get(msg.fixed)
   if(prior&&prior.socket!==socket){
    if(prior.session!==msg.session&&Date.now()-prior.time<5000)return socket.close(1008,'Active')
    this.links.delete(prior.code)
    prior.socket.close(1000,'Replaced')
   }
   clear()
   let code=digits.test(msg.code)?msg.code:number()
   while(this.links.has(code))code=number()
   current={socket,code,fixed:msg.fixed,session:msg.session,time:Date.now()}
   this.links.set(code,current);this.links.set(msg.fixed,current)
   socket.send(JSON.stringify({code}))
  })
  socket.addEventListener('close',clear);socket.addEventListener('error',clear)
  return new Response(null,{status:101,webSocket:client})
 }
 async lookup(req){
  if(req.method!=='POST'||!req.headers.get('origin')||req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('x-echo')!=='join'||Number(req.headers.get('content-length')||0)>64)return reply({},403)
  const value=await req.text()
  const fixed=hex.test(value)
  if(!fixed&&!digits.test(value))return reply({},400)
  const now=Date.now()
  // Limit manual attempts in memory. No IP address is logged or stored on disk.
  const who=req.headers.get('cf-connecting-ip')||'local'
  if(!this.sweep||this.sweep<now){
   for(const [k,slot] of this.limits)if(slot.end<=now)this.limits.delete(k)
   this.sweep=now+30000
  }
  const key=(fixed?'link':'code')+who
  let slot=this.limits.get(key)
  if(!slot||slot.end<=now){
   slot={end:now+60000,n:0}
   if(this.limits.size>10000)return reply({},429)
   this.limits.set(key,slot)
  }
  if(++slot.n>(fixed?72:10))return reply({},429)
  const active=this.links.get(value)
  return active?.socket.readyState===1?reply({go:active.session}):reply({},404)
 }
}
