import {BasicPitch} from '@spotify/basic-pitch'
self.window=self
const model=new BasicPitch('/model/model.json')
onmessage=async ({data})=>{
 try{
 let notes=[],i=0,last
 await model.evaluateModel(data,frames=>{
 for(let row of frames){
 let t=i*256/22050-((256*172-43844)/22050+.0018)*Math.floor(i++/172),p=0,max=.28
 for(let j=19;j<57;j++)if(row[j]>max){max=row[j];p=j+21}
 if(!p){last=null;continue}
 if(last&&last[2]===p)last[1]=t-last[0]+.012
 else notes.push(last=[t,.012,p])
 }
 },progress=>postMessage({progress}))
 postMessage({notes:notes.filter(a=>a[1]>.085)})
 }catch(e){postMessage({error:String(e)})}
}

