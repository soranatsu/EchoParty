// Generate a local exercise, use the real download buttons and parse both files.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs')
Object.assign(process.env,{BIND:'127.0.0.1',PORT:'16874',TLS_PORT:'16875',TESTING:'1'})
function exercise(){
 const wav=fs.readFileSync(require('./test-fixtures.cjs').tone)
 const g=[[.5,.5,64,0,0]]
 const notes={guitar:g,left:g,right:[[1,.5,59,1,0]],bass:[[0,1.5,40,1,2],[1,.75,40,1,2]],
  drums:[[.5,.5,38]],piano:[[.5,3,64],[.5,3,52]],strings:[[3,1,72]],synth:[[1,1,60]],pad:[[1,1,60]],vocals:[],other:[],harmony:[]}
 const db={extendedMix:true,guitars:{mode:'roles'},stereo:.53,bpm:120,tempo:[[0,120],[1,60],[3,103]],meters:[],beats:[],chords:[]}
 for(const k of Object.keys(notes))db[k]=notes[k].length?-18:-103
 const changes=[{start:2,bpm:150,num:7,den:8,meter:'7/8 (2+2+3)',accents:[0,2,4]},
  {start:3.4,bpm:120,num:5,den:4,meter:'5/4 (3+2)',accents:[0,3]}]
 const tracks=Array(11).fill(wav)
 const data=Buffer.from(JSON.stringify({title:'MIDI test',db,notes,changes,bpm:120,auto:true,A:null,B:null,splitMode:true,
  tally:{hit:0,miss:0,wrong:0,partial:0},time:0,key:'bass',settings:['1','8','0','0'],
  mixer:tracks.map(()=>[.8,false,false]),sizes:tracks.map(t=>t.length)}))
 const header=Buffer.alloc(12)
 header.write('ECHOBND1');header.writeUInt32LE(data.length,8)
 return Buffer.concat([header,data,...tracks])
}
function parse(b){
 assert.equal(b.toString('ascii',0,4),'MThd')
 assert.equal(b.readUInt32BE(4),6);assert.equal(b.readUInt16BE(12),960)
 const tracks=[],format=b.readUInt16BE(8),count=b.readUInt16BE(10)
 let i=14
 function read(){
  let x=0
  for(let j=0;j<4;j++){
   const v=b[i++];x=x*128+(v&127)
   if(v<128)return x
  }
  assert.fail('Invalid VLQ')
 }
 for(let j=0;j<count;j++){
  assert.equal(b.toString('ascii',i,i+4),'MTrk')
  const end=i+8+b.readUInt32BE(i+4)
  i+=8
  let t=0
  const track={events:[],meta:[]}
  while(i<end){
   t+=read()
   const cmd=b[i++]
   if(cmd===255){
    const kind=b[i++],size=read(),body=b.subarray(i,i+size)
    i+=size
    if(kind===3)track.name=body.toString()
    if(kind===47){assert.equal(i,end);track.end=t}
    if([81,88,6].includes(kind))track.meta.push([t,kind,kind===6?body.toString():kind===81?body.readUIntBE(0,3):[body[0],2**body[1]]])
   }else{
    assert([8,9,12].includes(cmd>>4))
    const channel=cmd&15
    if(track.channel===undefined)track.channel=channel
    assert.equal(channel,track.channel)
    if(cmd>>4===12)track.program=b[i++]
    else {track.events.push([t,cmd>>4,b[i++]]);i++}
   }
  }
  assert.equal(i,end)
  tracks.push(track)
 }
 assert.equal(i,b.length)
 return {format,tracks}
}
;(async()=>{
 await require('./server')
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const p=await browser.newPage({viewport:{width:1440,height:970}})
  p.setDefaultTimeout(6500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:16874/')?r.continue():r.abort())
  await p.goto('http://127.0.0.1:16874/')
  await p.waitForFunction(()=>typeof t!=='undefined'&&t?.demo&&window.openPractice)
  await p.click('#bandRoom')
  await p.setInputFiles('#bandProjectFile',{name:'control.echoband',mimeType:'application/octet-stream',buffer:exercise()})
  await p.waitForSelector('#bandInk svg')
  await p.selectOption('#bandInstrument','bass')
  const get=async sel=>{
   const [download]=await Promise.all([p.waitForEvent('download'),p.click(sel)])
   assert.equal(await download.failure(),null)
   return fs.readFileSync(await download.path())
  }
  const single=parse(await get('#bandMidi')),multi=parse(await get('#bandScoreMidi'))
  assert.equal(single.format,0);assert.equal(single.tracks.length,1)
  assert.equal(multi.format,1)
  const tracks=Object.fromEntries(multi.tracks.map(t=>[t.name,t]))
  assert.deepEqual(Object.keys(tracks).sort(),['Tempo','Lead guitar','Rhythm guitar','Piano','Bass','Drums','Synth','Strings'].sort())
  const instruments=multi.tracks.slice(1)
  assert.equal(new Set(instruments.map(t=>t.channel)).size,instruments.length)
  assert.equal(tracks.Drums.channel,9);assert.equal(tracks.Bass.program,33)
  assert.equal(tracks.Strings.program,48)
  assert.deepEqual(single.tracks[0].meta,tracks.Tempo.meta)
  assert.deepEqual(tracks.Tempo.meta,[[0,81,500000],[0,88,[4,4]],[1920,81,1000000],
   [2880,81,400000],[2880,88,[7,8]],[2880,6,'7/8 (2+2+3)'],[6240,81,500000],[6240,88,[5,4]],[6240,6,'5/4 (3+2)']])
  assert.deepEqual(tracks.Bass.events,[[0,9,40],[1920,8,40],[1920,9,40],[2640,8,40]])
  assert.deepEqual(single.tracks[0].events,tracks.Bass.events)
  assert.deepEqual(tracks.Piano.events.map(e=>e[0]),[960,960,6432,6432])
  assert(multi.tracks.every(t=>t.end===7392))
  const xml=(await get('#bandScoreXML')).toString()
  assert.equal((xml.match(/<score-part /g)||[]).length,instruments.length)
  if(process.env.CHECK_LAYOUT)for(const [width,height] of [[1440,970],[1024,768],[840,630]]){
   await p.setViewportSize({width,height})
   await p.locator('#bandScoreMidi').scrollIntoViewIfNeeded()
   await p.waitForTimeout(200)
   await p.screenshot({path:'dev/rev127/midi-'+width+'.png'})
  }
  await p.click('details:has(> #bandSplit) > summary')
  await p.click('#bandSplit')
  const combined=parse(await get('#bandScoreMidi')).tracks.map(t=>t.name)
  assert(combined.includes('Guitar')&&!combined.some(s=>s.endsWith(' guitar')))
  assert.deepEqual(errors,[])
  console.log('Type 0 + 1, seven parts, 7/8 and 5/4, tempo changes, retrigger, XML parity and guitar split passed.')
 }finally{await browser.close()}
})().then(()=>process.exit(0),e=>{console.error(e.stack?.slice(0,1100));process.exit(1)})
