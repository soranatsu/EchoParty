const {forwardVoice,incomingEvents}=require('./relay-flow')
const express=require('express'),fs=require('fs'),crypto=require('crypto'),os=require('os'),app=express(),{DatabaseSync}=require('node:sqlite')
process.chdir(__dirname)
const dataDir=process.env.ECHO_DATA||'data',audioDir=require('node:path').join(dataDir,'media-v2')
fs.mkdirSync(audioDir,{recursive:true})
const db=new DatabaseSync(process.env.TESTING?':memory:':require('node:path').join(dataDir,'party.db')),key=()=>crypto.randomBytes(16).toString('hex'),cut=(s,n=60)=>String(s??'').trim().slice(0,n)
db.exec('CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,hash TEXT);CREATE TABLE IF NOT EXISTS records(name TEXT,at INTEGER,info TEXT)')
db.exec('CREATE TABLE IF NOT EXISTS local_guests(token TEXT PRIMARY KEY, user TEXT, expires INTEGER)')
db.prepare('DELETE FROM local_guests WHERE expires<=?').run(Date.now())
// Private account settings are fetched separately and never included in room snapshots.
db.exec('CREATE TABLE IF NOT EXISTS cloud_profiles(name TEXT PRIMARY KEY,uid TEXT NOT NULL,expires INTEGER)')
db.prepare('DELETE FROM cloud_profiles WHERE expires<=?').run(Date.now())
const digest=id=>crypto.createHash('sha256').update(id).digest('hex')
// Retire only generated media copies associated with finished KTV videos.
const retiredVideo=new Set()
function retireVideo(song){
 if(!song||!(song.biliAudio||song.video||song.mv||song.biliMV))return
 for(const id of [song.file,song.back,song.mv]){
  const f=tracks.get(id)
  if(f&&/^[a-f0-9]{32}$/.test(id)&&(id===song.mv||f.bv||f.stamp||f.mimetype?.startsWith('video/')))retiredVideo.add(id)
 }
}
if(!process.env.TESTING)process.on('exit',()=>{
 const path=require('node:path'),root=path.resolve(audioDir)
 for(const id of retiredVideo){
  const f=tracks.get(id)
  if(!f||path.resolve(f.path)!==path.join(root,id))continue
  try{if(fs.lstatSync(f.path).isFile())fs.unlinkSync(f.path)}catch{}
 }
})
const leaving=new Map,sessions=new Map,rooms=new Map,tracks=new Map,ips=Object.values(os.networkInterfaces()).flat().filter(x=>x.family==='IPv4'&&!x.internal).map(x=>x.address)
let port=Number(process.env.PORT||3786),tls=Number(process.env.TLS_PORT||3787)
// HD diagnostics share the Bilibili WebView profile, never the desktop room cookie.
const cookieName=process.env.TESTING&&process.env.ECHO_HD_CHECK?'ep_hd_test':'ep'
const sessionCookie=new RegExp('(?:^|; )'+cookieName+'=([a-f0-9]{32})(?:;|$)')
const user=req=>{let session=sessions.get(req.headers.cookie?.match(sessionCookie)?.[1]);return session?.expires>Date.now()?session.user:null}
const io=new(require('socket.io').Server)({maxHttpBufferSize:600000,allowRequest:(q,cb)=>{try{cb(null,remote.permitted(q)&&(!q.headers.origin||new URL(q.headers.origin).host===q.headers.host))}catch{cb(null,false)}}})
db.exec('CREATE TABLE IF NOT EXISTS room_links (owner TEXT PRIMARY KEY, address TEXT NOT NULL)')
function entrance(name,renew=false){
 const saved=db.prepare('SELECT address FROM room_links WHERE owner=?').get(name)
 if(!renew&&saved)return saved.address
 const value=crypto.randomBytes(24).toString('hex')
 db.prepare('INSERT OR REPLACE INTO room_links VALUES(?,?)').run(name,value)
 return value
}
const remote=require('./remote')(app,io,rooms,user,()=>port,sessions,entrance);remote.install()
app.disable('x-powered-by')
app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'});if(req.method==='POST'&&req.headers['sec-fetch-site']==='cross-site')return res.sendStatus(403);next()})
app.use(express.static('public'),express.json())
app.use('/model',express.static('node_modules/@spotify/basic-pitch/model'))
app.get('/stretch.js',(q,r)=>r.sendFile(__dirname+'/node_modules/signalsmith-stretch/SignalsmithStretch.js'))
app.get('/icons.js',(q,r)=>r.sendFile(__dirname+'/node_modules/lucide/dist/umd/lucide.min.js'))
const limit=require('express-rate-limit').rateLimit
const members=new Map
const privateRooms=app.locals.privateRooms=process.env.ECHO_HOST_GUARD?
 require('./desktop/sync/line.cjs').install({app,db,user,remote,rooms,tracks,io,sync,members,guard:process.env.ECHO_HOST_GUARD}):null
const hostRights=process.platform==='win32'&&process.env.ECHO_HOST_GUARD?
 require('./desktop/sync/access.cjs').install({app,user,db,remote,guard:process.env.ECHO_HOST_GUARD}):null
