;(()=>{
 const F=window.Vex.Flow
 const pitch=n=>['c','c#','d','d#','e','f','f#','g','g#','a','a#','b'][n%12]+'/'+(Math.floor(n/12)-1)
 function measures(db,marks,duration,bpm,auto){
  const list=[],end=Math.max(duration,.01)
  const base=60/(bpm||db.bpm||120)
  const beats=auto?db.beats||[]:[]
  let t=0,j=0
  const until=marks[0]?.start??end
  function add(start,stop,num,den,points,accents=[]){
   if(stop-start>.0001)list.push({start,stop,num,den,points,accents,following:stop<end-.0001})
  }
  if(beats.length>1&&beats[0]>.04&&until>0){
   add(0,Math.min(until,beats[0]),1,4,[0,beats[0]])
   t=beats[0]
  }
  while(t<until-.001){
   const step=beats[j+1]>beats[j]?beats[j+1]-beats[j]:base
   const points=[t]
   for(let k=1;k<=4;k++)points.push(beats[j+k]>points[k-1]?beats[j+k]:points[k-1]+step)
   add(t,Math.min(until,points[4]),4,4,points)
   t=points[4];j+=4
  }
  for(const [i,m] of marks.entries()){
   const limit=marks[i+1]?.start??end,step=240/m.bpm/m.den
   if(!(m.num>0&&m.num<=16&&[4,8,16].includes(m.den)&&Number.isFinite(step)&&step>=.04))continue
   for(t=m.start;t<limit-.001;t+=m.num*step)
    add(t,Math.min(limit,t+m.num*step),m.num,m.den,Array.from({length:m.num+1},(_,i)=>t+i*step),m.accents)
  }
  return list
 }
 // Standard lead-sheet chord names. A loaded project may contain arbitrary text,
 // so validate the complete symbol before rendering or serializing to MusicXML.
 const types={'':'major',m:'minor',5:'power',7:'dominant',m7:'minor-seventh',maj7:'major-seventh',sus4:'suspended-fourth',sus2:'suspended-second',dim:'diminished',aug:'augmented'}
 function harmonies(changes,bar,shift){
  const names=['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B']
  function transpose(ch){
   if(!ch||!(shift%12))return ch
   const pc={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[ch[0]]+({b:-1,'#':1}[ch[1]]||0)
   return names[(pc+shift+12)%12]
  }
  const out=new Map()
  for(const [begin,end,symbol] of changes||[]){
   if(begin>=bar.stop||end<=bar.start)continue
   const m=/^([A-G][b#]?)(maj7|m7|sus2|sus4|aug|dim|m|7|5)?(?:\/([A-G][b#]?))?$/.exec(symbol)
   if(!m)continue
   const time=Math.max(bar.start,begin),root=transpose(m[1]),suffix=m[2]||'',bass=transpose(m[3])
   const tick=Math.min(bar.num*16/bar.den-1,Math.max(0,quantize(time,bar)))
   out.set(tick,{tick,time,root,bass,kind:types[suffix],name:root+suffix+(bass?'/'+bass:'')})
  }
  return [...out.values()].sort((a,b)=>a.tick-b.tick)
 }
 function chordXml({root,bass,kind,tick}){
  const degree=(type,note)=>'<'+type+'><'+type+'-step>'+note[0]+'</'+type+'-step>'+
   (note[1]?'<'+type+'-alter>'+(note[1]==='#'?1:-1)+'</'+type+'-alter>':'')+'</'+type+'>'
  return '<harmony placement="above">'+degree('root',root)+'<kind>'+kind+'</kind>'+
   (bass?degree('bass',bass):'')+(tick?'<offset>'+tick+'</offset>':'')+'</harmony>'
 }
 function labelChords(host,chords,points,width){
  const svg=host.querySelector('svg')
  let edge=0
  for(const ch of chords){
   const i=Math.max(0,points.findLastIndex(([time])=>time<=ch.time))
   const [t,x]=points[i],[u,y]=points[i+1]||[t+1,x]
   const target=x+Math.max(0,Math.min(1,(ch.time-t)/(u-t)))*(y-x)
   const label=document.createElementNS(svg.namespaceURI,'text')
   label.setAttribute('class','chordSymbol')
   label.setAttribute('style','font:600 16px Arial,sans-serif;fill:#16353d')
   label.setAttribute('y','19')
   label.textContent=ch.name
   svg.append(label)
   const size=label.getComputedTextLength()
   const left=Math.max(4,Math.min(target-3,width-8-size))
   if(left<edge){label.remove();continue}
   label.setAttribute('x',String(left))
   edge=left+size+9
  }
 }
 function quantize(time,bar){
  let i=0
  while(i+2<bar.points.length&&bar.points[i+1]<=time)i++
  return Math.round((i+(time-bar.points[i])/(bar.points[i+1]-bar.points[i]))*16/bar.den)
 }
 // Rows keep their identity across cells. A new attack only replaces a note
 // on the same string (or pitch); overlapping tones sustain independently.
 const dotted=len=>len===3||len===6||len===12
 const plain=len=>dotted(len)?len*2/3:len
 // A single string cannot sound two frets at once. Trim overlapping tails
 // across measure boundaries without mutating the editable analysis.
 function damp(rows,tab){
  const tones=new Map(),out=[]
  for(const r of rows){
   const id=tab?r[3]:r[2],idx=tones.get(id)
   if(idx!==undefined){
    const previous=out[idx],len=r[0]-previous[0]
    if(len===0){out[idx]=r;continue}
    if(len>0&&len<previous[1]){out[idx]=previous.slice();out[idx][1]=len}
   }
   tones.set(id,out.length);out.push(r)
  }
  return out
 }
 function groupNotes(rows,bar,filter,tab,drum=false){
  const unit=16/bar.den,count=unit*bar.num
  const grid=Array.from({length:count},()=>new Map())
  const pulse=bar.den===8&&bar.num%3===0?6:Math.min(4,count)
  const boundaries=bar.accents?.length>1?[...bar.accents.map(v=>v*unit),count]:null
  for(const r of rows){
   if(r[0]>=bar.stop)break
   if(r[0]+r[1]<=bar.start+.000001||drum&&r[0]<bar.start||!filter(r))continue
   const start=Math.max(0,Math.min(count-1,quantize(r[0],bar)))
   const stop=Math.max(start+1,Math.min(count,quantize(r[0]+r[1],bar)))
   const id=tab?r[3]:r[2]
   if(drum){grid[start].set(id,r);continue}
   // A retrigger damps the previous tone, including a tail from another bar.
   for(let i=start;i<count&&(i<stop||grid[i].has(id));i++){
    if(i<stop)grid[i].set(id,r)
    else grid[i].delete(id)
   }
  }
  const events=[]
  for(let i=0;i<count;){
   const here=grid[i]
   const chord=[...here.values()].sort((a,b)=>a[2]-b[2])
   let end=i+1
   if(drum&&chord.length){
    // A drum transient is shorter than its rhythmic figure. Notate to the
    // next onset or pulse, without inventing tied or duplicate drum hits.
    const edge=boundaries?.find(v=>v>i)??Math.min(count,i+pulse-i%pulse)
    while(end<edge&&!grid[end].size)end++
   }else{
    while(end<count&&grid[end].size===here.size&&chord.every(r=>grid[end].get(tab?r[3]:r[2])===r))end++
   }
   while(i<end){
    const len=[16,12,8,6,4,3,2,1].find(k=>k<=end-i&&
     (dotted(k)?(i%k===0&&pulse%k===0||k===end-i&&i%(plain(k)*2)===0):i%k===0))
    events.push({i,chord,len})
    i+=len
    if(drum&&chord.length)break
   }
  }
  for(const [i,event] of events.entries()){
   const prev=events[i-1],next=events[i+1]
   event.from=[];event.to=[]
   if(!drum)for(const [j,r] of event.chord.entries()){
    const k=prev?.chord.indexOf(r)
    if(k>=0)event.from.push([k,j])
    if(!prev&&r[0]<bar.start)event.from.push([-1,j])
    if(!next&&r[0]+r[1]>bar.stop+.000001&&bar.following)event.to.push(j)
   }
  }
  return events
 }
 function rowHeight(part,key,changes){
  const pair=part.clef==='grand'||['guitar','left','right','bass'].includes(key)
  return (changes?.length?24:0)+(pair?(part.strings===7?325:302):176)
 }
 function render(host,bar,rows,part,key,width,number,changes){
  const tab=['guitar','left','right','bass'].includes(key),drum=key==='drums'
  if(!drum)rows=damp(rows,tab)
  const pair=part.clef==='grand'||tab
  const top=part.clef==='grand'?'treble':part.clef
  const symbols=harmonies(changes,bar,part.shift)
  const pad=changes?.length?24:0
  const y=30+pad,second=(tab?137:151)+pad
  const data=groupNotes(rows,bar,r=>!pair||tab||r[2]>=60,tab,drum)
  const lower=!tab&&pair?groupNotes(rows,bar,r=>r[2]<60,false):[]
  const w=Math.max(width,172+Math.max(data.length,lower.length)*39)
  const renderer=new F.Renderer(host,F.Renderer.Backends.SVG)
  renderer.resize(w,rowHeight(part,key,changes))
  const ctx=renderer.getContext()
  const x=28,span=w-48
  const upper=new F.Stave(x,y,span).addClef(top,'default',tab?'8vb':undefined).addTimeSignature(bar.num+'/'+bar.den).setMeasure(number)
  const bottom=tab?new F.TabStave(x,second,span,{num_lines:part.strings||(key==='bass'?4:6)}).addClef('tab',key==='bass'?'small':'default'):pair?new F.Stave(x,second,span).addClef('bass').addTimeSignature(bar.num+'/'+bar.den):null
  const start=Math.max(upper.getNoteStartX(),bottom?.getNoteStartX()||0)
  for(const st of [upper,bottom].filter(Boolean))st.setNoteStartX(start).setContext(ctx).draw()
  if(bottom)for(const type of [tab?'BRACKET':'BRACE','SINGLE_LEFT','SINGLE_RIGHT'])
   new F.StaveConnector(upper,bottom).setType(F.StaveConnector.type[type]).setContext(ctx).draw()
  const voices=[],beams=[],ties=[],marks=[]
  const formatter=new F.Formatter()
  function add(events,stave,clef,isTab){
   const notes=[]
   for(const ev of events){
    const duration=String(16/plain(ev.len))+(dotted(ev.len)?'d':''),chord=ev.chord
    let note
    if(isTab){
     note=chord.length?new F.TabNote({positions:chord.map(r=>({str:r[3]+1,fret:r[4]})),duration}):new F.GhostNote({duration})
     if(chord.length&&chord.some(r=>r[5]))note.addModifier(new F.Annotation(chord.map(r=>r[5]).filter(Boolean).join(' ')).setFont('Arial',11),0)
    }else{
     const keys=chord.map(r=>drum?(r[2]===42?'g/5/x2':r[2]===38?'c/5':'f/4'):pitch(r[2]+part.shift))
     note=new F.StaveNote({keys:keys.length?keys:[clef==='bass'?'d/3':'b/4'],duration:duration+(keys.length?'':'r'),clef,auto_stem:true})
     if(dotted(ev.len))F.Dot.buildAndAttach([note],{all:true})
     if(ev.from.length){
      const last=ev.from.map(pair=>pair[1])
      ties.push(new F.StaveTie({first_note:notes.at(-1)||null,last_note:note,first_indices:notes.length?ev.from.map(pair=>pair[0]):last,last_indices:last}))
     }
     if(ev.to.length)ties.push(new F.StaveTie({first_note:note,last_note:null,first_indices:ev.to,last_indices:ev.to}))
    }
    notes.push(note);marks.push([ev.i,note])
   }
   const voice=new F.Voice({num_beats:bar.num,beat_value:bar.den}).addTickables(notes)
   if(!isTab){
    if(!drum)F.Accidental.applyAccidentals([voice],'C')
    const cuts=bar.accents.length>1&&bar.accents[0]===0&&bar.accents.every((v,i)=>Number.isInteger(v)&&v>=0&&v<bar.num&&(!i||v>bar.accents[i-1]))?[...bar.accents,bar.num]:null
    const groups=cuts?cuts.slice(1).map((v,i)=>new F.Fraction(v-cuts[i],bar.den)):F.Beam.getDefaultBeamGroups(bar.num+'/'+bar.den)
    beams.push(...F.Beam.generateBeams(notes,{groups}))
   }
   voices.push([voice,stave]);formatter.joinVoices([voice])
  }
  add(data,upper,top,false)
  if(bottom)add(tab?data:lower,bottom,'bass',tab)
  formatter.format(voices.map(v=>v[0]),w-start-45)
  for(const [v,st] of voices)v.draw(ctx,st)
  for(const mark of [...beams,...ties])mark.setContext(ctx).draw()
  const points=new Map()
  for(const [tick,n] of marks){
   const pos=tick*bar.den/16,i=Math.floor(pos)
   points.set(bar.points[i]+(pos-i)*(bar.points[i+1]-bar.points[i]),n.getAbsoluteX())
  }
  points.set(bar.points.at(-1),w-20)
  const timeline=[...points.entries()].sort((a,b)=>a[0]-b[0])
  if(symbols.length)labelChords(host,symbols,timeline,w)
  return timeline
 }

 function xml(bars,rows,part,key,tune,changes){
  const grand=part.clef==='grand',drums=key==='drums'
  if(!drums)rows=damp(rows,!!tune)
  const names={36:'Bass Drum',38:'Snare',42:'Closed Hi-Hat'}
  const val=n=>{
   const [letter,octave]=pitch(n).split('/')
   return '<step>'+letter[0].toUpperCase()+'</step>'+(letter.length>1?'<alter>1</alter>':'')+'<octave>'+octave+'</octave>'
  }
  const clef=(name,index)=>'<clef number="'+index+'"><sign>'+({bass:'F',treble:'G',alto:'C',percussion:'percussion',tab:'TAB'})[name]+'</sign><line>'+({bass:4,treble:2,alto:3,percussion:2,tab:Math.max(3,(tune?.length||6)-1)})[name]+'</line>'+(tune&&index===1?'<clef-octave-change>-1</clef-octave-change>':'')+'</clef>'
  let out='<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>'+({guitar:'Guitar',left:'Guitar I',right:'Guitar II',bass:'Bass',piano:'Piano',vocals:'Voice',harmony:'Harmony',strings:'Strings',synth:'Synth',pad:'Pad',other:'Other',drums:'Drums'})[key]+'</part-name>'
  if(drums){
   for(const n of Object.keys(names))out+='<score-instrument id="P1-I'+n+'"><instrument-name>'+names[n]+'</instrument-name></score-instrument>'
   for(const n of Object.keys(names))out+='<midi-instrument id="P1-I'+n+'"><midi-channel>10</midi-channel><midi-unpitched>'+(+n+1)+'</midi-unpitched></midi-instrument>'
  }
  out+='</score-part></part-list><part id="P1">'
  let cursor=0
  for(const [index,bar] of bars.entries()){
   const {num,den,start,stop}=bar
   while(cursor<rows.length&&rows[cursor][0]+rows[cursor][1]<=start)cursor++
   let last=cursor
   while(last<rows.length&&rows[last][0]<stop)last++
   const chunk=rows.slice(cursor,last)
   out+='<measure number="'+(index+1)+'"><attributes><divisions>4</divisions><time><beats>'+num+'</beats><beat-type>'+den+'</beat-type></time>'
   if(!index){
    if(tune||grand)out+='<staves>2</staves>'
    out+=clef(grand?'treble':part.clef,1)
    if(grand)out+=clef('bass',2)
    if(tune){
     out+=clef('tab',2)+'<staff-details number="2"><staff-lines>'+tune.length+'</staff-lines>'
     for(const [i,n] of [...tune].reverse().entries())out+='<staff-tuning line="'+(i+1)+'">'+val(n).replace(/<(\/?)(step|octave|alter)>/g,'<$1tuning-$2>')+'</staff-tuning>'
     out+='</staff-details>'
    }else if(part.shift)out+='<transpose><diatonic>'+({2:-1,7:-4,9:-5,14:-1})[part.shift]+'</diatonic><chromatic>'+(-part.shift%12)+'</chromatic>'+(part.shift>11?'<octave-change>-1</octave-change>':'')+'</transpose>'
   }
   const speed=60*num*4/den/(bar.points.at(-1)-start)
   out+='</attributes><direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>'+Math.round(speed)+'</per-minute></metronome></direction-type><sound tempo="'+speed.toFixed(2)+'"/></direction>'
   for(const symbol of harmonies(changes,bar,part.shift))out+=chordXml(symbol)
   for(let staff=1;staff<=(grand||tune?2:1);staff++){
    if(staff===2)out+='<backup><duration>'+num*16/den+'</duration></backup>'
    const events=groupNotes(chunk,bar,r=>!grand||((r[2]>=60)===(staff===1)),!!tune,drums)
    for(const [i,e] of events.entries()){
     for(const [j,row] of (e.chord.length?e.chord:[null]).entries()){
      const prev=e.from.some(pair=>pair[1]===j)&&(e.i>0||index>0)
      const repeat=events[i+1]?.from.some(pair=>pair[0]===j)||index+1<bars.length&&e.to.includes(j)
      const n=row?.[2]
      out+='<note>'+(j?'<chord/>':'')
      if(!row)out+='<rest/>'
      else if(drums)out+='<unpitched><display-step>'+({42:'G',38:'C',36:'F'})[n]+'</display-step><display-octave>'+(n===36?4:5)+'</display-octave></unpitched>'
      else out+='<pitch>'+val(n+(staff===2&&tune?0:part.shift))+'</pitch>'
      out+='<duration>'+e.len+'</duration>'
      if(prev)out+='<tie type="stop"/>'
      if(repeat)out+='<tie type="start"/>'
      if(drums&&row)out+='<instrument id="P1-I'+n+'"/>'
      out+='<voice>'+staff+'</voice><type>'+({1:'16th',2:'eighth',4:'quarter',8:'half',16:'whole'})[plain(e.len)]+'</type>'+(dotted(e.len)?'<dot/>':'')
      if(drums&&n===42)out+='<notehead>x</notehead>'
      if(grand||tune)out+='<staff>'+staff+'</staff>'
      if(prev||repeat||(tune&&row)){
       out+='<notations>'+(prev?'<tied type="stop"/>':'')+(repeat?'<tied type="start"/>':'')
       if(tune&&row)out+='<technical><string>'+(row[3]+1)+'</string><fret>'+row[4]+'</fret></technical>'
       out+='</notations>'
      }
      out+='</note>'
     }
    }
   }
   out+='</measure>'
  }
  return out+'</part></score-partwise>'
 }
 // Combine generated parts at the score-partwise level, with one global
 // tempo track, one set of chord changes and distinct percussion IDs.
 function ensemble(bars,parts,changes){
  if(!bars.length||!parts.length)throw Error('No scored parts')
  const headers=[],voices=[]
  for(const [i,{rows,profile,key,tune}] of parts.entries()){
   const id='P'+(i+1)
   const one=xml(bars,rows,profile,key,tune,i?null:changes).replaceAll('id="P1','id="'+id)
   headers.push(one.slice(one.indexOf('<score-part id='),one.indexOf('</part-list>')))
   let part=one.slice(one.indexOf('<part id='),one.indexOf('</score-partwise>'))
   if(i)part=part.replace(/<direction>.*?<\/direction>/g,'')
   voices.push(part)
  }
  return '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list>'+headers.join('')+'</part-list>'+voices.join('')+'</score-partwise>'
 }
 window.EchoNotation={render,rowHeight,measures,xml,ensemble}
})()
