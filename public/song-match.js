// The audio belongs to the chosen performance. Lyrics can come from a different catalogue.
const normSong=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
function songTerm(song){
 const title=String(song.title||'').normalize('NFKC')
 // Prefer a song after MV / OP / ED over the series or format tag.
 const quotes=[...title.matchAll(/《([^》]+)》|「([^」]+)」|『([^』]+)』|“([^”]+)”|"([^"]+)"/g)]
 const candidates=quotes.map(m=>{
  const value=m.slice(1).find(Boolean).trim()
  const prefix=title.slice(0,m.index)
  const weight=/(?:MV|OP|ED|主题曲|片尾曲|插曲|歌曲)\s*[:：]?\s*$/i.test(prefix)?5:m[2]?3:m[1]?2:1
  return {value,weight}
 }).filter(x=>x.value.length<=70&&!/^(?:\dK|HD|Hi-Res|HDR|Official|\d+P)\b/i.test(x.value))
 const quoted=candidates.sort((a,b)=>b.weight-a.weight)[0]?.value
 const clean=title.replace(/【[^】]+】|\[[^\]]+\]/g,' ').trim()||title
 let name=quoted?.replace(/\s*\([^)]*[\u3040-\u30ff][^)]*\)\s*$/u,'').trim()||clean
 const artist=normSong(song.artist||song.author)
 const fields=name.split(/\s+[-–—|/]\s+/)
 if(!quoted&&artist&&fields.length===2){
  if(normSong(fields[0])===artist)name=fields[1]
  else if(normSong(fields[1])===artist)name=fields[0]
 }
 return name.replace(/\([^)]*(?:ver\.?|version|official|版|MV|live)[^)]*\)|\.(?:mp[34]|wav|ogg|flac|m4a|webm)$|\b(?:official|music video|MV|PV|KTV|HD|4K)\b|伴奏|卡拉OK|高清|字幕|原版|消音|完整版/gi,' ').split(/\s*[/|]\s*/)[0].replace(/\s+/g,' ').trim().slice(0,75)
}
// Keep the original title intact for edition matching. Try a shorter
// title only when the catalogue does not recognise the first query.
function songQueries(song){
 const term=songTerm(song),aliases=[]
 const split=term.split(/\s+[-–—|]\s+/)
 if(split.length>1)aliases.push(split.at(-1),split[0])
 const plain=term.replace(/\s*(?:[（(].*?[）)]|(?:\s|^)(?:live|acoustic|short|instrumental|remix|cover)(?:\s+ver\.?)?\s*$)/ig,' ').trim()
 if(plain&&plain!==term)aliases.push(plain)
 const queries=[term,song.searchTitle?.trim(),...aliases]
 return [...new Set(queries.filter(x=>x&&normSong(x)&&!/BV[\da-z]{10}|https?:/i.test(x)))].slice(0,3)
}
function recordingEvidence(video,song,query){
 const title=normSong(video.title),ident=title+normSong(video.artist||video.author)
 const artist=String(song.artist||'').split(/\s+\/\s+|[,、&]/u).map(normSong).some(x=>x.length>=2&&ident.includes(x))
 const clean=normSong(song.title),short=normSong(song.title.replace(/\s*[(（].*?[)）]\s*/g,''))
 const exact=!!clean&&title.includes(clean),same=!!short&&short===normSong(query)
 const delta=song.duration>0&&video.duration>0?Math.abs(song.duration-video.duration):null
 const editions=[/\blive\b|ライブ|现场|現場|演唱会|演唱會|live版/i,/\bacoustic\b|アコースティック|不插电|不插電/i,
  /\binstrumental\b|伴奏|カラオケ|off\s*vocal/i,/\bremix\b|混音版|重混/i,/\bcover\b|翻唱|カバー/i,
  /(?:\bTV|\bshort)\s*(?:size|ver\.?)|短版|片头版|片尾版/i]
 const mismatch=editions.some(re=>re.test(video.title)!==re.test(song.title))
 const hits=editions.some(re=>re.test(video.title)&&re.test(song.title))
 const score=(same?32:0)+(exact?12:0)+(artist?24:0)+(hits?9:0)-(mismatch?18:0)-Math.min(45,delta??10)
 return {score,exact,same,short,artist,delta,mismatch}
}
async function lyricCandidates(video,q,byWords,initial,signal){
 const options=initial&&!byWords?songQueries(video):[q]
 const rows=new Map()
 let reached=false
 for(const key of options.length?options:[q]){
  signal.throwIfAborted()
  try{
   const response=await fetch('/find?q='+encodeURIComponent(key)+'&lyric='+Number(byWords),{signal})
   if(!response.ok)continue
   const data=await response.json()
   if(!Array.isArray(data))continue
   reached=true
   for(const x of data){
    if(!x?.id||!x.title)continue
    const info=recordingEvidence(video,x,byWords?'':key)
    if(!rows.has(x.id)||rows.get(x.id).info.score<info.score)rows.set(x.id,{x,info})
   }
   if(byWords||[...rows.values()].some(({info:i})=>i.same||i.exact&&(i.artist||i.delta!=null&&i.delta<=5)))break
  }catch{signal.throwIfAborted()}
 }
 if(!reached)throw Error('Catalogue unavailable')
 return [...rows.values()].sort((a,b)=>b.info.score-a.info.score).slice(0,30)
}
async function getWords(id,signal){
 if(!id)return {}
 const res=await fetch('/lyrics/'+id+'?reading=1',{signal})
 if(!res.ok)return {}
 const body=await res.text()
 const words=body.trim().startsWith('{')?JSON.parse(body):{lrc:body}
 words.lrc=normalizeLrc(words.lrc)
 if(words.reading)words.reading=normalizeLrc(words.reading)
 const lines=parse(words.lrc)
 if(!lines.some(([,v])=>v&&!/^(?:纯音乐|純音樂|此歌曲为纯音乐|暂无歌词|instrumental$)/i.test(v)))return {}
 return {...words,lyricId:id}
}
async function versions(song,signal){
 const term=songTerm(song),terms=songQueries(song)
 const title=normSong(song.title)
 const bad=/翻唱|改编|改編|混剪|remix|reaction|cover|伴奏|鼓谱|钢琴|ピアノ|instrumental|guitar|live版|现场|演奏/i
 const rows=await Promise.all(terms.map(q=>fetch('/find?q='+encodeURIComponent(q),{signal}).then(r=>r.json()).catch(()=>[])))
 const matches=[],seen=new Set()
 for(const x of rows.flat()){
  if(!x?.id||!x.duration||!x.title||seen.has(x.id))continue
  seen.add(x.id)
  const clean=normSong(x.title)
  const {short,artist,exact,same,delta,mismatch}=recordingEvidence(song,x,term)
  if(!exact&&!same&&!(artist&&short.length>=2&&title.includes(short)))continue
  if(!artist&&(short.length<2||!same&&short.length<3))continue
  if(mismatch||!Number.isFinite(delta)||delta>(artist?10:4)||bad.test(x.title)&&!bad.test(song.title))continue
  const score=(artist?16:0)+(exact?10:0)+(same?4:0)+Math.min(clean.length,12)*.55-delta
  matches.push({...x,score,artistHit:artist,delta,short})
 }
 matches.sort((x,y)=>y.score-x.score)
 const best=matches[0]
 if(!best||!best.artistHit&&matches.some(x=>x.artist!==best.artist&&x.score>best.score-1))return []
 // A different performance may have the same title but very different phrasing.
 return matches.filter(x=>x.short===best.short&&x.artist===best.artist).slice(0,3)
}
async function autoWords(song,signal){
 const choices=await versions(song,signal)
 for(const match of choices){
  signal.throwIfAborted()
  const result=await getWords(match.id,signal).catch(()=>({}))
  if(result.lrc)return {match,...result}
 }
 return {match:choices[0]}
}
async function videoMaterials(song,fb,signal,manual){
 const timed=AbortSignal.any([signal,AbortSignal.timeout(13500)])
 const words=manual||song.skipLyrics||song.lrc?Promise.resolve({}):autoWords(song,timed).catch(()=>({}))
 const audio=song.bv&&!song.onlyVideo&&!manual
  ?fetch('/bili-audio/'+song.bv,{method:'POST',headers:{'x-echo':'song'},signal:AbortSignal.any([signal,AbortSignal.timeout(song.duration>1200?58000:23000)])}).then(r=>r.ok?r.json():null).catch(()=>null):null
 const track=await audio
 // When audio is already playable, finish slow lyric lookups behind the queue.
 const {match,...lyrics}=await (track?.file||!song.bv?Promise.race([words,new Promise(resolve=>setTimeout(()=>resolve({}),1800))]):words)
 if(!lyrics.lrc&&!song.lrc&&!song.skipLyrics&&!manual){
  const bv=song.bv
  pendingWords.set(song,words.then(async ({match,...data})=>{
   if(data.lrc||!bv||signal.aborted)return data
   return captionLyrics(await videoCaptions(bv))
  }).catch(()=>({})))
 }
 signal.throwIfAborted()
 if(lyrics.lrc)Object.assign(song,lyrics)
 if(track?.file){
  song.file=track.file;song.biliAudio=song.biliMV=song.bv;song.duration=track.duration
  delete song.bv
  return
 }
 // Only a verified, full-length alternative may drive the MV in place of its own audio.
 const id=song.paired||(match?.artistHit&&match.delta<2&&!/翻唱|cover|remix|live|伴奏|现场/i.test(song.title)&&match.id)
 if(song.bv&&id&&!manual&&!song.onlyVideo)try{
  const res=await fetch('/music/'+id,{priority:fb.priority||'auto',signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])})
  if(res.ok){
   const blob=await res.blob(),duration=await durationOf(blob)
   if(Math.abs(duration-song.duration)<=2){
    song.id=id;song.biliMV=song.bv;delete song.bv;song.duration=duration
    return blob
   }
  }
 }catch{signal.throwIfAborted()}
}
async function songArt(x,signal){
 if(x.pic||!x.id)return x.pic
 try{
  const res=await fetch('/find?q='+x.id,{signal:AbortSignal.any([signal,AbortSignal.timeout(3700)])})
  return (await res.json()).find(item=>item.id===x.id)?.pic
 }catch{}
}

// Queue tickets are immutable. Late results can fill only their own empty row.
const pendingWords=new WeakMap()
async function finishWords(song,uid,code){
 const pending=pendingWords.get(song)
 if(!pending||!uid)return
 const words=await pending
 if(words.lrc&&s.connected&&a.code===code)s.emit('autoWords',uid,words)
}
