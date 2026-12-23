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
  if(/^\/web-channel\/[1-9]\d{5}$/.test(u.pathname)){
   if(req.headers.get('origin')!==u.origin)return new Response(null,{status:403})
   const url=new URL(req.url);url.pathname=url.pathname.slice(12)
   return env.WEB.fetch(new Request(url,req))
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
  return fetch(request,{redirect:'manual',cf:{cacheTtl:0}})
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
  const res=await fetch(url,{headers:{'User-Agent':'EchoParty/1.0 (+https://echoparty.pages.dev/)',accept:'application/json',referer:url.startsWith(bili)?'https://www.bilibili.com/':'https://music.163.com/'},signal:AbortSignal.timeout(4000)})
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
     if(songs.length)break
    }
   }
   return json((songs||[]).filter(x=>x.name&&x.id).map(x=>({id:x.id,title:x.name,artist:(x.artists||x.ar||[]).map(y=>y.name).join(' / '),duration:(x.duration||x.dt||0)/1000})),{headers:{'X-Catalog-Status':codes.join(',')}})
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
