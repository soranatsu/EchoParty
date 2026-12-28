// A layered skyline painted once at stage resolution
function skyline(c){
 const w=c.width=1680,h=c.height=1000,g=c.getContext('2d');let seed=124
 const rand=()=> (seed=seed*16807%2147483647)/2147483647
 function rect(color,...p){g.fillStyle=color;g.fillRect(...p)}
 function glow(x,y,r,col){let b=g.createRadialGradient(x,y,0,x,y,r);b.addColorStop(0,col);b.addColorStop(1,'transparent');rect(b,x-r,y-r,2*r,2*r)}
 let bg=g.createLinearGradient(0,0,0,h)
 ;['#120e38','#382276','#9232a4','#fb6697','#472587','#090822'].forEach((v,i)=>bg.addColorStop([0,.23,.39,.54,.63,1][i],v))
 rect(bg,0,0,w,h);glow(1250,393,690,'#ff8268');glow(180,397,530,'#244eff')
 for(let i=0;i<420;i++){let x=rand()*w,y=rand()*470,r=rand()*2;rect('#fff9',x,y,r,r);if(r>1.92){glow(x,y,15,'#fff9');rect('#fffc',x-5,y,12,1);rect('#fff9',x,y-6,1,14)}}
 g.save();g.beginPath();g.arc(1270,298,129,0,Math.PI*2);g.clip()
 for(let i=0;i<260;i++)if(i<118||i%16>i/46)rect('hsl('+(42-i*.15)+' 100% '+(87-i*.16)+'%)',1139,169+i,263,1.2)
 g.restore()
 for(let i=0;i<52;i++){
 let x=rand()*w,y=220+rand()*220
 for(let j=0;j<7;j++)rect('#ff9ca017',x+rand()*100,y+rand()*14,rand()*200,rand()*4)}
 for(let layer=0;layer<3;layer++){
 let x=-5
 while(x<w){let width=20+rand()*(48+layer*22),height=(65+rand()*230)*( .5+Math.abs(x-820)/1300)*(layer===0?1.2:1),y=570-height+layer*30
 let color=['#602473','#30195e','#110f37'][layer]
 rect(color,x,y,width,620-y)
 if(rand()>.57){rect(color,x+width*.45,y-54,3,55);rect('#ff6eab',x+width*.45,y-57,4,4)}
 let light=['#6b67ff','#ff669c','#ffb17f','#49c6ff'][Math.floor(rand()*4)]
 if(rand()>.65)rect(light,x,y,3,height-26)
 for(let i=x+5;i<x+width-6;i+=10)for(let j=y+8;j<597;j+=12)if(rand()>.57)rect(light+(rand()>.76?'ce':'55'),i,j,6,4)
 x+=width+rand()*8}}
 for(let i=0;i<380;i++){let y=i+620;g.globalAlpha=.68-i/610;g.drawImage(c,0,618-i*.82,w,1,rand()*36-18,y,w,1);g.globalAlpha=1;rect('#ff8fb03a',rand()*w,y,rand()*115,1)}
 for(let i=0;i<95;i++){let x=rand()*w,y=rand()*h;glow(x,y,rand()*16+4,i%2?'#ff97bd91':'#9bafffa6')}
}
