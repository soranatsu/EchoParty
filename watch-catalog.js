// Only the public video entries belong in the room catalogue, not live/search promotions.
const validBv=bv=>typeof bv==='string'&&/^BV[0-9A-Za-z]{10}$/.test(bv)
const numeric=value=>value!==null&&value!==''&&Number.isSafeInteger(+value)&&+value>=0?+value:null
const cover=url=>{
 const raw=String(url||'').replace(/^\/\//,'https://').replace(/^http:\/\//,'https://')
 return /^https:\/\/i\d+\.hdslb\.com\/bfs\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp|avif)$/i.test(raw)&&raw.length<=360?raw:''
}
function plain(text){
 return String(text||'').replace(/<[^>]*>/g,'').replace(/&(quot|amp|lt|gt|#39|#x27|nbsp);/gi,(_,c)=>({quot:'"',amp:'&',lt:'<',gt:'>','#39':"'",'#x27':"'",nbsp:' '})[c.toLowerCase()]).trim()
}
function metadata(x){
 return {author:plain(x.author).slice(0,70),pic:cover(x.pic),published:numeric(x.published),views:numeric(x.views),likes:numeric(x.likes),comments:numeric(x.comments)}
}
function entry(x){
 const duration=String(x.duration||0).split(':').reduce((n,s)=>60*n+Number(s),0)
 return {bv:x.bvid,title:plain(x.title).slice(0,160)||x.bvid,duration:Number.isFinite(duration)?duration:0,
  ...metadata({...x,views:x.play,published:x.pubdate,likes:x.like,comments:x.video_review})}
}
function install({app,get,cut,limit}){
 installCaptions(app,get,limit)
 const api='https://api.bilibili.com/x/web-interface/'
 const cache=new Map()
 app.get('/watch-search',limit({windowMs:60000,limit:55}),async(q,r)=>{
  const term=cut(q.query.q,100),page=Number(q.query.page||1)
  if(!term||!Number.isInteger(page)||page<1||page>50)return r.sendStatus(400)
  const path='search/all/v2?'+new URLSearchParams({keyword:term,page})
  const hit=cache.get(path)
  if(hit&&hit.until>Date.now())return r.json(hit.result)
  try{
   const {code,data}=await get(api+path)
   if(code!==0||!data||!Array.isArray(data.result))throw Error()
   const rows=data.result.find(group=>group.result_type==='video')?.data||[]
   const items=rows.filter(x=>validBv(x.bvid)).map(entry)
   const pages=Math.min(50,Number(data.pageinfo?.video?.pages??data.numPages??1))
   const result={items,page,more:page<pages&&rows.length>0}
   if(cache.size>=80)cache.delete(cache.keys().next().value)
   cache.set(path,{result,until:Date.now()+90000})
   r.json(result)
  }catch{r.status(503).json({error:'search-unavailable'})}
 })
 // Coalesce simultaneous joins. Return page metadata to pickers, never to room snapshots.
 const videos=new Map()
 async function videoInfo(bv){
  const hit=videos.get(bv)
  if(hit&&hit.until>Date.now())return hit.value
  const value=get(api+'view?bvid='+bv).then(({data:d})=>{
   if(d?.bvid!==bv||!d.pages?.length)throw Error('metadata')
   const parts=d.pages.slice(0,9999).map((p,i)=>{
    const dim=p.dimension||d.dimension||{}
    return {part:i+1,name:cut(plain(p.part),110)||'P'+(i+1),duration:numeric(p.duration)||0,
     width:dim.rotate?dim.height:dim.width,height:dim.rotate?dim.width:dim.height}
   })
   return {bv,parts,baseTitle:cut(plain(d.title),130),...metadata({author:d.owner?.name,pic:d.pic,views:d.stat?.view,published:d.pubdate,likes:d.stat?.like,comments:d.stat?.danmaku})}
  })
  if(videos.size>=48)videos.delete(videos.keys().next().value)
  videos.set(bv,{value,until:Date.now()+180000})
  try{return await value}catch(e){videos.delete(bv);throw e}
 }
 app.locals.videoInfo=videoInfo
 app.get('/watch-info/:bv',limit({windowMs:60000,limit:60}),async(q,r)=>{
  if(!validBv(q.params.bv))return r.sendStatus(400)
  const part=Number(q.query.p||1)
  if(!Number.isInteger(part)||part<1||part>9999)return r.sendStatus(400)
  try{
   const info=await videoInfo(q.params.bv),p=info.parts[part-1]
   if(!p)return r.status(404).json({error:'invalid-part'})
   const title=info.baseTitle+(info.parts.length>1?' · P'+part+' '+p.name:'')
   return r.json({...info,...p,title})
  }catch{r.json({})}
 })
}
module.exports={install,metadata,validBv,entry}

// Resolve captions for the selected public part only. The browser never sees CDN tokens.
function captionURL(track,d,cid){
 try{
  const src=String(track.subtitle_url||'').replace(/^\/\//,'https://').replace(/^http:/,'https:')
  const u=new URL(src)
  if(u.protocol!=='https:'||u.port||u.username||u.password||!['aisubtitle.hdslb.com','i0.hdslb.com','i1.hdslb.com','i2.hdslb.com','subtitle.bilibili.com'].includes(u.hostname))return
  if(!/^\/bfs\/(ai_subtitle|subtitle)\/[a-zA-Z0-9_./-]+$/.test(u.pathname))return
  const tagged=u.pathname.match(/\/prod\/(\d+)[a-f0-9]{32}(?:\.json)?$/i)
  if(tagged&&tagged[1]!==String(d.aid)+cid)return
  return u
 }catch{}
}
function captionCode(track){
 const code=String(track.lan||'').toLowerCase().replace(/^ai[-_]/,'').split(/[-_]/)[0]
 if(['fr','fra','fre'].includes(code)||/法语|法語|français|french/i.test(track.lan_doc))return 'fr'
 if(['ru','rus'].includes(code)||/俄语|俄語|русск|russian/i.test(track.lan_doc))return 'ru'
 return code
}
async function captions(bv,part,get,preferred=''){
 const api='https://api.bilibili.com/x/'
 const d=(await get(api+'web-interface/view?bvid='+bv)).data
 const page=d?.pages?.[part-1],cid=page?.cid
 if(!cid||d.bvid!==bv||d.rights?.pay||d.is_upower_exclusive||d.rights?.is_stein_gate||d.rights?.ugc_pay)return {}
 const view=await get(api+'v2/dm/view?aid='+d.aid+'&oid='+cid+'&type=1')
 if(view.code!==0||view.data?.subtitle?.need_login_subtitle)return {}
 const tracks=view.data?.subtitle?.subtitles||[]
 const rank=x=>x.lan==='ai-zh'?0:x.type===1&&x.ai_type===0?1:x.lan?.startsWith('zh')?2:3
 const available=[...new Set(tracks.map(captionCode).filter(v=>v==='fr'||v==='ru'))]
 const candidates=preferred?tracks.filter(v=>captionCode(v)===preferred):tracks
 for(const item of candidates.sort((a,b)=>rank(a)-rank(b)).slice(0,3)){
  const url=captionURL(item,d,cid)
  if(!url)continue
  // Shared with the Pages build. Both runtimes expose 3xx to the .ok check in manual mode.
  const resp=await fetch(url,{signal:AbortSignal.timeout(5500),redirect:'manual'}).catch(()=>null)
  if(!resp?.ok||Number(resp.headers.get('content-length'))>4e6)continue
  const data=await resp.json().catch(()=>null)
  if(!Array.isArray(data?.body))continue
  const cues=[]
  for(const x of data.body){
   const s=+x.from,e=+x.to,text=String(x.content||'').replace(/[\r\n]+/g,' ').trim().slice(0,320)
   if(text&&s>=0&&e>s&&e<=(page.duration||d.duration||86400)+3)cues.push([s,e,text])
   if(cues.length>=12000)break
  }
  if(cues.length)return {available,code:captionCode(item),ai:item.type===1||/^ai-/.test(item.lan),language:String(item.lan||'').slice(0,20),cues:cues.sort((a,b)=>a[0]-b[0])}
 }
 return {available}
}
function installCaptions(app,get,limit){
 const cache=new Map()
 app.get('/watch-captions/:bv',limit({windowMs:60000,limit:90}),async(q,r)=>{
  const {bv}=q.params,part=Number(q.query.p||1)
  if(!validBv(bv)||!Number.isInteger(part)||part<1||part>9999)return r.sendStatus(400)
  const lang=['fr','ru'].includes(q.query.lang)?q.query.lang:''
  const key=bv+'-'+part+'-'+lang
  let row=cache.get(key)
  if(!row||row.until<Date.now()){
   if(cache.size>=18)cache.delete(cache.keys().next().value)
   row={until:Date.now()+30000,data:captions(bv,part,get,lang).catch(()=>({}))}
   cache.set(key,row)
  }
  const result=await row.data
  if(result.cues)row.until=Date.now()+600000
  r.json(result)
 })
}
module.exports.captions=captions
module.exports.captionURL=captionURL
