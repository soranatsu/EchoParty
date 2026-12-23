async function webApi(u){
 const [,prefix,path,id]=u.pathname.split('/')
 const q=encodeURIComponent((u.searchParams.get('q')||'').slice(0,100))
 const json=Response.json.bind(Response),net='https://music.163.com/api/',bili='https://api.bilibili.com/x/web-interface/'
 const get=async url=>(await fetch(url,{signal:AbortSignal.timeout(7000)})).json()
 try{
  if(path==='history')return json([])
  if(path==='watch-search'||path==='videos'){
   const page=Math.max(1,Math.min(50,+u.searchParams.get('page')||1))
   const d=(await get(bili+'search/all/v2?keyword='+q+'&page='+page)).data
   const items=d.result.find(v=>v.result_type==='video').data.filter(x=>validBv(x.bvid)).map(entry)
   return json(path==='videos'?items:{items,more:items.length>0&&page<d.pageinfo?.video?.pages})
  }
  if(path==='watch-info'&&validBv(id)){
   const d=(await get(bili+'view?bvid='+id)).data
   const parts=d.pages.map((v,i)=>({part:i+1,name:v.part,duration:v.duration,...v.dimension}))
   return json({...entry({...d,author:d.owner.name,play:d.stat.view,like:d.stat.like}),parts,...parts[(+u.searchParams.get('p')||1)-1]})
  }
  if(path==='find'){
   const data=await get(net+'search/get?s='+q+'&type=1&limit=15')
   return json(data.result.songs.map(x=>({id:x.id,title:x.name,artist:x.artists.map(y=>y.name).join(' / '),duration:x.duration/1000})))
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
 }catch{if(path==='find'||path==='videos')return json([])}
 return json({},{status:404})
}
