const os=require('node:os'),readline=require('node:readline/promises')
async function launch(){
 process.chdir(__dirname)
 const desktop=process.argv.includes('--desktop')
 process.env.BIND='127.0.0.1'
 if(process.argv.includes('--lan')){
 const rl=readline.createInterface({input:process.stdin,output:process.stdout})
 const ips=Object.entries(os.networkInterfaces()).flatMap(([nic,list])=>list.filter(x=>x.family==='IPv4'&&!x.internal).map(x=>({nic,ip:x.address})))
 console.log('请选择和朋友处于同一网络的网卡。仅在可信网络启用联机。')
 ips.forEach(({nic,ip},i)=>console.log('  '+(i+1)+'  '+nic+'   '+ip))
 let item=ips[Number(await rl.question('网卡序号（回车取消）> '))-1]
 rl.close()
 if(!item)return
 process.env.BIND=item.ip
 }
 const info=await require('./desktop/startup')()
 const url='http://127.0.0.1:'+info.http+'/'
 if(desktop){
 console.log('READY '+info.http+(info.reused?' EXISTING':' STARTED'))
 process.stdin.on('end',()=>process.exit(0))
 process.stdin.on('data',buf=>{if(String(buf).includes('STOP'))process.exit(0)})
 process.stdin.resume()
 }else{
 console.log(info.reused?'已打开正在运行的 EchoParty。':'保留此窗口。按 Ctrl+C 停止。')
 if(process.argv.includes('--lan'))console.log('局域网入口 https://'+info.bind+':'+info.tls)
 require('node:child_process').execFile('explorer.exe',[url],()=>{})
 }
}
launch().catch(e=>{console.error('EchoParty 启动失败',e.code||e.message);process.exit(1)})
