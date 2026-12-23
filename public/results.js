// Public room result and private vocal analysis share one card. Only the singer holds the latter.
function songResult(r){
 const local=r.by===me
 if(!local||r.seconds<=1||!clip.length){
  if(r.seconds<=1&&!r.score)return chat('♫',r.by+' · '+r.title+' · '+review(r))
  return resultCard(r,null)
 }
 recap(r)
}
function resultCard(r,info){
 const log=$('messages'),card=document.createElement('article')
 const own=r.by===me,scored=r.score!=null
 const bias=Math.round(100*r.bias)
 const name=L('演唱结算','演唱結算','採点結果','Song results')
 const metric=(label,value)=>'<span><small>'+label+'</small><strong>'+value+'</strong></span>'
 const metrics=metric(L('时长','時長','時間','Time'),time(r.seconds))+(scored?
  metric(L('发声覆盖','發聲覆蓋','発声率','Coverage'),Math.round(100*r.coverage)+'%')+metric(L('平均音差','平均音差','音程差','Avg. pitch'),(bias>0?'+':'')+bias+' ¢'):'')
 const tip=scored?review(r).split(' · ').slice(1).join(' · '):L('有效音符不足，未评分','有效音符不足，未評分','採点できる音符が不足','Not enough notes to score')
 const score=scored?r.score+'<i> / 100</i>':'—'
 card.className='resultCard'
 card.innerHTML='<header><span><small>'+name+' · '+esc(r.by)+'</small><strong>'+esc(r.title)+'</strong></span><em>'+score+'</em></header><footer>'+metrics+'</footer><p>'+esc(tip)+'</p>'
 let detail=null
 if(own){
  const btn=document.createElement('button')
  btn.textContent=L('查看演唱详情','睇演唱詳情','歌唱の詳細','See performance')+'  ›'
  $('analysis')?.removeAttribute('id')
  detail=document.createElement('div');detail.id='analysis';detail.hidden=true
  const view=()=>{
   modal(r.title,'<h2 class="accent">'+esc(review(r))+'</h2><p>'+time(r.seconds)+'</p>'+(info?voiceReport(info):'<p>'+L('稳定人声太短，暂不做技巧判断。','穩定人聲太短。','安定した声が短すぎます。','Too little steady vocal input.')+'</p>')+'<div id="recentAnalysis"></div>')
   const target=$('recentAnalysis'),refresh=()=>{target.innerHTML=detail.innerHTML}
   refresh()
   const observer=new MutationObserver(refresh)
   observer.observe(detail,{childList:true,subtree:true})
   dialog.addEventListener('close',()=>observer.disconnect(),{once:true})
  }
  if(info){
   const extra=document.createElement('small')
   extra.textContent=L('最长连唱','最長連唱','最長発声','Longest phrase')+' '+info.hold.toFixed(1)+' s  ·  '+L('强弱跨度','強弱跨度','強弱','Dynamics')+' '+info.range.toFixed(1)+' dB'
   card.append(extra)
  }
  btn.onclick=view;card.append(btn,detail)
  if(!log.offsetWidth||document.fullscreenElement||$('stage').classList.contains('theater')){
   $('resultHint')?.remove()
   const notice=document.createElement('button')
   notice.id='resultHint';notice.textContent=name+' · '+(scored?r.score+'/100':r.title)+'  ›'
   notice.onclick=()=>{notice.remove();view()}
   ;(document.fullscreenElement||($('stage').classList.contains('theater')?$('stage'):document.body)).append(notice)
   setTimeout(()=>notice.remove(),6500)
  }
 }
 log.append(card)
 if(log.children.length>100)log.firstChild.remove()
 log.scrollTop=Math.min(log.scrollHeight-log.clientHeight,log.scrollTop+card.getBoundingClientRect().top-log.getBoundingClientRect().top)
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)card.animate([{opacity:.5,transform:'translateY(10px)'},{opacity:1,transform:'none'}],{duration:240,easing:'ease-out'})
 return detail
}
