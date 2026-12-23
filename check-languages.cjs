const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const {captions}=require('./watch-catalog')
const split=vm.runInNewContext(fs.readFileSync('public/lyric-timing.js','utf8')+'\nlyricUnits')
const bv='BV1234567890'
const tracks=['ai-zh','en','ja','fr-FR','ai-ru'].map(lan=>({lan,subtitle_url:'https://i0.hdslb.com/bfs/subtitle/'+lan+'.json'}))
const get=async url=>url.includes('bvid')?{data:{bvid:bv,aid:10,pages:[{cid:20,duration:100}]}}:{code:0,data:{subtitle:{subtitles:tracks}}}
const words={fr:'L’été français, cœur',ru:'Привет, ёжик!'}
async function test(){
 const old=global.fetch
 try{
  global.fetch=async url=>Response.json({body:[{from:2,to:4,content:words[url.pathname.includes('fr-')?'fr':'ru']}]})
  for(const lang of ['fr','ru']){
   const r=await captions(bv,1,get,lang)
   assert.equal(r.code,lang);assert.equal(r.cues[0][2],words[lang]);assert.equal(r.ai,lang==='ru')
   assert.deepEqual(r.available,['fr','ru'])
  }
  assert.equal((await captions(bv,1,get)).language,'ai-zh')
  tracks.pop()
  assert.equal((await captions(bv,1,get,'ru')).cues,undefined)
 }finally{global.fetch=old}
 assert.equal(split(words.fr).map(u=>u.word).join('|'),'L’été|français|cœur')
 assert.equal(split(words.ru).map(u=>u.word).join('|'),'Привет|ёжик')
 console.log('FR/RU tracks, negative selection, Unicode words OK')
}
test()
