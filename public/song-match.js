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
 const name=quoted?.replace(/\s*\([^)]*[\u3040-\u30ff][^)]*\)\s*$/u,'').trim()||clean
 return name.replace(/\([^)]*(?:ver\.?|version|official|版|MV|live)[^)]*\)|\.(?:mp[34]|wav|ogg|flac|m4a|webm)$|\b(?:official|music video|MV|PV|KTV|HD|4K)\b|伴奏|卡拉OK|高清|字幕|原版|消音|完整版/gi,' ').split(/\s*[/|]\s*/)[0].replace(/\s+/g,' ').trim().slice(0,75)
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
 const term=songTerm(song),query=song.searchTitle?.trim()
 const terms=[term,query,term.split(/\s+[-–—]\s+/).pop()].filter(q=>q&&!/BV[\da-z]{10}|https?:/i.test(q))
 const title=normSong(song.title),full=title+normSong(song.artist)
 const bad=/翻唱|改编|改編|混剪|remix|reaction|cover|伴奏|鼓谱|钢琴|ピアノ|instrumental|guitar|live版|现场|演奏/i
 const rows=await Promise.all([...new Set(terms)].slice(0,3).map(q=>fetch('/find?q='+encodeURIComponent(q),{signal}).then(r=>r.json()).catch(()=>[])))
 const matches=[],seen=new Set()
 for(const x of rows.flat()){
  if(!x?.id||!x.duration||!x.title||seen.has(x.id))continue
  seen.add(x.id)
  const clean=normSong(x.title),short=normSong(x.title.replace(/\s*[(（].*?[)）]\s*/g,''))
  const artist=String(x.artist||'').split(' / ').map(normSong).some(k=>k.length>=2&&full.includes(k))
  const exact=!!clean&&title.includes(clean),same=short===normSong(term)
  if(!exact&&!same&&!(artist&&short.length>=2&&title.includes(short)))continue
  if(!artist&&(short.length<2||!same&&short.length<3))continue
  const delta=Math.abs(x.duration-song.duration)
  if(!Number.isFinite(delta)||delta>(artist?10:4)||bad.test(x.title)&&!bad.test(song.title))continue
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
