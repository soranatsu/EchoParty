function viewCount(n){
 if(!Number.isSafeInteger(n)||n<0)return '—'
 return n.toLocaleString(['zh-CN','zh-HK','ja-JP','en-US'][$('lang').selectedIndex])
}
function publishedAt(n){
 if(!Number.isFinite(n)||n<=0)return '—'
 const d=new Date(n*1000),pad=x=>String(x).padStart(2,'0')
 if(!Number.isFinite(d.getTime()))return '—'
 return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())
}
function coverArt(x,big=false){
 const cover=document.createElement('div')
 cover.className='videoCover'
 cover.innerHTML=icon(x?.bv?'monitor-play':'film')
 if(x?.pic&&/^https:\/\/i\d+\.hdslb\.com\/bfs\//.test(x.pic)){
  const img=document.createElement('img')
  img.alt='';img.referrerPolicy='no-referrer';img.loading='lazy';img.decoding='async'
  img.onerror=()=>{if(img.dataset.original)img.remove();else{img.dataset.original='1';img.src=x.pic}}
  img.src=x.pic+'@'+(big?'368w_207h':'168w_96h')+'_1c.webp'
  cover.append(img)
 }
 if(x?.duration&&big){
  const el=document.createElement('time');el.textContent=time(x.duration);cover.append(el)
 }
 return cover
}
