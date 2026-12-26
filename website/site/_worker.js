// Only the entry and the personal rehearsal are hosted here. The existing
// room service retains the invitation, rate limit and session checks.
export default {
 async fetch(req,env){
  const u=new URL(req.url)
  if(u.pathname.startsWith('/identity/')){
   if(u.origin!=='https://echoparty.pages.dev'||req.method!=='POST'||req.headers.get('origin')!==u.origin||req.headers.get('content-type')!=='application/json')return new Response(null,{status:403})
   if(!(Number(req.headers.get('content-length'))>0&&Number(req.headers.get('content-length'))<=1024))return new Response(null,{status:413})
   return env.IDENTITY.fetch(req)
  }
  if(u.pathname==='/bili-return')return new Response('<meta charset="utf-8"><title>EchoParty</title><p>请关闭此页，返回原来的 EchoParty 房间。</p><script>window.close()</script>',{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
  if(/^\/web-bridge\/[1-9]\d{5}$/.test(u.pathname)){
   if(req.headers.get('origin')!==u.origin||u.searchParams.get('create')!=='1')return new Response(null,{status:403})
   const url=new URL(req.url);url.pathname=url.pathname.slice(11)
   const prior=await env.WEB.fetch(new URL(url.pathname,u),{method:'POST',headers:{origin:u.origin}})
   if(prior.status!==404)return new Response(null,{status:prior.ok?409:prior.status})
   return env.BRIDGE.fetch(new Request(url,req))
  }
  if(/^\/web-channel\/[1-9]\d{5}$/.test(u.pathname)){
   if(req.headers.get('origin')!==u.origin)return new Response(null,{status:403})
   const url=new URL(req.url);url.pathname=url.pathname.slice(12)
   url.search=''
   if(req.method==='GET'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'&&u.searchParams.get('via')==='bridge'){
    if(u.searchParams.get('resume')==='1')url.search='?resume=1'
    return env.BRIDGE.fetch(new Request(url,req))
   }
   const live=await env.BRIDGE.fetch(url,{method:'POST',headers:{origin:u.origin}}).catch(()=>null)
   if(live?.status===409)return req.method==='POST'?live:env.BRIDGE.fetch(new Request(url,req))
   if(live?.ok)return req.method==='POST'?new Response('online',{headers:{'X-Echo-Route':'bridge','Cache-Control':'no-store'}}):env.BRIDGE.fetch(new Request(url,req))
   const legacy=await env.WEB.fetch(new Request(url,req)).catch(()=>new Response(null,{status:503}))
   // For a typed number, resolve both room types inside the same request.
   // Existing browser rooms and reserved reconnect slots always win. Do not
   // send cookies, account headers or room state to the desktop directory.
   const state=legacy.status===404&&(!live||live.status!==404)?(live?.status===429?429:503):legacy.status
   if(req.method==='POST'&&req.headers.get('x-echo')==='join'&&[404,410,429,503].includes(state)){
    return lookupDesktop(env.ROOM_ORIGIN,url.pathname.slice(1),state)
   }
   if(state!==legacy.status)return new Response(null,{status:state})
   return legacy
  }
  if(['/','/web-hall-watch','/web-hall-ktv'].includes(u.pathname)){
   const asset=await env.ASSETS.fetch(new URL(u.pathname.endsWith('watch')?'/theatre':'/stage',u))
   const h=new Headers(asset.headers)
   h.set('Referrer-Policy','no-referrer');h.set('Cache-Control','no-store')
   h.set('X-Frame-Options',u.pathname==='/'?'DENY':'SAMEORIGIN')
   return new Response(asset.body,{status:asset.status,headers:h})
  }
  if(u.pathname==='/web-capture.js')return env.ASSETS.fetch(req)
  if(u.pathname.startsWith('/web-api/'))return webApi(u,env,req)
  if(u.pathname==='/join'||u.pathname==='/join/'){
   const asset=await env.ASSETS.fetch(new URL('/',u))
   const h=new Headers(asset.headers)
   h.set('Referrer-Policy','no-referrer')
   h.set('Cache-Control','no-store')
   h.set('X-Frame-Options','DENY')
   h.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
   return new Response(req.method==='HEAD'?null:asset.body,{status:asset.status,headers:h})
  }
  if(/^\/guest-(?:ktv|watch)\.txt$/.test(u.pathname))return new Response(null,{status:404})
  if(/^\/(host|probe|remote|lan)(?:\/|$)/.test(u.pathname))return new Response(null,{status:404})
  if(!['GET','HEAD','POST'].includes(req.method))return new Response(null,{status:405})
  // Bridge two deployments without exposing the host API or sending the host key.
  const origin=req.headers.get('origin')
  if(origin&&origin!==u.origin)return new Response(null,{status:403})
  const upstream=new URL(env.ROOM_ORIGIN)
  if(!/^https:\/\/echoparty-room-v1\.[a-z0-9-]+\.workers\.dev$/.test(upstream.origin))return new Response(null,{status:502})
  upstream.pathname=u.pathname;upstream.search=u.search
  const request=new Request(upstream,req)
  request.headers.delete('authorization')
  request.headers.delete('referer')
  request.headers.delete('host')
  if(origin)request.headers.set('origin',upstream.origin)
  return desktopView(request,u.pathname,env,r=>fetch(r,{redirect:'manual',cf:{cacheTtl:0}}),u.origin)
 }
}

// Only mark a definitive answer as resolved. On upstream errors, even
// already-open clients must be able to retry via the original /lookup route.
async function lookupDesktop(base,code,webStatus){
 const upstream=new URL(base)
 const headers={'X-Echo-Route':'desktop','Cache-Control':'no-store','Content-Type':'application/json'}
 const unavailable=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})
 if(!/^https:\/\/echoparty-room-v1\.[a-z0-9-]+\.workers\.dev$/.test(upstream.origin)||!(/^[1-9]\d{5}$/.test(code)))return unavailable()
 try{
  const res=await fetch(new URL('/lookup',upstream),{method:'POST',headers:{origin:upstream.origin,'x-echo':'join'},body:code,redirect:'manual',signal:AbortSignal.timeout(4500)})
  if(res.ok){
   const {go}=await res.json()
   if(typeof go==='string'&&/^[a-f0-9]{48}$/.test(go))return new Response(JSON.stringify({go}),{headers})
   return unavailable()
  }
  const status=res.status===429||webStatus===429?429:[404,410].includes(res.status)?webStatus:503
  return status>=500?unavailable():new Response(null,{status,headers})
 }catch{return unavailable()}
}
// Send only a negotiated view ID and the ephemeral guest name across the
// desktop uplink. Preserve relay authentication, frame policy and both cookies.
async function desktopView(request,path,env,upstream,site=request.url){
 const entry=/^\/enter\/[0-9a-f]{48}$/.test(path)
 if(request.method!=='GET'||request.headers.has('range')||request.headers.has('upgrade')||
    !entry&&!['/hall-ktv','/hall-watch'].includes(path))return upstream(request)
 const probe=new Request(request)
 probe.headers.set('accept',Object.values(guestTypes).join(', ')+', text/html')
 const reply=await upstream(probe)
 const mime=reply.headers.get('content-type')?.split(';')[0]
 if(reply.status!==200||!Object.values(guestTypes).includes(mime))return reply
 try{
  const {mode,guest}=await reply.json()
  if(!['ktv','watch'].includes(mode)||guestTypes[mode]!==mime||entry!==!!guest||!entry&&path!=='/hall-'+mode)throw Error('View mismatch')
  const asset=await env.ASSETS.fetch(new URL('/guest-'+mode+'.txt',site))
  if(!asset.ok)throw Error('View unavailable')
  const html=await asset.text()
  const sum=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(html))
  const hash=Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('')
  if(mime!=='application/vnd.echoparty.view1-'+hash+'+json')throw Error('View changed')
  const headers=new Headers(reply.headers)
  for(const k of ['content-length','content-encoding','etag','content-range','transfer-encoding'])headers.delete(k)
  headers.set('content-type','text/html; charset=utf-8')
  headers.set('cache-control','private, no-store')
  headers.set('x-echo-view','pages')
  return new Response(renderGuest(html,mode,guest),{headers})
 }catch{
  // A mixed deployment must keep working while static assets propagate.
  request.headers.set('accept','text/html')
  return upstream(request)
 }
}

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
async function webApi(u,env,req){
 const [,prefix,path,id]=u.pathname.split('/')
 const q=encodeURIComponent((u.searchParams.get('q')||'').slice(0,100))
 const json=Response.json.bind(Response),net='https://music.163.com/api/',bili='https://api.bilibili.com/x/web-interface/'
 const catalog=async (path,params)=>{
  if(!env.CATALOG)return null
  const target=new URL('/'+path,'https://echoparty.pages.dev')
  target.search=new URLSearchParams(params)
  try{
   const ip=req.headers.get('cf-connecting-ip')
   const response=await env.CATALOG.fetch(target,{headers:ip?{'cf-connecting-ip':ip}:{}})
   return response.ok?await response.json():null
  }catch{return null}
 }
 const codes=[]
 const get=async url=>{
  const res=await fetch(url,{headers:{'User-Agent':'EchoParty/1.0 (+https://echoparty.pages.dev/)',accept:'application/json',referer:url.startsWith('https://api.bilibili.com/')?'https://www.bilibili.com/':'https://music.163.com/'},signal:AbortSignal.timeout(4000)})
  codes.push(res.status)
  const data=await res.json()
  if(Number.isInteger(data.code))codes.push(data.code)
  return data
 }
 if(path==='bili-short'&&/^[a-z0-9]{4,20}$/i.test(id)){
  const r=await fetch('https://b23.tv/'+id,{redirect:'manual',signal:AbortSignal.timeout(4000)}).catch(()=>null)
  const url=r?.headers.get('location')||''
  const m=url.match(/^https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/(BV[a-zA-Z0-9]{10})(?:[/?#]|$)/)
  if(!m)return json({error:'short-link-unavailable'},{status:422})
  return json({url:'https://www.bilibili.com/video/'+m[1]+'?p='+(Number(new URL(url).searchParams.get('p'))||1)})
 }
 try{
  if(path==='net-mv'&&/^\d{1,14}$/.test(id))return json(await netVideo(id,get),{headers:{'Cache-Control':'no-store'}})
  if(path==='watch-captions'&&validBv(id)){
   const p=Number(u.searchParams.get('p')||1),lang=u.searchParams.get('lang')
   if(!Number.isInteger(p)||p<1||p>9999)return json({},{status:400})
   return json(await captions(id,p,get,['fr','ru'].includes(lang)?lang:'').catch(()=>({})))
  }
  if(path==='history')return json([])
  if(path==='watch-search'||path==='videos'){
   const page=Math.max(1,Math.min(50,+u.searchParams.get('page')||1))
   const host=await catalog('search',{q:decodeURIComponent(q),page})
   if(Array.isArray(host?.items)&&(host.items.length||!host.more)){
    const items=host.items.filter(x=>validBv(x.bvid)).map(entry)
    return json(path==='videos'?items:{items,more:!!host.more})
   }
   const query='keyword='+q+'&page='+page
   const searchPage=async()=>{
    const res=await fetch('https://search.bilibili.com/all?'+query,{signal:AbortSignal.timeout(4500)})
    codes.push(res.status);if(!res.ok)return []
    const items=new Map()
    let current
    const parser=new HTMLRewriter().on('a[href*="/video/BV"]',{element(el){
     const bv=el.getAttribute('href')?.match(/\/video\/(BV[a-zA-Z0-9]{10})/)?.[1]
     if(!bv)return
     current=bv
     el.onEndTag(()=>current=null)
     const title=el.getAttribute('title')
     if(title)items.set(bv,entry({bvid:bv,title}))
    }}).on('a[href*="/video/BV"] [title]',{element(el){
     if(current&&el.getAttribute('title'))items.set(current,entry({bvid:current,title:el.getAttribute('title')}))
    }})
    await parser.transform(res).text()
    return [...items.values()].slice(0,30)
   }
   let d=(await get(bili+'search/all/v2?'+query).catch(()=>({}))).data
   if(!d?.result){
    const single=(await get(bili+'search/type?search_type=video&'+query).catch(()=>({}))).data
    if(!single?.result){
     const items=await searchPage()
     if(!items.length)throw Error()
     return json(path==='videos'?items:{items,more:items.length>=20})
    }
    d={result:[{result_type:'video',data:single.result}],pageinfo:{video:{pages:single.numPages}}}
   }
   const items=d.result.find(v=>v.result_type==='video').data.filter(x=>validBv(x.bvid)).map(entry)
   return json(path==='videos'?items:{items,more:items.length>0&&page<d.pageinfo?.video?.pages})
  }
  if(path==='watch-info'&&validBv(id)){
   const connected=await catalog('info',{bv:id})
   if(connected?.bvid===id&&Array.isArray(connected.pages)){
    const parts=connected.pages.map((v,i)=>({part:i+1,name:v.part,duration:v.duration,...v.dimension}))
    return json({...entry(connected),parts,...parts[(+u.searchParams.get('p')||1)-1]})
   }
   const d=(await get(bili+'view?bvid='+id)).data
   const parts=d.pages.map((v,i)=>({part:i+1,name:v.part,duration:v.duration,...v.dimension}))
   return json({...entry({...d,author:d.owner.name,play:d.stat.view,like:d.stat.like}),parts,...parts[(+u.searchParams.get('p')||1)-1]})
  }
  if(path==='find'){
   const type=u.searchParams.get('lyric')==='1'?1006:1
   const query='s='+q+'&type='+type+'&offset=0&limit=20'
   let songs
   if(/^\d{5,14}$/.test(q))songs=(await get(net+'song/detail?ids=['+q+']').catch(()=>null))?.songs
   if(!songs?.length){
    const normalized=text=>String(text).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'')
    const words=decodeURIComponent(q).split(/\s+/).map(normalized).filter(Boolean)
    for(const endpoint of ['cloudsearch/pc','search/get']){
     const rows=(await get(net+endpoint+'?'+query).catch(()=>null))?.result?.songs||[]
     songs=rows.filter(x=>{
      const details=normalized([x.name,x.al?.name,x.album?.name,...(x.ar||x.artists||[]).map(a=>a.name),x.lyrics?.txt||'',x.alias,x.alia].join(' '))
      return words.some(w=>details.includes(w))
     })
     if(songs.length){
      if(endpoint==='cloudsearch/pc'&&type===1){
       const more=(await get(net+'search/get?'+query).catch(()=>null))?.result?.songs||[]
       const ids=new Set(songs.map(x=>x.id))
       songs=[...songs,...more.filter(x=>x.mvid&&!ids.has(x.id)&&words.some(w=>normalized(x.name).includes(w)))]
      }
      break
     }
    }
   }
   return json((songs||[]).filter(x=>x.name&&x.id).map(x=>({id:x.id,title:x.name,artist:(x.artists||x.ar||[]).map(y=>y.name).join(' / '),duration:(x.duration||x.dt||0)/1000,mvid:x.mvid||x.mv||0})),{headers:{'X-Catalog-Status':codes.join(',')}})
  }
  if(/^\d{1,14}$/.test(id)){
   if(path==='lyrics'){
    const d=await get(net+'song/lyric?lv=1&rv=1&id='+id)
    return json({lrc:d.lrc?.lyric||'',reading:d.romalrc?.lyric||''})
   }
   if(path==='music'){
    const r=await fetch('https://music.163.com/song/media/outer/url?id='+id+'.mp3')
    if(r.ok&&r.headers.get('content-type')?.startsWith('audio/'))return new Response(r.body,{headers:{'Content-Type':r.headers.get('content-type')}})
   }
  }
 }catch{
  if(path==='watch-info'&&validBv(id))return json({bv:id,title:id,parts:[],part:+u.searchParams.get('p')||1,duration:0})
  if(path==='watch-search')return json({error:'search-unavailable',codes},{status:503})
  if(path==='find'||path==='videos')return json([])}
 return json({},{status:404})
}
// BEGIN PUBLIC CAPTIONS
const guestTypes={"ktv":"application/vnd.echoparty.view1-1f647b9670370dbc11cae41368da57c33eb0a76b394ee805ab7a7024cf1f0a57+json","watch":"application/vnd.echoparty.view1-9eb05950c360fec37715fe86aca97ef952befb2b7e3e73635b36e855a2bb6ff7+json"}
function renderGuest(html,mode,guest){
 let boot=''
 if(guest){
  const {code,uid}=guest
  if(!['ktv','watch'].includes(mode)||typeof code!=='string'||!/^[0-9a-f]{16}$/.test(code)||typeof uid!=='string'||!/^[0-9a-f]{8}$/.test(uid))throw Error('Invalid guest entry')
  boot='<script>sessionStorage.share=location.origin+location.pathname;history.replaceState(null,"","/'+(mode==='watch'?'watch.html':'index.html')+'#'+code+'");window.welcome={name:"Echo·'+uid+'",external:true,lan:[]}</script>'
 }
 return html.replace('<!--echo-guest-->',()=>boot)
}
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

async function netVideo(id,get){
 const root='https://music.163.com/api/'
 const [meta,media]=await Promise.all([get(root+'mv/detail?id='+id+'&type=mp4'),get(root+'song/enhance/play/mv/url?id='+id+'&r=1080')])
 if(!media.data?.url||String(meta.data?.id)!==id||String(media.data.id)!==id)return {}
 const u=new URL(media.data.url)
 if(!['http:','https:'].includes(u.protocol)||u.port||u.username||u.password||!/\.(?:vod\.126\.net|music\.126\.net)$/.test(u.hostname))return {}
 u.protocol='https:'
 return {url:u.href,title:meta.data.name,duration:meta.data.duration/1000,quality:media.data.r,size:media.data.size}
}
