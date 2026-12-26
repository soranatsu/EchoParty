// Deterministic one-way asymmetry and loss, without any system clock changes.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const source=fs.readFileSync('public/room-time.js','utf8')+'\nroomTime'
let now=0,answer,request
const base=1_770_000_000_000
const ch={bufferedAmount:0,readyState:'open',send(raw){request=raw}}
const room={code:'local',owner:'host',people:['host','listener','other']}
const shared={latest:room,peers:new Map([['host',{control:ch}]])}
const s={connected:true,timeout:()=>({emit:(op,cb)=>{answer=cb}})}
const time=vm.runInNewContext(source,{performance:{timeOrigin:base,now:()=>now},s,hall:{shared},me:'listener'})
const skew=()=>Math.round(time.clock()-base-now)
const echo=(delay=18,err=0)=>{
 const pkt='ep-time!'+request.slice(8)+' '+(base+now+delay/2+err)
 now+=delay
 assert(time.directMessage('host',ch,pkt))
 return pkt
}
time.ping()
const pkt=echo()
now=800;answer(null,base+600)
assert.equal(skew(),200)
assert(time.directMessage('host',ch,pkt))
assert.equal(skew(),200)
time.probe()
assert(time.directMessage('other',ch,pkt))
echo(20)
assert.equal(time.metrics().rtt,800)
assert.equal(time.metrics().directRtt,18)
assert.equal(skew(),0)
assert(Math.abs(time.age(base+now-25)-.025)<.001)
assert.equal(time.capture({currentTime:2},1.95),base+now-50)
ch.readyState='closed';assert.equal(skew(),200)
ch.readyState='open';room.reconnecting=['host'];assert.equal(skew(),200)
room.reconnecting=[];now+=17000;assert.equal(skew(),200)
// Two matching samples outside the room's offset range must not affect playback.
for(let i=0;i<2;i++){time.probe();echo(21,2200);now+=250}
assert.equal(skew(),200)
assert(!time.directMessage('host',ch,'["ktv",{}]'))
for(let i=0;i<2;i++){time.probe();echo();now+=250}
assert.equal(skew(),0)
room.code='another';assert.equal(skew(),200)
s.connected=false;assert.equal(time.metrics().directRtt,undefined)
console.log('800 ms room clock, 600/200 path, 18 ms direct · listener skew 200 → 0 ms, fallback and invalid samples OK')
