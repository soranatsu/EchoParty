 // The local host is also the authority after inviting. No media, lyrics or
 // playlist need to be stored in Durable Object storage to survive hibernation.
 function personal(){
  const id=()=>crypto.randomUUID().replaceAll('-','')
  const name='Echo·'+id().slice(0,8)
  class PersonalStage{
   clients=new Map()
   saved={}
   a={code:'local',number:'',owner:name,mode:'ktv',start:0,offset:0,revision:0,mixEpoch:0,choir:[],mics:[],queue:[],recent:[],upNext:[],available:true,queueVersion:2}
   compact(){return !!ticket}
   all(...args){
    if(args[0]==='state'||args[0]==='transport')args[1].frame=this.frame=(this.frame||0)+1
    if((args[0]==='state'||args[0]==='transport')&&number){
     const active=[...this.a.choir]
     if(this.a.mode==='ktv'&&this.a.queue[0])active.push(this.a.queue[0].by)
     const list=JSON.stringify(active)
     if(this.lastSocket!==ws||this.singerList!==list){
      relay('singers',active)
      this.singerList=list;this.lastSocket=ws
     }
    }
    local(...args)
    if(this.clients.size>1)relay('deliver','*',...args)
   }
   /* STAGE_METHODS */
  }
  const room=new PersonalStage()
  const local=(...args)=>{const copy=structuredClone(args);queueMicrotask(()=>receive(copy))}
  const relay=(...args)=>{if(number&&ws?.readyState===1)ws.send(JSON.stringify(args,codec))}
  room.clients.set(name,{send:local})
  const drop=n=>{
   if(n===name||!room.clients.delete(n))return
   const a=room.a
   a.choir=a.choir.filter(x=>x!==n);a.mics=a.mics.filter(m=>m[0]!==n)
   a.queue=a.queue.filter(x=>x.by!==n||!x.loading&&!x.file)
  }
  const addPeer=n=>room.clients.set(n,{send:(...args)=>relay('deliver',n,...args)})
  const held=new Set()
  const refresh=()=>{room.a.reconnecting=[...held];room.sync()}
  hostEnded=()=>{
   number=room.a.code=room.a.number=''
   room.a.code='local';held.clear()
   for(const n of room.clients.keys())drop(n)
   refresh();fire('bridgeClosed');hall.shared.time?.start()
  }
  hostFrame=message=>{
   const [op,n,...rest]=message
   if(op==='restored'){
    const [active,reserved]=rest
    held.clear()
    for(const key of reserved)held.add(key)
    for(const key of room.clients.keys())if(!active.includes(key)&&!held.has(key))drop(key)
    for(const key of active)addPeer(key)
    refresh();return
   }
   if(op==='peerIn'){addPeer(n);if(held.delete(n))refresh();return}
   if(op==='peerHold'){held.add(n);refresh();return}
   if(op==='peerOut'){held.delete(n);drop(n);refresh();return}
   if(op==='command'){
    const [action,k,args]=rest
    if(room.clients.has(n)&&n!==name)room.event(n,action,args,(...v)=>k&&relay('deliver',n,'ack',k,...v))
    return
   }
   receive(message)
  }
  let opening
  promote=()=>number?Promise.resolve(number):opening??=connect().finally(()=>{opening=null})
  async function connect(){
   for(let i=0;i<4;i++){
    const code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000)
    const result=await new Promise((resolve,reject)=>{
     const socket=new WebSocket('wss://'+location.host+'/web-bridge/'+code+'?create=1&v=2&name='+encodeURIComponent(name))
     const timer=setTimeout(()=>{socket.onmessage=null;socket.close();reject(Error('timeout'))},10000)
     socket.onclose=e=>{
      clearTimeout(timer)
      if(e.code===4001)resolve(null);else reject(Error('offline'))
     }
     socket.onmessage=e=>{
      try{
       const [op,n,key]=JSON.parse(e.data)
       if(op!=='hosted'||n!==code)return
       clearTimeout(timer);ticket=key||'';number=room.a.code=room.a.number=code
       bindSocket(socket);room.sync();resolve(code);hall.shared.time?.start()
      }catch{}
     }
    }).catch(async error=>{
     if(i>=2)throw error
     await new Promise(done=>setTimeout(done,500*(i+1)))
     return null
    })
    if(result)return result
   }
   throw Error('busy')
  }
  dispatch=(op,k,args)=>{
   if(['voice','opus','screenVoice','signal','linkStats','bridgePing'].includes(op)){
    if(['opus','screenVoice','voice'].includes(op)&&ws?.bufferedAmount>=12000)return
    if(room.clients.size>1||op==='bridgePing')relay(op,k,...args)
    return
   }
   try{room.event(name,op,structuredClone(args),(...v)=>k&&local('ack',k,...v))}catch{if(k)local('ack',k,false)}
  }
  receive(['hello',name,'',true])
  api.on('bridgeClosed',()=>{if(typeof toast==='function')toast('联机已断开，保留本机播放。点邀请朋友可重新开房。')})
 }
