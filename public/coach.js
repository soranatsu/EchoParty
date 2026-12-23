// Relative descriptors from the uncompressed microphone input, before transport.
let features=[],profiles=[],capture=null
function quant(values,q=.5){
 let a=values.slice().sort((x,y)=>x-y)
 return a[Math.floor(q*(a.length-1))]||0
}
function measureVoice(x,hz,rate,second){
 let power=0,peak=0
 for(let sample of x){power+=sample*sample;peak=Math.max(peak,Math.abs(sample))}
 let row={second,db:10*Math.log10(1e-12+power/x.length),peak,hz}
 if(hz){
 let amps=[]
 for(let k=1;k<=4;k++){
 let coeff=2*Math.cos(2*Math.PI*hz*k/rate),a=0,b=0
 for(let j=0;j<x.length;j++){
 let v=x[j]*(1-Math.cos(2*Math.PI*j/(x.length-1)))+coeff*a-b
 b=a;a=v
 }
 amps.push(10*Math.log10(1e-10+Math.max(0,a*a+b*b-coeff*a*b)))
 }
 row.shape=amps.slice(1).map(v=>Math.max(-50,Math.min(50,v-amps[0])))
 }
 return row
}
function centroid(rows){
 return {hz:quant(rows.map(x=>x.hz)),db:quant(rows.map(x=>x.db)),shape:[0,1,2].map(k=>quant(rows.map(x=>x.shape[k])))}
}
function nearest(f,refs){
 let d=refs.map((r,i)=>({i,d:Math.hypot(...r.shape.map((v,k)=>v-f.shape[k]))})).sort((a,b)=>a.d-b.d)
 if(d.length!==3||refs.some(x=>Math.abs(12*Math.log2(f.hz/x.hz))>2||Math.abs(f.db-x.db)>8)||d[0].d>10||d[1].d-d[0].d<3)return -1
 return d[0].i
}
function describeVoice(rows,refs){
 let voiced=rows.filter(x=>x.hz)
 if(voiced.length<12)return null
 let phrases=[],gaps=[],piece=[],last,regs=[0,0,0],hold=0
 for(let f of voiced){
 if(last&&f.second-last.second>.30){
 let gap=f.second-last.second
 if(gap<1.6&&piece.length>=7)gaps.push(+last.second.toFixed(1))
 phrases.push(piece);piece=[]
 }
 piece.push(f);last=f
 if(refs.filter(Boolean).length===3){let i=nearest(f,refs);if(i>=0)regs[i]++}
 }
 phrases.push(piece)
 let tails=[]
 for(let group of phrases){
 let len=group.at(-1).second-group[0].second
 hold=Math.max(hold,len)
 if(len>1.2){
 let n=Math.ceil(group.length*.24)
 tails.push(quant(group.slice(-n).map(f=>f.db))-quant(group.slice(0,n).map(f=>f.db)))
 }}
 let db=voiced.map(f=>f.db),count=voiced.length,env=[]
 let bins=Math.min(64,Math.max(1,Math.ceil(rows.length/5)))
 for(let j=0;j<bins;j++){
 let seg=rows.slice(Math.floor(j*rows.length/bins),Math.floor((j+1)*rows.length/bins)).filter(r=>r.hz)
 env.push(seg.length?Math.round(quant(seg.map(r=>r.db))):null)
 }
 return {range:quant(db,.90)-quant(db,.10),level:quant(db),hold,gaps,tails:tails.length?quant(tails):null,env,count,regs,cal:refs.filter(Boolean).length===3,clip:rows.filter(x=>x.peak>.995).length,h12:-quant(voiced.map(f=>f.shape[0])),from:rows[0].second,to:rows.at(-1).second}
}
function registerNames(){return [L('胸声','胸聲','胸声','Chest'),L('头声','頭聲','頭声','Head'),L('混声','混聲','ミックス','Mix')]}
function voiceReport(d){
 if(!d)return ''
 let end=d.tails==null?'—':(d.tails>0?'+':'')+(Math.round(d.tails*10)/10).toFixed(1)+' dB'
 let tip=d.tails==null?L('暂未检测到完整长句','未有長句','長いフレーズなし','No long phrase detected'):d.tails<-3?L('句尾多有收弱，适合柔和收尾。','句尾多數收輕。','語尾が柔らかく減衰。','You often taper phrase endings.'):d.tails>3?L('句尾多有加强，带出推进感。','句尾多數加強。','語尾を強く押し出す傾向。','Your phrases often build toward the end.'):L('句首和句尾力度接近，可尝试在重点词上加强对比。','頭尾力度接近，可突出重點字。','語尾は安定。強調する言葉に変化を。','Even phrase endings. Try emphasizing key words.')
 let regs=d.regs.map((v,i)=>registerNames()[i]+' '+Math.round(100*v/d.count)+'%').join(' · ')
 let feature=(name,value)=>'<div><small>'+name+'</small><strong>'+value+'</strong></div>'
 return (d.technique?techniqueReport(d.technique):'')+'<section class="coach"><h3>'+L('演唱表现','演唱表現','歌唱表現','Vocal expression')+'</h3><div class="envelope">'+d.env.map(v=>'<i style="height:'+(v==null?2:Math.min(100,Math.max(4,(v+60)*100/60)))+'%"></i>').join('')+'</div><small>'+time(d.from)+' – '+time(d.to)+' · '+L('麦克风电平','咪高峰電平','マイクレベル','Mic level')+' (−60 … 0 dBFS)</small><div class="metrics">'+
 feature(L('典型强度','典型強度','入力中央値','Median level'),d.level.toFixed(1)+' dBFS')+
 feature(L('强弱跨度 P90−P10','強弱跨度 P90−P10','強弱差 P90−P10','Dynamics P90−P10'),d.range.toFixed(1)+' dB')+
 feature(L('最长连续乐句','最長連續樂句','最長フレーズ','Longest phrase'),d.hold.toFixed(1)+' s')+
 feature(L('句尾相对句首','句尾相對句頭','語尾の変化','Ending vs start'),end)+'</div><p>'+tip+'</p>'+
 (d.clip?'<p class="accent">'+L('检测到接近满量程的峰值，检查输入增益。','峰值接近上限，請檢查增益。','ピークを確認してください。','Near full scale. Check input gain.')+'</p>':'')+
 '<p>'+L('可能换气的停顿','可能抖氣嘅停頓','息継ぎ候補','Possible breath gaps')+' · '+(d.gaps.slice(0,10).map(time).join(' / ')||'—')+'</p><small>'+L('按 0.3–1.6 秒无稳定音高的间隔估计，休止和辅音也可能被计入。','按音高停頓估計，可能包括休止同輔音。','休符や子音も含む推定です。','Pitch gaps can also be rests or consonants.')+'</small><p>H1−H2 · '+(d.h12>=50?'≥ 50':d.h12<=-50?'≤ −50':d.h12.toFixed(1))+' dB</p><small>'+
 (d.cal?L('与个人样本相似的有声帧','同個人樣本相似嘅有聲幀','個人サンプルとの類似率','Voiced frames resembling your samples')+' · '+regs+' · '+L('未定','未定','不明','Unknown')+' '+Math.round(100*(1-d.regs.reduce((a,b)=>a+b,0)/d.count))+'%':L('麦克风谐波差。可在设置中录制三种声区样本，比较音色相似度。','可喺設定錄低三種聲區作比較。','設定で声区サンプルを登録できます。','Record three register examples in settings for timbre comparison.'))+'</small></section>'
}
function calibrationPanel(){
 let wrap=document.createElement('div');wrap.innerHTML='<h3>'+L('个人音色参考','個人音色參考','声色サンプル','Voice references')+'</h3><p>'+L('轮到你时暂停并开麦，用相近音高、响度和同一元音各唱 3 秒。只在当前页面比较谐波，不判定声带机制。','輪到你時暫停開咪，用同音高同元音各唱 3 秒。只比較音色。','自分の番で一時停止し、同じ高さ・母音で各3秒。音色の類似のみ。','Pause on your turn and enable the mic. Sing each for 3 s at similar pitch and level on one vowel. Timbre similarity only.')+'</p><div class="row"></div><small></small>'
 body.append(wrap)
 registerNames().forEach((name,i)=>{
 let b=document.createElement('button');b.textContent=name+(profiles[i]?' ✓':'');wrap.querySelector('.row').append(b)
 b.onclick=()=>{
 if(capture||playing||!stream)return toast(L('请先暂停并开麦','請先暫停開咪','停止してマイクをオン','Pause and enable mic first'))
 capture=[];b.textContent='● 3 s'
 setTimeout(()=>{
 let v=capture.filter(f=>f.hz);capture=null
 if(v.length>=24){profiles[i]=centroid(v);b.textContent=name+' ✓';wrap.querySelector('small').textContent=Math.round(profiles[i].hz)+' Hz · '+profiles[i].db.toFixed(1)+' dBFS'}
 else b.textContent=name+' ↻'
 },3000)
 }
 })
}

