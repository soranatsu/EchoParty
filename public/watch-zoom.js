// Personal viewing preference, independent of the room transport.
let zoomMode='fit',manualZoom=1,videoRatio=16/9
function drawZoom(){
 const box=$('screen'),frameRatio=box.clientWidth/Math.max(1,box.clientHeight)
 const cover=Math.max(videoRatio/frameRatio,frameRatio/videoRatio)
 const scale=zoomMode==='fill'?Math.min(8,cover):zoomMode==='manual'?manualZoom:1
 box.style.setProperty('--pictureZoom',String(scale))
 $('picturePercent').textContent=Math.round(scale*100)+'%'
 $('pictureRange').value=Math.round(scale*100)
 $('fitPicture').setAttribute('aria-pressed',String(zoomMode==='fit'))
 $('fillPicture').setAttribute('aria-pressed',String(zoomMode==='fill'))
 $('zoomPicture').classList.toggle('on',zoomMode!=='fit')
}
function setRatio(width,height){
 const next=width/height
 if(next>.1&&next<10&&videoRatio!==next){videoRatio=next;drawZoom()}
}
function startZoom(film){
 $('pictureMenu').hidden=true
 $('zoomPicture').hidden=!film
 zoomMode=localStorage.watchZoom==='fill'?'fill':'fit';videoRatio=16/9
 drawZoom()
 filmOptions.mount(film)
}
function initZoom(){
 const menu=$('pictureMenu'),b=$('zoomPicture')
 const caption=L('画面缩放','畫面縮放','画面サイズ','Zoom')
 btn('zoomPicture','zoom-in',caption,()=>{menu.hidden=!menu.hidden;drawZoom();wake()})
 $('pictureRange').setAttribute('aria-label',caption)
 $('fitPicture').textContent=L('完整画面','完整畫面','全体','Fit')
 $('fillPicture').textContent=L('铺满裁切','鋪滿裁切','拡大','Fill & crop')
 for(const [id,mode] of [['fitPicture','fit'],['fillPicture','fill']])$(id).onclick=()=>{
  localStorage.watchZoom=zoomMode=mode;drawZoom();wake()
 }
 $('pictureRange').oninput=e=>{
  zoomMode='manual';manualZoom=e.target.value/100;drawZoom();wake()
 }
 document.addEventListener('pointerdown',e=>{if(!b.contains(e.target)&&!menu.contains(e.target))menu.hidden=true},true)
 document.addEventListener('keydown',e=>{if(e.key==='Escape')menu.hidden=true})
 movie.addEventListener('loadedmetadata',()=>setRatio(movie.videoWidth,movie.videoHeight))
 new ResizeObserver(drawZoom).observe(screenBox)
 startZoom(null)
}
