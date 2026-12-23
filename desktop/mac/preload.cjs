const {contextBridge,ipcRenderer}=require('electron')
const config=ipcRenderer.sendSync('bootstrap')
if(config){
 if(location.origin===config.home&&location.pathname!=='/echo-player'){
  contextBridge.exposeInMainWorld('echoMac',{
   postMessage:msg=>ipcRenderer.send('bili',msg),
   addEventListener:(type,cb)=>{if(type==='message')ipcRenderer.on('login-ready',()=>cb({data:'echo-bili-ready'}))}
  })
 }
 // FRAME_CLOCK
}