delete process.env.ECHO_HOST_GUARD
app.post('/auth',limit({windowMs:60000,limit:30}),async(q,r)=>{
 let {name,pass,mode}=q.body||{};name=cut(name,18)
 if(remote.external(q)&&mode!=='guest')return r.sendStatus(403)
 if(mode==='guest')name=(name||'Echo')+'·'+key().slice(0,8)
 else{
 if(!/^[\p{L}\p{N}_ -]{1,18}$/u.test(name)||typeof pass!=='string'||pass.length<8||pass.length>128)return r.sendStatus(400)
 let row=db.prepare('SELECT * FROM users WHERE name=?').get(name),salt=row?.salt||key(),hash=(await require('util').promisify(crypto.scrypt)(pass,salt,64)).toString('hex')
 if(mode==='register'){if(!db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?)').run(name,salt,hash).changes)return r.sendStatus(409);hostRights?.registered(name)}
 else if(row?.hash!==hash)return r.sendStatus(401)
 }
 let id=key(),remember=remote.local(q),maxAge=remember?2592000000:604800000
 let expires=Date.now()+maxAge
 if(remember){
  // This table also holds local registered sessions. Store only a digest of
  // the opaque cookie. Do not persist invitations or browser guests.
  const previous=q.headers.cookie?.match(sessionCookie)?.[1]
  if(previous){sessions.delete(previous);db.prepare('DELETE FROM local_guests WHERE token=?').run(digest(previous))}
  db.prepare('INSERT INTO local_guests VALUES(?,?,?)').run(digest(id),name,expires)
 }
 hostRights?.changed()
 sessions.set(id,{user:name,expires})
 r.cookie(cookieName,id,{httpOnly:true,sameSite:'lax',maxAge,secure:remote.external(q)&&(!process.env.TESTING||!!process.env.LIVE_CHECK)||q.secure||q.headers['x-forwarded-proto']==='https'}).json({name})
})
app.post('/logout',(q,r)=>{let id=q.headers.cookie?.match(sessionCookie)?.[1];if(id){sessions.delete(id);db.prepare('DELETE FROM local_guests WHERE token=?').run(digest(id))}hostRights?.changed();r.clearCookie(cookieName).end()})
app.get('/.well-known/echoparty',(q,r)=>remote.local(q)?r.json({app:'EchoParty',api:11,http:port,tls,bind:bindAddress}):r.sendStatus(404))
app.get('/me',(q,r,next)=>{
 let id=q.headers.cookie?.match(sessionCookie)?.[1]
 if(remote.local(q)&&id&&!user(q)){
 let profile=db.prepare('SELECT user,expires FROM local_guests WHERE token=? AND expires>?').get(digest(id),Date.now())
 if(profile)sessions.set(id,profile)
 }
 next()
},(q,r)=>r.json({host:remote.local(q),external:remote.external(q),name:user(q),lan:process.env.BIND&&process.env.BIND!=='127.0.0.1'&&['localhost','127.0.0.1'].includes(q.hostname)?ips.filter(i=>process.env.BIND==='0.0.0.0'||process.env.BIND===i).map(i=>'https://'+i+':'+tls):[]}))
require('./desktop/updates')(app,remote)
app.use((q,r,n)=>user(q)?n():r.sendStatus(401))
require('./desktop/video-cache')(app,remote,user,dataDir)
require('./desktop/band')(app,remote,user)
app.post('/cloud-profile',limit({windowMs:60000,limit:60}),(q,r)=>{
 r.set('Cache-Control','private, no-store')
 const name=user(q),guest=name.includes('·')
 if(!q.is('application/json')||q.body?.account!==name)return r.sendStatus(403)
 const session=sessions.get(q.headers.cookie?.match(sessionCookie)?.[1])
 const transient=guest&&!remote.local(q)
 if(Object.hasOwn(q.body,'uid')){
  const uid=q.body.uid
  if(uid!==null&&(typeof uid!=='string'||!/^\d{1,15}$/.test(uid)||!Number(uid)))return r.sendStatus(400)
  if(transient)session.cloudUid=uid
  else if(uid===null)db.prepare('DELETE FROM cloud_profiles WHERE name=?').run(name)
  else db.prepare('INSERT OR REPLACE INTO cloud_profiles VALUES(?,?,?)').run(name,uid,guest?session.expires:null)
 }
 const uid=transient?session.cloudUid:db.prepare('SELECT uid FROM cloud_profiles WHERE name=? AND (expires IS NULL OR expires>?)').get(name,Date.now())?.uid
 r.json({uid:uid||null,transient})
})
app.get('/history',(q,r)=>r.json(db.prepare('SELECT at,info FROM records WHERE name=? ORDER BY at DESC LIMIT 100').all(user(q)).map(a=>({...JSON.parse(a.info),at:a.at}))))
app.get('/qr',async(q,r)=>r.type('png').send(await require('qrcode').toBuffer(cut(q.query.url,500))))
const get=async url=>(await fetch(url,{signal:AbortSignal.timeout(6500)})).json(),net='https://music.163.com/api/'
function artUrl(value){
 const src=String(value||'').replace(/^http:\/\//,'https://')
 return src.length<=380&&/^https:\/\/(?:p\d+\.music\.126\.net|i\d+\.hdslb\.com\/bfs)\/[a-zA-Z0-9_./-]+$/i.test(src)?src:''
}
require('./bili-audio')({app,user,rooms,tracks,dir:process.env.TESTING?os.tmpdir():audioDir,key,limit})
app.get('/cloud-lists/:kind/:id',limit({windowMs:60000,limit:40}),async(q,r)=>{
 const {kind,id}=q.params,offset=Number(q.query.offset||0)
 if(!/^\d{1,15}$/.test(id)||!['user','list'].includes(kind)||!Number.isInteger(offset)||offset<0||offset>20000)return r.sendStatus(400)
 r.set('Cache-Control','private, no-store')
 try{
  if(kind==='user'){
   const d=await get(net+'user/playlist/?uid='+id+'&limit=50&offset='+offset)
   if(d.code!==200||!Array.isArray(d.playlist))throw Error()
   const items=d.playlist.filter(x=>!x.privacy).map(x=>({title:cut(x.name,100),id:x.id,pic:artUrl(x.coverImgUrl),count:x.trackCount}))
   return r.json({items,more:!!d.more&&d.playlist.length>0,next:offset+d.playlist.length})
  }
  const d=(await get(net+'v6/playlist/detail?id='+id+'&n=50').catch(()=>({}))).playlist||(await get(net+'playlist/detail?id='+id)).result
  if(!d||d.privacy||!Array.isArray(d.tracks))throw Error()
  const ids=(d.trackIds||d.tracks).map(x=>x.id).filter(n=>Number.isSafeInteger(n)&&n>0).slice(0,20000)
  const page=ids.slice(offset,offset+50),byId=new Map(d.tracks.filter(Boolean).map(x=>[x.id,x]))
  const missing=page.filter(n=>!byId.has(n))
  if(missing.length){
   const details=await get(net+'song/detail?ids=['+missing.join(',')+']').catch(()=>({}))
   for(const song of details.songs||[])if(song)byId.set(song.id,song)
  }
  const items=page.map(n=>byId.get(n)).filter(Boolean).map(x=>({id:x.id,title:cut(x.name,120),artist:cut((x.artists||x.ar||[]).map(a=>a.name).join(' / '),100),duration:(x.duration||x.dt||0)/1000,mvid:x.mvid||x.mv||0,pic:artUrl((x.album||x.al)?.picUrl)}))
  r.json({title:cut(d.name,100),items,total:d.trackCount||ids.length,more:offset+50<ids.length,next:offset+50})
 }catch{r.status(404).json({items:[]})}
})
app.get('/find',limit({windowMs:60000,limit:50}),async(q,r)=>{
 let s=cut(q.query.q,140),bv=s.match(/BV[\da-zA-Z]{10}/)?.[0],id=s.match(/(?:id=|^)(\d{3,15})/)?.[1]
 try{
 if(bv){let d=(await get('https://api.bilibili.com/x/web-interface/view?bvid='+bv)).data;return r.json([{title:d?.title||bv,artist:d?.owner?.name||'Bilibili',bv,duration:d?.duration||0}])}
 let d=id?await get(net+'song/detail?ids=['+id+']'):(await get(net+'search/get?s='+encodeURIComponent(s)+'&type='+(q.query.lyric==='1'?1006:1)+'&limit=12')).result
 r.json((d?.songs||[]).map(a=>({title:a.name,artist:a.artists.map(b=>b.name).join(' / '),duration:a.duration/1000,mvid:a.mvid||a.mv||0,id:a.id,pic:artUrl(a.album?.picUrl)})))
 }catch{r.json(bv?[{bv,title:bv,artist:'Bilibili'}]:[])}
})
app.get('/videos',limit({windowMs:60000,limit:50}),async(q,r)=>{
 let term=cut(q.query.q,90)
 try{
 const response=await get('https://api.bilibili.com/x/web-interface/search/all/v2?keyword='+encodeURIComponent(term+' MV'))
 const items=response.data.result.find(x=>x.result_type==='video').data
 const fmt=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const title=fmt(cut(q.query.title)),artist=fmt(cut(q.query.artist))
 r.json(items.filter(d=>/^BV[\da-zA-Z]{10}$/.test(d.bvid)).map(d=>{
 const text=d.title.replace(/<[^>]+>/g,''),duration=String(d.duration).split(':').reduce((n,x)=>n*60+Number(x),0)
 const rank=5*Number(fmt(text).includes(title))+3*Number(fmt(text).includes(artist))+2*Number(/\bMV\b|官方|音乐录像/i.test(text))+2*Number(Math.abs(duration-Number(q.query.duration))<=5)-3*Number(/翻唱|混剪|reaction/i.test(text))
 return {...require('./watch-catalog').entry(d),title:text,bv:d.bvid,duration,artist:d.author,rank}
 }).sort((a,b)=>b.rank-a.rank).slice(0,6))
 }catch{r.json([])}
})
app.get('/bili-short/:slug',limit({windowMs:60000,limit:24}),async(q,r)=>{
 const slug=q.params.slug
 if(!/^[a-zA-Z0-9]{3,25}$/.test(slug))return r.sendStatus(400)
 try{
 const res=await fetch('https://b23.tv/'+slug,{redirect:'manual',signal:AbortSignal.timeout(5000)})
 const link=new URL(res.headers.get('location'))
 if(link.hostname==='bilibili.com'||link.hostname.endsWith('.bilibili.com'))return r.json({url:link.pathname+link.search})
 }catch{}
 r.sendStatus(404)
})
require('./watch-catalog').install({app,get,cut,limit})
app.get('/lyrics/:id',async(q,r)=>{try{if(/^\d+$/.test(q.params.id)){
 const lyrics=await get(net+'song/lyric?lv=1&rv=1&id='+q.params.id)
 const lrc=lyrics.lrc?.lyric||''
 if(q.query.reading)return r.json({lrc,reading:lyrics.romalrc?.lyric||''})
 return r.type('text/plain').send(lrc)
 }}catch{}r.end()})
app.get('/net-mv/:id',limit({windowMs:60000,limit:40}),async(q,r)=>{
 if(!/^\d{1,14}$/.test(q.params.id))return r.sendStatus(400)
 r.set('Cache-Control','no-store')
 try{r.json(await netVideo(q.params.id,get))}catch{r.sendStatus(503)}
})
async function netVideo(id,get){
 const root='https://music.163.com/api/'
 const [meta,media]=await Promise.all([get(root+'mv/detail?id='+id+'&type=mp4'),get(root+'song/enhance/play/mv/url?id='+id+'&r=1080')])
 if(!media.data?.url||String(meta.data?.id)!==id||String(media.data.id)!==id)return {}
 const u=new URL(media.data.url)
 if(!['http:','https:'].includes(u.protocol)||u.port||u.username||u.password||!/\.(?:vod\.126\.net|music\.126\.net)$/.test(u.hostname))return {}
 u.protocol='https:'
 return {url:u.href,title:meta.data.name,duration:meta.data.duration/1000,quality:media.data.r,size:media.data.size}
}
app.get('/music/:id',async(q,r)=>{
 if(!/^\d+$/.test(q.params.id))return r.sendStatus(400)
 try{let a=await fetch('https://music.163.com/song/media/outer/url?id='+q.params.id+'.mp3',{headers:q.headers.range?{range:q.headers.range}:{},signal:AbortSignal.timeout(90000)})
 if(!a.headers.get('content-type')?.startsWith('audio/'))return r.sendStatus(404)
 for(let h of ['content-type','content-length','content-range','accept-ranges'])if(a.headers.has(h))r.set(h,a.headers.get(h))
 r.status(a.status);require('stream').Readable.fromWeb(a.body).on('error',()=>r.end()).pipe(r)
 }catch{r.sendStatus(502)}
})
const upload=require('multer')({dest:process.env.TESTING?os.tmpdir():audioDir,limits:{fileSize:300000000,files:1,fields:0}})
app.post('/audio',limit({windowMs:60000,limit:30}), (q,r,n)=>{if(![...rooms.values()].some(a=>a.people.includes(user(q)))||tracks.size>=60||[...tracks.values()].reduce((n,x)=>n+(x.size||0),0)>3000000000)return r.sendStatus(403);n()},upload.single('file'),(q,r)=>{
 let f=q.file;if(!f)return r.sendStatus(400)
 if(!/^video\/(mp4|webm)$/.test(f.mimetype)&&!/^audio\/(mpeg|wav|x-wav|ogg|mp4|x-m4a|flac|webm|aac)$/.test(f.mimetype)){fs.unlinkSync(f.path);return r.sendStatus(415)}
 if(process.env.TESTING)process.once('exit',()=>{if(fs.existsSync(f.path))fs.unlinkSync(f.path)})
 tracks.set(f.filename,{...f,user:user(q),at:Date.now()});r.json({file:f.filename})
})
app.get('/audio/:file',(q,r)=>{let f=tracks.get(q.params.file);if(!f?.user||!(f.user===user(q)||[...rooms.values()].some(a=>a.people.includes(user(q))&&a.queue.some(t=>usesMedia(t,q.params.file)))))return r.sendStatus(404);r.type(f.mimetype).sendFile(require('path').resolve(f.path))})
const hasSeparator=require('./desktop/separate')({app,io,rooms,tracks,user,remote,audioDir:process.env.TESTING?os.tmpdir():audioDir,key})
app.use((e,q,r,n)=>r.sendStatus(400))

const position=a=>a.offset+(a.start?(Date.now()-a.start)/1000:0)

// Retain complete song data only in the room. Sync lightweight grey rows.
const sung=new WeakMap()
const usesMedia=(song,id)=>song.file===id||song.mv===id||song.back===id
function rememberSong(room,song){
 const previous=sung.get(room)||[]
 const match=x=>x.demo===song.demo&&x.file===song.file&&x.mv===song.mv&&x.bv===song.bv&&x.id===song.id&&x.biliMV===song.biliMV&&x.title===song.title
 const recent=[song,...previous.filter(x=>!match(x))].slice(0,30)
 sung.set(room,recent)
 room.recent=recent.map(({uid,title,artist,duration,by,demo,bv,biliMV,biliAudio,id,file,mv,video,fromNet})=>
  ({uid,title,artist,duration,by,demo,bv,biliMV,biliAudio,id,file:!!file,mv:!!mv,video,fromNet}))
}
// All listeners must support Opus before any speaker switches. A legacy guest restores PCM.
function updateVoiceCodec(a){
 const active=a.people.map(n=>members.get(a.code+n)?.s).filter(Boolean)
 const enabled=active.length>1&&active.every(peer=>peer.data.opus===true)
 io.to(a.code).emit('voiceCodec',enabled)
}
const parked=new WeakMap()
function sync(a){
 privateRooms?.changed(a)
 if(a.autoStart&&!a.queue.length)a.autoStart=false
 const remotePeople=a.people.filter(n=>members.get(a.code+n)?.remote)
 a.frame=(a.frame||0)+1
 const snapshot={...a,queueVersion:2,remote:remotePeople,reconnecting:a.people.filter(n=>leaving.has(a.code+':'+n)),now:Date.now()}
 if(a.mode==='watch'){snapshot.queue=[];delete snapshot.recent}
 else{delete snapshot.film;delete snapshot.upNext}
 io.to(a.code).emit('state',snapshot)
 updateVoiceCodec(a)
}
// A seek, mic change or pause must not wait for a retransmission of the entire
// lyric and melody library. Socket.IO preserves order relative to full snapshots.
function transport(a){
 privateRooms?.changed(a)
 const t=a.queue[0]
 const patch={uid:t.uid,start:a.start,offset:a.offset,now:Date.now(),revision:t.revision||0,autoStart:!!a.autoStart,choir:a.choir,mics:a.mics||[],mixEpoch:a.mixEpoch||0,cue:a.cue||0}
 if(a.people.some(n=>{const peer=members.get(a.code+n)?.s;return peer&&peer.handshake.auth?.transportPatches!==1}))return sync(a)
 patch.frame=a.frame=(a.frame||0)+1
 io.to(a.code).emit('transport',patch)
}
function advance(a,report){
 a.choir=[];a.mics=[];let t=a.queue.shift();retireVideo(t)
 if(t){rememberSong(a,t);let rec={at:Date.now(),title:t.title,source:t.demo?'demo':t.bv||t.biliAudio?'bilibili':t.id||t.fromNet?'netease':'local',seconds:Math.max(0,Math.floor(position(a))),score:null}
 if(report&&Number.isFinite(report.score))Object.assign(rec,{score:Math.min(100,Math.max(0,Math.round(report.score))),bias:Number(report.bias)||0,coverage:Number(report.coverage)||0,ai:!!report.ai})
 if(rec.score!=null&&Array.isArray(report.keyRange)&&report.keyRange.length===2&&report.keyRange.every(v=>Number.isInteger(v)&&Math.abs(v)<=24)&&report.keyRange[0]<=report.keyRange[1])rec.keyRange=report.keyRange
 db.prepare('INSERT INTO records VALUES(?,?,?)').run(t.by,rec.at,JSON.stringify(rec))
 io.to(a.code).emit('done',{...rec,by:t.by})}
 a.start=a.offset=0;a.autoStart=!!a.queue.length
}
const watchRoom=require('./watch-room')({app,io,rooms,user,remote,members,key,cut,sync,position})
io.on('connection',s=>{
 const name=user(s.request),allowed=incomingEvents()
 let a
 if(!name)return s.disconnect()
 s.use(([event],next)=>{if(allowed(event)&&user(s.request)===name)next()})
 watchRoom(s,name,()=>a)
 s.on('voiceCodec',ok=>{
  if(s.data.opus===(ok===true))return
  s.data.opus=ok===true
  if(a)updateVoiceCodec(a)
 })
 // The musical time and transport generation travel with each captured packet.
 // Never assign the current revision to a late packet from before a seek.
 function validMix(mix){
  return mix==null||Array.isArray(mix)&&mix.length===2&&mix[0]===(a.mixEpoch||0)&&Number.isFinite(mix[1])&&mix[1]>=-1&&mix[1]<14402
 }
 s.on('opus',(uid,buf,pitch,at,sent,ts,mix)=>{
  if(!a||!validMix(mix))return
  if(!a||!s.data.opus||!Buffer.isBuffer(buf)||!buf.length||buf.length>1275||!Number.isFinite(pitch)||pitch<0||pitch>=120||!Number.isFinite(at))return
  if(a.mode==='watch'){
   if(uid!==''||!a.choir.includes(name))return
  }else if(!a.start||a.queue[0]?.uid!==uid||!(a.queue[0].by===name||a.choir?.includes(name)))return
  for(const who of a.people){
   if(who===name||Array.isArray(sent)&&sent.includes(who))continue
   const dst=members.get(a.code+who)?.s
   if(dst?.data.opus)forwardVoice(dst,'opus',name,uid,buf,pitch,at,Number.isFinite(ts)?ts:null,mix)
  }
 })
 s.on('syncPing',cb=>{if(a&&typeof cb==='function')cb(Date.now())})
 s.on('join',(code,mode,cb)=>{
 if(typeof mode==='function'){cb=mode;mode='ktv'}
 if(mode!=='watch'&&mode!=='ktv')return
 if(a||typeof cb!=='function')return
 if(remote.external(s.request)&&code!==remote.room(s.request))return cb(false)
 if(code&&typeof code!=='string')return cb(false)
 if(!code){code=key().slice(0,16);rooms.set(code,{code,mode,owner:name,locked:false,available:true,revision:0,film:null,upNext:[],choir:[],hasSeparator:hasSeparator&&remote.local(s.request),people:[],queue:[],start:0,offset:0})}
 if(rooms.get(code)?.privateLine&&(!remote.local(s.request)||name!==rooms.get(code).owner))return cb(false)
 let room=rooms.get(code),tag=code+':'+name

 // The same authenticated session and a per-tab nonce can replace a half-open socket.
 const prior=members.get(code+name)?.s,nonce=s.handshake.auth?.tab
 const replacing=prior&&typeof nonce==='string'&&/^[a-f0-9]{32}$/.test(nonce)&&prior.handshake.auth?.tab===nonce&&
  prior.request.headers.cookie?.match(sessionCookie)?.[1]===s.request.headers.cookie?.match(sessionCookie)?.[1]
 if(room&&(leaving.has(tag)||replacing)){
  clearTimeout(leaving.get(tag));leaving.delete(tag)
  a=room;members.set(code+name,{s,remote:remote.external(s.request)&&!remote.lan(s.request)})
  if(prior&&prior!==s)prior.disconnect(true)
  s.join(code);cb(code);sync(a);return
 }
 if(typeof code!=='string'||!room||room.people.length>=12||room.people.includes(name))return cb(false)
 a=room;a.people.push(name);members.set(code+name,{s,remote:remote.external(s.request)&&!remote.lan(s.request)});s.join(code);cb(code);sync(a)
 })
 // Keep the room, transport and both queues. A switch is a pause boundary.
 s.on('switchMode',(mode,ack)=>{
  const reply=ok=>{if(typeof ack==='function')ack(ok)}
  if(!a||a.privateLine?.owner===false||name!==a.owner||!['ktv','watch'].includes(mode)||members.get(a.code+name)?.s!==s)return reply(false)
  if(a.mode===mode)return reply(true)
  const resume=parked.get(a)||{}
  resume[a.mode]={id:(a.mode==='watch'?a.film:a.queue[0])?.uid,at:position(a)}
  parked.set(a,resume)
  a.mode=mode;a.start=0;a.autoStart=false;a.choir=[];a.mics=[];a.revision++
  const track=mode==='watch'?a.film:a.queue[0]
  a.offset=track&&resume[mode]?.id===track.uid?resume[mode].at:0
  if(mode==='ktv'&&track)track.revision=(track.revision||0)+1
  sync(a);reply(true)
 })
 let lastStats=0
 s.on('linkStats',info=>{
  if(!a||!info||info.mode!==a.mode||Date.now()-lastStats<1200)return
  lastStats=Date.now()
  const stats={mode:a.mode}
  for(const k of ['rtt','p90','jitter','delta','buffer','timeouts']){
   stats[k]=Number.isFinite(info[k])?Math.round(Math.max(k==='delta'?-60000:0,Math.min(60000,info[k]))):null
  }
  for(const who of a.people)if(who!==name){
   const ms=info.heard?.[who]
   members.get(a.code+who)?.s.volatile.emit('linkStats',name,{...stats,voice:Number.isFinite(ms)&&ms>0&&ms<4000?Math.round(ms):null})
  }
 })
 // Reserve a position before asynchronous acquisition, even across different guests.
 s.on('reserve',(title,ack)=>{
  if(typeof ack!=='function')return
  if(!a||a.mode!=='ktv')return ack(false,'room')
  if(a.queue.length>=30)return ack(false,'full')
  if(!cut(title))return ack(false,'title')
  const slot={uid:key(),by:name,title:cut(title,90),loading:true,expires:Date.now()+15*60000}
  a.queue.push(slot);ack(slot.uid);sync(a)
 })
 s.on('encore',(uid,ack)=>{
  if(typeof ack!=='function')return
  if(!a||a.mode!=='ktv'||!a.people.includes(name))return ack('unavailable')
  if(a.queue.length>=30)return ack('full')
  const saved=sung.get(a)?.find(x=>x.uid===uid)
  if(!saved)return ack('unavailable')
  for(const id of [saved.file,saved.mv,saved.back]){
   if(id&&(!tracks.has(id)||!fs.existsSync(tracks.get(id).path)))return ack('missing')
  }
  const song={...saved,uid:key(),by:name}
  // New performance, original media and guide. Don't inherit a prior singer's key or partial analysis job.
  for(const prop of ['revision','key','backing','percent','lane'])delete song[prop]
  if(song.back){song.percent=100;song.lane='done'}
  else if(!song.suppliedGuide)delete song.notes
  if(!a.queue.length)a.autoStart=true
  a.queue.push(song);sync(a);ack('ok')
 })
 s.on('moveSong',(uid,op,ack)=>{
  const done=ok=>{if(typeof ack==='function')ack(ok)}
  if(!a||a.mode!=='ktv')return done(false)
  const i=a.queue.findIndex(x=>x.uid===uid)
  if(i<=0||![a.people[0],a.queue[i].by].includes(name))return done(false)
  const dest=op==='next'?1:op==='up'?i-1:op==='down'?i+1:-1
  if(dest<1||dest>=a.queue.length||i===dest)return done(false)
  a.queue.splice(dest,0,a.queue.splice(i,1)[0]);sync(a);done(true)
 })
 s.on('add',(obj,ack)=>{
 const reply=ok=>{if(typeof ack==='function')ack(ok)}
 if(!a||!obj||a.mode==='watch'&&!obj.ticket)return reply(false)
 const index=obj.ticket?a.queue.findIndex(x=>x.uid===obj.ticket&&x.by===name&&x.loading):-1
 if(obj.ticket&&index<0)return reply(false)
 if(index<0&&a.queue.length>=30){s.emit('full');return reply(false)}
 let t={uid:key(),by:name,pic:artUrl(obj.pic),title:cut(obj.title,90),artist:cut(obj.artist),lrc:cut(obj.lrc,30000),reading:cut(obj.reading,30000),lyricId:Number(obj.lyricId)||0,duration:Math.min(3600,Math.abs(Number(obj.duration)||0))}
 if(obj.demo===true)t.demo=true
 else if(tracks.get(obj.file)?.user===name){t.file=obj.file;t.biliAudio=tracks.get(obj.file).bv||(/^BV[0-9a-zA-Z]{10}$/.test(String(obj.biliAudio))?String(obj.biliAudio):'');t.fromNet=!!obj.fromNet;t.video=tracks.get(obj.file).mimetype.startsWith('video/')}
 else if(/^\d{1,15}$/.test(String(obj.id)))t.id=Number(obj.id)
 else if(/^BV[\da-zA-Z]{10}$/.test(String(obj.bv)))t.bv=String(obj.bv)
 else return reply(false)
 if(tracks.get(obj.mv)?.user===name&&tracks.get(obj.mv).mimetype.startsWith('video/')&&!t.video&&!t.bv)t.mv=obj.mv
 if(!t.bv&&!t.video&&!t.mv&&/^BV[\da-zA-Z]{10}$/.test(String(obj.biliMV)))t.biliMV=String(obj.biliMV)
 if(obj.vocalGuide===true&&Array.isArray(obj.notes))t.notes=obj.notes.slice(0,6000).filter(n=>Array.isArray(n)&&n.length===3&&n.every(Number.isFinite)&&n[2]>20&&n[2]<110)
 t.suppliedGuide=!!t.notes?.length
 if(obj.skipLyrics===true&&!t.lrc)t.skipLyrics=true
 else if(obj.autoWords&&obj.ticket&&!t.lrc)t.autoWords=true
 if(t.fromNet&&Number.isSafeInteger(obj.catalogId)&&obj.catalogId>0)t.catalogId=obj.catalogId
 if(a.privateLine&&!a.privateLine.owner&&(t.id||t.catalogId||t.bv||t.biliAudio||t.demo)){
  if(index>=0)a.queue.splice(index,1)
  privateRooms.pick(a,t);sync(a);return reply(true)
 }
 if(index<0)a.queue.push(t)
 else{t.uid=obj.ticket;a.queue[index]=t}
 sync(a);reply(true)
 })
 s.on('autoWords',(uid,words)=>{
  const row=a?.queue.find(x=>x.uid===uid&&x.by===name&&!x.loading)
  if(!row||!row.autoWords||row.lrc||typeof words?.lrc!=='string'||!/\[\d+:\d+/.test(words.lrc))return
  delete row.autoWords
  row.lrc=cut(words.lrc,30000);row.reading=cut(words.reading,30000)
  row.lyricId=Number(words.lyricId)||0;row.cc=['ai','cc'].includes(words.cc)?words.cc:''
  sync(a)
 })
 s.on('estimatedGuide',(uid,data)=>{
  if(!a||a.people[0]!==name||!Array.isArray(data))return
  const song=a.queue.find(row=>row.uid===uid&&!row.loading)
  if(!song||song.notes?.length||song.suppliedGuide||!(song.biliAudio||song.biliMV&&song.id))return
  const limit=Math.min(600,song.duration||600)
  const notes=data.slice(0,4000).filter(n=>Array.isArray(n)&&n.length===3&&n.every(Number.isFinite)&&n[0]>=0&&n[0]<limit&&n[1]>0&&n[1]<60&&n[2]>20&&n[2]<110)
  if(!notes.length)return
  song.notes=notes.sort((x,y)=>x[0]-y[0]);song.estimatedGuide=true
  song.guideVersion=(song.guideVersion||0)+1
  sync(a)
 })
 s.on('control',(uid,op,data)=>{
 if(a?.mode!=='ktv')return
 if(a.privateLine?.owner===false&&a.locked&&['play','pause','seek','reset','readyNext','next','end'].includes(op))return
 let t=a?.queue[0];if(!t||t.loading||t.uid!==uid||![a.people[0],t.by].includes(name))return
 const running=!!a.start
 if(op==='readyNext'){
  if(!a.autoStart||a.start||name!==t.by)return
  a.autoStart=false;a.start=Date.now()
 }
 if(['play','pause','reset','seek'].includes(op))a.autoStart=false
 if(op==='play'&&!a.start)a.start=Date.now()
 if(op==='pause'){a.offset=Number.isFinite(data)&&data>=0&&data<=14400?data:position(a);a.start=0}
 if(op==='reset'){a.offset=a.start=0;t.revision=(t.revision||0)+1}
 if(op==='seek'&&Number.isFinite(data)&&t.duration>0){
 a.offset=Math.max(0,Math.min(data,t.duration-.05))
 if(a.start)a.start=Date.now()
 t.revision=(t.revision||0)+1
 }
 if(running!==!!a.start||op==='reset'||op==='seek'){
  a.mixEpoch=((a.mixEpoch||0)+1)>>>0
  a.cue=a.offset
 }
 if(op==='lyrics'&&typeof data==='string'&&/\[\d+:\d+/.test(data))t.lrc=cut(data,30000)
 if(op==='words'&&typeof data?.lrc==='string'&&/\[\d+:\d+/.test(data.lrc)){
  t.cc=['ai','cc'].includes(data.cc)?data.cc:'';t.lrc=cut(data.lrc,30000);t.reading=cut(data.reading,30000);t.lyricId=Number(data.lyricId)||0
 }
 if(op==='guide'&&Array.isArray(data)){
  const notes=data.slice(0,6000).filter(n=>Array.isArray(n)&&n.length===3&&n.every(Number.isFinite)&&n[0]>=0&&n[0]<=1200&&n[1]>0&&n[1]<60&&n[2]>20&&n[2]<110).sort((x,y)=>x[0]-y[0])
  if(notes.length){t.notes=notes;t.suppliedGuide=true;t.guideVersion=(t.guideVersion||0)+1}
 }
 if(op==='length'&&t.bv&&Number.isFinite(data)&&data>0&&data<=14400)t.duration=data
 if(op==='key'&&!t.bv&&Number.isInteger(data)&&Math.abs(data)<=12)t.key=data
 if(op==='backing'&&!t.bv)t.backing=!!data
 if(op==='backFile'&&!t.bv&&!t.back&&(!a.hasSeparator||t.percent<0)&&tracks.get(data)?.user===name&&tracks.get(data).mimetype.startsWith('audio/')){
 t.back=data;t.percent=100;t.backing=true
 }
 if(op==='pair'&&t.bv&&tracks.get(data)?.user===name&&tracks.get(data).mimetype.startsWith('audio/')){
 t.file=data;t.biliMV=t.bv;t.biliAudio=tracks.get(data).bv||'';delete t.bv
 }
 if(op==='film'&&!t.bv&&!t.video&&!t.mv&&typeof data==='string'&&(!data||/^BV[0-9A-Za-z]{10}$/.test(data)))t.biliMV=String(data||'')
 if(op==='end')advance(a,t.by===name?data:null)
 if(['play','pause','reset','seek','readyNext'].includes(op))return transport(a)
 sync(a)
 })
 s.on('remove',uid=>{
  if(!a||a.mode!=='ktv')return
  const i=a.queue.findIndex(t=>t.uid===uid),slot=a.queue[i]
  if(!slot||(!i&&!slot.loading)||![a.people[0],slot.by].includes(name))return
  a.queue.splice(i,1)
  if(slot.loading)members.get(a.code+slot.by)?.s.emit('withdrawn',uid)
  sync(a)
 })
 s.on('signal',(who,msg)=>{
 if(!a||!a.people.includes(who)||!msg||JSON.stringify(msg).length>12000)return
 members.get(a.code+who)?.s.emit('signal',name,msg)
 })
 s.on('choir',(id,on,latency)=>{
  if(a?.mode!=='ktv'||!a.queue[0]||a.queue[0].loading||id!==a.queue[0].uid||typeof on!=='boolean')return
  const ms=Number.isFinite(latency)?Math.max(0,Math.min(600,Math.round(latency))):0
  const prev=a.mics?.find(m=>m[0]===name)
  if(on?prev?.[1]===ms:!prev)return
  a.mics=(a.mics||[]).filter(m=>m[0]!==name)
  a.choir=a.choir.filter(n=>n!==name)
  if(on){
   a.mics.push([name,ms])
   if(name!==a.queue[0].by)a.choir.push(name)
  }
  transport(a)
 })
 s.on('clock',(id,seconds,revision,stamp)=>{
 if(a?.mode!=='ktv'||revision!==(a.queue[0]?.revision||0))return
 if(!a?.start||a.queue[0]?.uid!==id||a.queue[0].by!==name||!Number.isFinite(seconds)||seconds<0||seconds>14400)return
 const now=Date.now()
 a.offset=seconds;a.start=Number.isFinite(stamp)&&stamp<=now&&stamp>now-1500?stamp:now
 s.to(a.code).volatile.emit('clock',id,seconds,revision,a.start)
 })
 s.on('voice',(id,b,p,at,sent,ts,mix)=>{if(a?.mode==='ktv'&&validMix(mix)&&Number.isFinite(p)&&p>=0&&p<120&&a.start&&a.queue[0]?.uid===id&&(a.queue[0].by===name||a.choir?.includes(name))&&Buffer.isBuffer(b)&&b.length>0&&b.length<=4096)for(let who of a.people)if(who!==name&&!(Array.isArray(sent)&&sent.includes(who)))forwardVoice(members.get(a.code+who)?.s,'voice',id,b,Number(p)||0,Number.isFinite(at)?at:null,name,Number.isFinite(ts)?ts:null,mix)})
 s.on('chat',msg=>{if(a&&cut(msg))io.to(a.code).emit('chat',name,cut(msg,150))})
 s.on('disconnect',reason=>{if(!a||members.get(a.code+name)?.s!==s)return
 members.delete(a.code+name);privateRooms?.left(a);let tag=a.code+':'+name
 leaving.set(tag,setTimeout(()=>{leaving.delete(tag);a.mics=a.mics?.filter(m=>m[0]!==name);a.choir=a.choir?.filter(n=>n!==name);a.people=a.people.filter(n=>n!==name);if(a.owner===name&&a.people.length){a.owner=a.people[0];if(a.film?.size)a.available=false}
 if(a.mode==='ktv'&&a.queue[0]?.by===name&&!a.queue[0].loading)advance(a);a.queue=a.queue.filter(t=>t.by!==name);if(!a.people.length)a.empty=Date.now();sync(a)},reason==='server namespace disconnect'?0:a.mode==='ktv'&&a.start&&a.queue[0]?.by===name?90000:reason==='client namespace disconnect'?9000:65000))
 // Preserve the queue, but don't force unrelated listeners to go back to PCM.
 updateVoiceCodec(a)
 s.to(a.code).emit('peerHold',name)
 })
})
setInterval(()=>{
 for(let [id,x] of sessions)if(Date.now()>x.expires)sessions.delete(id)
 for(const a of rooms.values()){
  const expired=a.queue.filter(x=>x.loading&&Date.now()>x.expires)
  if(!expired.length)continue
  a.queue=a.queue.filter(x=>!expired.includes(x))
  for(const slot of expired)members.get(a.code+slot.by)?.s.emit('withdrawn',slot.uid)
  sync(a)
 }
 for(let [id,a] of rooms)if(!a.people.length&&Date.now()-a.empty>600000)rooms.delete(id)
 for(let [id,f] of tracks)if(!retiredVideo.has(id)&&Date.now()-f.at>3600000&&![...rooms.values()].some(a=>a.queue.some(t=>usesMedia(t,id))||sung.get(a)?.some(t=>usesMedia(t,id)))){fs.unlink(f.path,()=>{});tracks.delete(id)}
},60000)
const bindAddress=process.env.BIND||'127.0.0.1'
function listen(server,preferred,host){
 return new Promise((resolve,reject)=>{
 let attempt=0
 function onError(err){
 if(['EADDRINUSE','EACCES'].includes(err.code)&&++attempt<=20&&preferred+attempt*2<65536){
 server.listen(preferred+attempt*2,host)
 }else reject(err)
 }
 server.on('error',onError)
 server.once('listening',()=>{server.off('error',onError);resolve(server.address().port)})
 server.listen(preferred,host)
 })
}

async function run(){
 if(!process.env.TESTING)for(const id of fs.readdirSync(audioDir))if(/^[a-f0-9]{32}$/.test(id)){
 let path=require('node:path').join(audioDir,id);tracks.set(id,{path,size:fs.statSync(path).size,at:fs.statSync(path).mtimeMs,user:null})
 }
 const local=require('http').createServer(app);io.attach(local);port=await listen(local,port,'127.0.0.1')
 console.log('http://127.0.0.1:'+port)
 let cert=process.env.CERT?{cert:fs.readFileSync(process.env.CERT),key:fs.readFileSync(process.env.KEY)}:await require('selfsigned').generate([{name:'commonName',value:'EchoParty'}],{keySize:2048,extensions:[{name:'subjectAltName',altNames:ips.map(ip=>({type:7,ip}))}]})
 const credentials={cert:cert.cert,key:cert.private||cert.key}
 remote.certificate(credentials)
 let server=require('https').createServer(credentials,app);io.attach(server);tls=await listen(server,tls,bindAddress)
 console.log('HTTPS ready on port '+tls)
 return {http:port,tls,bind:bindAddress}
}
module.exports=run()
if(require.main===module)module.exports.catch(e=>{console.error('EchoParty 启动失败',e.code||e.message);process.exit(1)})


