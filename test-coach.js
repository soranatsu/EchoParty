const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const m={};vm.createContext(m);vm.runInContext(fs.readFileSync('public/coach.js','utf8'),m)
let rows=[]
for(let i=0;i<100;i++){
 const x=new Float32Array(2048)
 const level=i<40?.1:i<52?0:.4
 for(let j=0;j<x.length;j++)x[j]=level*(Math.sin(j*2*Math.PI*220/48000)+.5*Math.sin(j*2*Math.PI*440/48000))
 rows.push(m.measureVoice(x,level?220:0,48000,i*2048/48000))
}
let d=m.describeVoice(rows,[])
assert(Math.abs(d.range-12.04)<.25)
assert(Math.abs(d.h12-6.02)<.1)
assert.equal(d.gaps.length,1)
assert.equal(m.nearest(rows[0],Array(3).fill(rows[0])),-1)
assert.equal(m.describeVoice(rows.slice(40,52),[]),null)
console.log('Two-level harmonic test',d.range,d.h12,d.gaps)
