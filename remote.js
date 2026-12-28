const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),{spawn}=require('node:child_process')
const testing=process.env.TESTING==='1'&&!process.env.LIVE_CHECK
module.exports=function remote(app,io,rooms,user,port,sessions,entrance){
 const gate=http.createServer(app)
 let active=null,gatePort=-1
 const external=q=>q.socket.localPort===gatePort||!!lan.from(q)
 const local=q=>q.socket.localPort===port()&&['127.0.0.1:'+port(),'localhost:'+port()].includes(q.headers.host)
 const lan=require('./lan')({app,io,rooms,user,local})
 const connection=q=>lan.from(q)?lan.match(q):active
 const permitted=q=>!external(q)||!!(connection(q)&&q.headers.cookie?.split(/;\s*/).includes('access='+connection(q).secret))
 function close(){
 let prev=active;active=null
 if(!prev)return
 prev.health?.(null);prev.setNumber?.('');clearTimeout(prev.timer)
 for(const s of io.sockets.sockets.values())if(external(s.request)&&!lan.from(s.request))s.disconnect(true)
 prev.stopRelay?.();prev.child?.kill()
 prev.done?.(false)
 }
 const views=guestViews()
 function install(){
 app.use(require('compression')())
 app.use((q,r,next)=>{
 if(!external(q))return next()
 r.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'})
 const link=connection(q)
 if(!link)return r.sendStatus(410)
 if(q.path==='/health/'+link.check)return r.send(link.check)
 if(q.path==='/enter/'+link.secret){
 if(process.env.LIVE_CHECK){const start=Date.now();r.on('finish',()=>console.log('entry response',r.statusCode,Date.now()-start))}
 r.cookie('access',link.secret,{secure:!testing,httpOnly:true,sameSite:'lax',maxAge:21600000})
 let id=crypto.randomBytes(16).toString('hex')
 const uid=crypto.randomBytes(4).toString('hex'),name='Echo·'+uid
 sessions.set(id,{user:name,expires:Date.now()+21600000})
 r.cookie('ep',id,{secure:!testing,httpOnly:true,sameSite:'lax',maxAge:21600000})
 const mode=rooms.get(link.code)?.mode==='watch'?'watch':'ktv'
 return sendGuest(q,r,views,mode,{uid,code:link.code})
 }
 if(!permitted(q))return r.sendStatus(403)
 if(q.path.startsWith('/remote'))return r.sendStatus(403)
 next()
 })
 app.get(['/hall-ktv','/hall-watch'],(q,r)=>{
  if(!user(q))return r.sendStatus(401)
  r.set({'Cache-Control':'no-store','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"frame-ancestors 'self'"})
  sendGuest(q,r,views,q.path==='/hall-watch'?'watch':'ktv')
 })
 app.post('/remote/:op',require('express').json(),async(q,r)=>{
 let code=q.body?.code,a=rooms.get(code),name=user(q)
 if(a?.privateLine||!local(q)||q.headers.origin!=='http://'+q.headers.host||!name||!a||(a.owner||a.people[0])!==name||q.headers['x-echo']!=='host')return r.sendStatus(403)
 if(active&&active.code!==code)return r.sendStatus(409)
 if(q.params.op==='open'&&active?.pending&&!active.url)await active.pending.catch(()=>{})
 if(q.params.op==='stop'){close();return r.json({})}
 if(q.params.op==='open'&&!active){
 let b={secret:crypto.randomBytes(24).toString('hex'),check:crypto.randomBytes(16).toString('hex'),code,name}
 b.setNumber=value=>{
  if(value&&active!==b)return
  if(a.number===value)return
  a.number=value
  io.to(code).emit('roomNumber',value)
 }
 b.health=value=>{
  if(value&&active!==b)return
  for(const peer of io.sockets.sockets.values()){
   if(peer.rooms.has(code)&&local(peer.request)&&user(peer.request)===name)peer.emit('relayHealth',value)
  }
 }
 b.fixed=entrance(name)
 active=b
 try{b.pending=start(b);if(!await b.pending){if(active===b)close();return r.sendStatus(b.privateOnly?502:503)}}catch{if(active===b)close();return r.sendStatus(503)}
 }
 if(q.params.op==='rotate'){
  if(active?.name!==name||!active?.publish)return r.sendStatus(409)
  active.fixed=entrance(name,true);active.publish()
 }
 const listed=active?.url&&active.name===name&&a.number&&active.publish
 r.json({number:listed?a.number:null,website:listed?active.url+'/':null,fixed:listed?active.url+'/join#'+active.fixed:null,url:active?.url?active.url+'/enter/'+active.secret:null,provider:active?.provider||'',recovering:!!active?.recovering,pending:!!active&&!active.url})
 })
 }
 async function start(b){
 if(gatePort===-1){
 io.attach(gate)
 await new Promise((resolve,reject)=>{gate.once('error',reject);gate.listen(0,'127.0.0.1',resolve)})
 gatePort=gate.address().port
 }
 if(active!==b)return false
 let origin='http://127.0.0.1:'+gatePort
 if(testing){b.url=origin;return true}
 if(!process.env.TEST_SECONDARY){
  if(await require('./relay-host')(b,gatePort,()=>{if(active===b)close()}))return true
  if(b.privateOnly||active!==b||process.env.ONLY_RELAY)return false
 }
 const mac=process.platform==='darwin'
 const path=__dirname+(mac?'/bin/cloudflared':'/bin/cloudflared.exe')
 const sha=crypto.createHash('sha256')
 for await(let buf of fs.createReadStream(path))sha.update(buf)
 const expected=mac?fs.readFileSync(path+'.sha256','utf8').trim():'6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
 if(sha.digest('hex')!==expected||active!==b)return false
 if(!(process.env.LIVE_CHECK&&process.env.TEST_SECONDARY)&&await attempt(b,path,['tunnel','--no-autoupdate','--protocol','http2','--url',origin]))return true
 if(mac||active!==b)return false
 return attempt(b,process.env.SystemRoot+'/System32/OpenSSH/ssh.exe',['-F','none','-T','-o','BatchMode=yes','-o','IdentityAgent=none','-o','PubkeyAuthentication=no','-o','ExitOnForwardFailure=yes','-o','StrictHostKeyChecking=accept-new','-o','UserKnownHostsFile=data/party-known-hosts','-o','ConnectTimeout=10','-o','ServerAliveInterval=20','-R','80:127.0.0.1:'+gatePort,'nokey@localhost.run'])
 }
 function attempt(b,path,args){
 return new Promise(resolve=>{
 b.done=resolve
 const child=b.child=spawn(path,args,{windowsHide:true,stdio:['ignore','pipe','pipe']})
 const fail=()=>{if(b.child!==child)return
 clearTimeout(b.timer);b.child=null;child.kill();if(b.url&&active===b)close();resolve(false)}
 b.timer=setTimeout(fail,22000)
 let logs='',probing=false
 async function read(chunk){
 if(String(chunk).includes('status 429')){if(process.env.LIVE_CHECK)console.log('Cloudflare 429');fail();return}
 logs=logs.slice(-2000)+String(chunk)
 let url=logs.match(/https:\/\/(?:[a-zA-Z0-9-]+\.)+(?:trycloudflare\.com|lhr\.life|lhr\.rocks)\b/)?.[0]
 if(!url||probing)return
 probing=true
 while(active===b&&b.child===child){
 try{
 let res=await fetch(url+'/health/'+b.check,{redirect:'error',signal:AbortSignal.timeout(8000)})
  let txt=await res.text()
 if(process.env.LIVE_CHECK)console.log('probe',res.status,txt.length,txt.match(/<title>(.{1,80})<\/title>/i)?.[1]?.replace(/[\w-]+\./g,'*.'))
 if(res.ok&&txt===b.check&&active===b&&b.child===child){clearTimeout(b.timer);b.url=url;resolve(true);return}
 }catch(e){if(process.env.LIVE_CHECK)console.log(e.cause?.code||e.name)}
 await new Promise(r=>setTimeout(r,1200))
 }
 }
 child.stdout.on('data',read);child.stderr.on('data',read)
 child.on('error',fail);child.on('exit',fail)
 })
 }
 setInterval(()=>{if(active&&!rooms.get(active.code)?.people.includes(active.name))close()},3000).unref()
 process.on('exit',()=>{active?.stopRelay?.();active?.child?.kill()})
 process.once('SIGINT',()=>{close();process.exit()})
 return {sharing:code=>active?.code===code||lan.sharing(code),install,permitted,external,local,lan:q=>!!lan.from(q),room:q=>connection(q)?.code,certificate:lan.certificate}
}

// Pages and the desktop share only the immutable interface. A relay without the
// exact same view fingerprint still gets a normal, self-contained HTML response.
function guestViews(){
 const read=file=>fs.readFileSync(require('node:path').join(__dirname,file),'utf8').replace(/\r\n/g,'\n')
 const bundle=file=>read('public/'+file).replaceAll('logo.svg','data:image/svg+xml;base64,'+Buffer.from(read('public/logo.svg')).toString('base64'))
 .replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,file)=>'<style>'+read('public/'+file)+'</style>')
 .replace(/<script src="([^"]+)"><\/script>/g,(_,file)=>{
  const path=file.startsWith('/socket.io/')?'node_modules/socket.io/client-dist/socket.io.min.js':'public/'+file
  return '<script>'+read(path).replace(/<\/script/gi,'<\\/script')+'\n</script>'
 })
 const views={}
 for(const [mode,file] of [['ktv','index.html'],['watch','watch.html']]){
  const html=bundle(file).replace('<head>',()=>'<head><base href="/"><!--echo-guest--><script>if(window.welcome)window.welcome.guide='+read('public/guide.json')+'</script>')
  const hash=crypto.createHash('sha256').update(html).digest('hex')
  views[mode]={html,hash,mime:'application/vnd.echoparty.view1-'+hash+'+json'}
 }
 return views
}

// Also embedded in the Pages worker by web-build. Never consume scripts from
// the relay or interpolate arbitrary guest text into the cached interface.
function renderGuest(html,mode,guest){
 let boot=''
 if(guest){
  const {code,uid}=guest
  if(!['ktv','watch'].includes(mode)||typeof code!=='string'||!/^[0-9a-f]{16}$/.test(code)||typeof uid!=='string'||!/^[0-9a-f]{8}$/.test(uid))throw Error('Invalid guest entry')
  boot='<script>sessionStorage.share=location.origin+location.pathname;history.replaceState(null,"","/'+(mode==='watch'?'watch.html':'index.html')+'#'+code+'");window.welcome={name:"Echo·'+uid+'",external:true,lan:[]}</script>'
 }
 return html.replace('<!--echo-guest-->',()=>boot)
}
function sendGuest(q,r,views,mode,guest){
 const {html,mime}=views[mode]
 if(q.method==='GET'&&q.headers.accept?.split(',').some(v=>v.trim()===mime)){
  return r.type(mime).send(JSON.stringify({mode,guest}))
 }
 return r.type('html').send(renderGuest(html,mode,guest))
}
module.exports.guestViews=guestViews
module.exports.renderGuest=renderGuest
