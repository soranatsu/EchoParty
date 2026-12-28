using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Entry {
 public static string Base=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"EchoParty");
 public static string Root,Runtime,Data;
 public static bool Restart;
 public static readonly string Stage=Application.ExecutablePath+"."+Guid.NewGuid().ToString("N")+".part";
 public static void ReplaceVerified(string target,string staged,string expected){
  string backup=target+"."+Guid.NewGuid().ToString("N")+".bak";
  using(var f=File.Open(staged,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete))
  using(var hash=System.Security.Cryptography.SHA256.Create()){
   if(f.ReadByte()!=77||f.ReadByte()!=90)throw new InvalidDataException();
   f.Position=0;
   if(BitConverter.ToString(hash.ComputeHash(f)).Replace("-","").ToLowerInvariant()!=expected)throw new InvalidDataException();
   File.Move(target,backup);
   try{File.Move(staged,target);}
   catch{File.Move(backup,target);throw;}
  }
 }
 public static bool CheckHD,Check,CheckVideo,CheckBiliAnalysis;
 public static EventWaitHandle Wake;
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool SetDllDirectory(string path);
 [STAThread] static int Main(string[] args){
  CheckHD=Array.IndexOf(args,"--verify-hd")>=0;
  CheckVideo=CheckHD||Array.IndexOf(args,"--verify-mv")>=0;
  CheckBiliAnalysis=Array.IndexOf(args,"--verify-bili-analysis")>=0;
  Check=Array.IndexOf(args,"--verify-join")>=0||CheckVideo||CheckBiliAnalysis||Array.IndexOf(args,"--verify")>=0;
  SetProcessDPIAware();
  Application.EnableVisualStyles();
  Application.SetCompatibleTextRenderingDefault(false);
  bool created;
  string key=Check?"EchoParty.Check":"EchoParty.Desktop";
  using(Mutex one=new Mutex(true,@"Local\"+key,out created))
  using(Wake=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\"+key+".Show")){
   if(!created){Wake.Set();return 0;}
   try{
    Directory.CreateDirectory(Base);
    Root=Path.Combine(Base,"app-"+Build.Id);
    string here=AppDomain.CurrentDomain.BaseDirectory;
    Data=Path.Combine(Base,"data");
    // Preserve data created by older source-folder builds. Run the embedded app in all cases.
    if(!Check&&File.Exists(Path.Combine(here,"desktop","startup.js"))&&Directory.Exists(Path.Combine(here,"data")))
     Data=Path.Combine(here,"data");
    if(!Directory.Exists(Root)){
     string tmp=Root+"-"+Guid.NewGuid().ToString("N");
     using(Stream stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("echo.zip"))
     using(ZipArchive archive=new ZipArchive(stream,ZipArchiveMode.Read)){
      foreach(ZipArchiveEntry e in archive.Entries){
       string path=Path.GetFullPath(Path.Combine(tmp,e.FullName));
       if(!path.StartsWith(tmp+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new Exception("资源路径无效");
       Directory.CreateDirectory(Path.GetDirectoryName(path));e.ExtractToFile(path);
      }
     }
     Directory.Move(tmp,Root);
    }
    Runtime=Path.Combine(Root,"desktop","runtime");
    SetDllDirectory(Runtime);
    AppDomain.CurrentDomain.AssemblyResolve+=(sender,e)=>{
     var name=new AssemblyName(e.Name).Name;
     if(name!="Microsoft.Web.WebView2.Core"&&name!="Microsoft.Web.WebView2.WinForms")return null;
     return Assembly.LoadFrom(Path.Combine(Runtime,name+".dll"));
    };
    Run();
    if(Restart){
     one.ReleaseMutex();one.Dispose();Wake.Dispose();
     Process.Start(new ProcessStartInfo(Application.ExecutablePath){UseShellExecute=false,WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory});
    }
    return Environment.ExitCode;
   }catch(Exception e){Failure(e.ToString());return 1;}
  }
 }
 [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
 static void Run(){Application.Run(new PartyWindow());}
 public static void Failure(string msg){
  Environment.ExitCode=1;
  try{File.WriteAllText(Path.Combine(Base,"startup-error.txt"),msg);}catch{}
  if(!Check)MessageBox.Show("无法启动回声派对。\n"+msg.Split('\n')[0]+"\n请检查 Microsoft Edge WebView2 运行环境。","EchoParty");
 }
}

class PartyWindow:Form {
 readonly Color night=Color.FromArgb(15,13,24);
 WebView2 web;
 Process server;
 NotifyIcon tray;
 Label loading;
 string home,diagnostic="";
 bool closing=false,fullScreen;
 int blockedAutomaticPopups;
 FormWindowState priorState;
 Rectangle priorBounds;
 FormBorderStyle priorStyle;
 void SetFullScreen(bool enter){
  if(closing||fullScreen==enter)return;
  fullScreen=enter;
  SuspendLayout();
  try{
   if(enter){
    var display=Screen.FromControl(this).Bounds;
    priorState=WindowState;
    priorStyle=FormBorderStyle;
    priorBounds=priorState==FormWindowState.Normal?Bounds:RestoreBounds;
    WindowState=FormWindowState.Normal;
    FormBorderStyle=FormBorderStyle.None;
    Bounds=display;
   }else{
    WindowState=FormWindowState.Normal;
    FormBorderStyle=priorStyle;
    if(priorBounds.Width>0&&priorBounds.Height>0)Bounds=priorBounds;
    WindowState=priorState;
   }
  }finally{ResumeLayout(true);}
 }
 async Task CheckFullScreen(CoreWebView2 core,string element){
  web.Focus();
  await Task.Delay(200);
  var beforeState=WindowState;
  var bounds=Bounds;
  var normal=RestoreBounds;
  await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate","{\"expression\":\"document.getElementById('full').click()\",\"userGesture\":true}");
  // The native fullscreen notification and the DOM transition can arrive in
  // either order. Do not send a second click until both have settled.
  bool entered=false;
  for(int i=0;i<80;i++){
   if(fullScreen&&core.ContainsFullScreenElement&&await core.ExecuteScriptAsync("document.fullscreenElement?.id==='"+element+"'")=="true"){entered=true;break;}
   await Task.Delay(80);
  }
  if(!entered||FormBorderStyle!=FormBorderStyle.None)throw new Exception("无法进入全屏 "+element+await core.ExecuteScriptAsync("[document.hasFocus(),document.fullscreenEnabled,!!document.fullscreenElement,typeof document.getElementById('full').onclick,document.getElementById('stage')?.className]"));
  await core.ExecuteScriptAsync("document.getElementById('full').click()");
  bool left=false;
  for(int i=0;i<80;i++){
   if(!fullScreen&&!core.ContainsFullScreenElement&&WindowState==beforeState&&Bounds==bounds&&await core.ExecuteScriptAsync("!document.fullscreenElement")=="true"){left=true;break;}
   await Task.Delay(80);
  }
  if(!left||fullScreen||WindowState!=beforeState||Bounds!=bounds||FormBorderStyle!=FormBorderStyle.Sizable||(beforeState==FormWindowState.Maximized&&RestoreBounds!=normal))
   throw new Exception("全屏还原失败 "+element+" "+beforeState+" "+bounds+" -> "+WindowState+" "+Bounds+" restore "+normal+" -> "+RestoreBounds);
 }
 readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
 Form guest;
 WebView2 guestPage;
 async void OpenJoin(bool accounts=false){
  if(guest!=null&&!guest.IsDisposed){
   if(guest.WindowState==FormWindowState.Minimized)guest.WindowState=FormWindowState.Normal;
   guest.Activate();return;
  }
  var panel=guest=new Form{Text=accounts?"EchoParty · 网页账号":"EchoParty · 加入房间",Icon=Icon,BackColor=night,StartPosition=FormStartPosition.CenterParent,
   Size=new Size(Math.Min(1180,Width),Math.Min(820,Height)),MinimumSize=new Size(500,450)};
  if(Entry.Check){panel.ShowInTaskbar=false;panel.Opacity=0;}
  var view=guestPage=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=night};
  panel.Controls.Add(view);
  panel.FormClosed+=(o,e)=>{if(guest==panel){guest=null;guestPage=null;}};
  panel.Show(this);
  try{
   const string site="https://echoparty.pages.dev/";
   var profile=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Entry.Base,Entry.Check?"JoinCheck":"JoinView"));
   if(panel.IsDisposed)return;
   await view.EnsureCoreWebView2Async(profile);
   if(panel.IsDisposed)return;
   var page=view.CoreWebView2;
   page.Settings.IsStatusBarEnabled=false;
   page.Settings.IsWebMessageEnabled=false;
   page.Settings.AreHostObjectsAllowed=false;
   page.NewWindowRequested+=(o,e)=>{e.Handled=true;};
   page.NavigationStarting+=(o,e)=>{if(!e.Uri.StartsWith(site,StringComparison.OrdinalIgnoreCase))e.Cancel=true;};
   page.Navigate(site+(accounts?"?account=1":"join"));
  }catch{
   if(!panel.IsDisposed){
    panel.Close();
    if(!Entry.Check)MessageBox.Show(this,"无法打开加入窗口。请用浏览器访问 https://echoparty.pages.dev/join","EchoParty");
   }
  }
 }
 public PartyWindow(){
  Text="EchoParty  ·  回声派对";BackColor=night;
  Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  StartPosition=FormStartPosition.CenterScreen;
  Rectangle area=Screen.PrimaryScreen.WorkingArea;
  Size=new Size(Math.Min(1500,(int)(area.Width*.94)),Math.Min(980,(int)(area.Height*.94)));
  MinimumSize=new Size(660,550);
  loading=new Label{Dock=DockStyle.Fill,Text="EchoParty\n正在进入点歌厅…",Font=new Font("Microsoft YaHei UI",19,FontStyle.Bold),TextAlign=ContentAlignment.MiddleCenter,ForeColor=Color.FromArgb(255,115,172)};
  Controls.Add(loading);
  if(Entry.Check){ShowInTaskbar=false;Opacity=0;}
  else{
   var menu=new ContextMenuStrip();
   menu.Items.Add("打开回声派对",null,(o,e)=>Restore());
   menu.Items.Add("用浏览器打开",null,(o,e)=>{if(home!=null)Process.Start(home);});
   menu.Items.Add("退出 EchoParty",null,(o,e)=>Close());
   tray=new NotifyIcon{Icon=Icon,Text="EchoParty · 回声派对",Visible=true,ContextMenuStrip=menu};
   tray.DoubleClick+=(o,e)=>Restore();
  }
  timer.Interval=250;
  timer.Tick+=(o,e)=>{if(Entry.Wake.WaitOne(0))Restore();};
  timer.Start();
  Shown+=Start;
  FormClosing+=(o,e)=>{
   closing=true;timer.Stop();
   if(web!=null)web.Dispose();
   if(tray!=null){tray.Visible=false;tray.Dispose();}
   if(server!=null){
    try{if(!server.HasExited){server.StandardInput.WriteLine("STOP");server.StandardInput.Close();server.WaitForExit(1800);}}catch{}
    server.Dispose();
    try{File.Delete(Entry.Stage);}catch{}
   }
  };
 }
 const string Probe="addEventListener('message',e=>{const d=e.data;if(e.origin===location.origin&&d?.echo==='time'&&e.source===document.querySelector('#video,#biliPlayer')?.contentWindow)window.echoProbe=[!!d.signedIn,!!d.direct,d.width,d.height,d.seconds,d.skew,d.running,d.paused,performance.now(),d.frames,d.audioBytes]})";
 async Task<string> CheckSync(CoreWebView2Environment env,CoreWebView2 core,string bridge,bool watch){
  using(var peer=new WebView2{Width=720,Height=460}){
   Controls.Add(peer);
   await peer.EnsureCoreWebView2Async(env);
   var other=peer.CoreWebView2;
   other.IsMuted=true;
   other.NewWindowRequested+=(o,e)=>{e.Handled=true;};
   await other.AddScriptToExecuteOnDocumentCreatedAsync(bridge.Replace(home.TrimEnd('/'),home.TrimEnd('/').Replace("127.0.0.1","localhost")));
   await other.AddScriptToExecuteOnDocumentCreatedAsync("if(window===top)"+Probe);
   var hash=await core.ExecuteScriptAsync("location.hash");
   other.Navigate(home.Replace("127.0.0.1","localhost")+(watch?"watch.html":"")+hash.Trim('"'));
   string summary="";
   foreach(string cmd in new[]{"ready","play","pause","seek","resume"}){
    if(cmd!="ready"){
     string op=cmd=="seek"?"'seek',32":cmd=="pause"?"'pause'":"'play'";
     await core.ExecuteScriptAsync(watch?"controls("+op+")":cmd=="seek"?"seekTo(32)":cmd=="pause"?"control('pause',mediaClock())":"control('play')");
     await Task.Delay(1250);
    }
    string ok="Boolean(a?.people.length===2&&window.echoProbe?.[0]&&echoProbe[1]&&echoProbe[3]>=1080&&performance.now()-echoProbe[8]<600&&Math.abs(echoProbe[5])<.16";
    if(cmd!="ready")ok+=(cmd=="play"||cmd=="resume")?"&&echoProbe[6]&&echoProbe[9]>0&&echoProbe[10]>0":"&&echoProbe[7]";
    if(cmd=="seek")ok+="&&Math.abs(echoProbe[4]-32)<.25";
    if(cmd=="resume")ok+="&&echoProbe[4]>32.3";
    ok+=")";
    for(int i=0;i<260;i++){
     if(await core.ExecuteScriptAsync(ok)=="true"&&await other.ExecuteScriptAsync(ok)=="true")break;
     if(i==259)throw new Exception("HD "+watch+" "+cmd+" "+await core.ExecuteScriptAsync("window.echoProbe")+" / "+await other.ExecuteScriptAsync("window.echoProbe"));
     await Task.Delay(160);
    }
    if(cmd=="ready")continue;
    var reads=await Task.WhenAll(core.ExecuteScriptAsync("Math.round(echoProbe[4]*1000)"),other.ExecuteScriptAsync("Math.round(echoProbe[4]*1000)"));
    int diff=Math.Abs(int.Parse(reads[0])-int.Parse(reads[1]));
    if(diff>400)throw new Exception("Sync "+cmd+" "+diff);
    summary+=" "+cmd+"="+diff+"ms";
   }
   await core.ExecuteScriptAsync(watch?"controls('pause')":"control('pause',mediaClock())");
   await Task.Delay(400);
   foreach(int quality in new[]{32,80}){
    await core.ExecuteScriptAsync(watch?"filmOptions.query('"+quality+"')":"setBiliQuality($('video'),t.bv||t.biliMV,'"+quality+"')");
    for(int i=0;i<260;i++){
     await Task.Delay(160);
     if(await core.ExecuteScriptAsync("Boolean(echoProbe[1]&&echoProbe[7]&&echoProbe[3]==="+(quality==32?480:1080)+")")=="true")break;
     if(i==259)throw new Exception("HD switch "+quality+" "+await core.ExecuteScriptAsync("window.echoProbe"));
    }
   }
   return summary+" 480p -> 1080p OK";
  }
 }
 Form biliWindow;
 int signIns;
 async void OpenBiliAccount(CoreWebView2Environment env,bool manage=false){
  if(closing)return;
  if(biliWindow!=null&&!biliWindow.IsDisposed){biliWindow.Activate();return;}
  var panel=biliWindow=new Form{Text="Bilibili  ·  passport.bilibili.com",StartPosition=FormStartPosition.CenterParent,Size=new Size(1000,720),MinimumSize=new Size(480,420),BackColor=night};
  var view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=night};
  var toolbar=new FlowLayoutPanel{Dock=DockStyle.Bottom,Height=48,Padding=new Padding(8,6,8,0),BackColor=night};
  var back=new Button{Text="返回当前房间",AutoSize=true,Height=32};
  back.Click+=(o,e)=>panel.Close();
  toolbar.Controls.Add(back);
  panel.Controls.Add(view);
  panel.Controls.Add(toolbar);
  panel.FormClosed+=(o,e)=>{biliWindow=null;if(!closing)Activate();};
  if(Entry.Check){panel.ShowInTaskbar=false;panel.Opacity=0;}
  panel.Show(this);
  try{
   await view.EnsureCoreWebView2Async(env);
   if(panel.IsDisposed||closing)return;
   var page=view.CoreWebView2;
   page.Settings.AreDevToolsEnabled=false;
   page.Settings.IsPasswordAutosaveEnabled=false;
   page.PermissionRequested+=(o,e)=>{e.State=CoreWebView2PermissionState.Deny;};
   page.NewWindowRequested+=(o,e)=>{e.Handled=true;};
   page.NavigationStarting+=(o,e)=>{
    Uri u;
    if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out u)||u.Scheme!="https"||!(u.Host=="bilibili.com"||u.Host.EndsWith(".bilibili.com",StringComparison.OrdinalIgnoreCase))){e.Cancel=true;return;}
    panel.Text="Bilibili  ·  "+u.Host+"  ·  登录后关闭此窗口，按当前进度刷新画质";
   };
   if(!manage){
    // Check only the signed-in boolean, in the same WebView profile used by playback.
    var probe=new WebView2{Visible=false,Width=1,Height=1};
    panel.Controls.Add(probe);
    await probe.EnsureCoreWebView2Async(env);
    if(panel.IsDisposed)return;
    var status=probe.CoreWebView2;
    var timer=new System.Windows.Forms.Timer{Interval=2800};
    panel.FormClosed+=(o,e)=>timer.Dispose();
    const string nav="https://api.bilibili.com/x/web-interface/nav";
    status.NavigationStarting+=(o,e)=>{if(e.Uri!=nav)e.Cancel=true;};
    status.NewWindowRequested+=(o,e)=>{e.Handled=true;};
    timer.Tick+=(o,e)=>{timer.Stop();if(!panel.IsDisposed)status.Navigate(nav);};
    status.NavigationCompleted+=async(o,e)=>{
     if(panel.IsDisposed)return;
     try{
      if(e.IsSuccess&&status.Source==nav&&await status.ExecuteScriptAsync("(()=>{try{return JSON.parse(document.body.innerText).data?.isLogin===true}catch{return false}})()")=="true"){
       if(panel.IsDisposed)return;
       signIns++;
       panel.Close();
       if(!closing)web.CoreWebView2.PostWebMessageAsString("echo-bili-ready");
       return;
      }
     }catch{}
     if(!panel.IsDisposed)timer.Start();
    };
    status.Navigate(nav);
   }
   if(Entry.Check)page.NavigationCompleted+=(o,e)=>{if(e.IsSuccess)panel.Tag="ready";};
   page.Navigate(manage?"https://www.bilibili.com/":"https://passport.bilibili.com/login");
  }catch(Exception){
   if(!panel.IsDisposed)panel.Text="Bilibili 登录页未能打开，请关闭重试";
  }
 }
 void Restore(){Show();if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;BringToFront();Activate();}
 async void Start(object sender,EventArgs args){
  try{
   var ready=new TaskCompletionSource<string>();
   var start=new ProcessStartInfo(Path.Combine(Entry.Runtime,"node.exe"),"launch.js --desktop"){
    WorkingDirectory=Entry.Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardInput=true,RedirectStandardError=true
   };
   string guard=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");
   start.EnvironmentVariables["ECHO_HOST_GUARD"]=guard;
   string cacheKey=Guid.NewGuid().ToString("N");
   start.EnvironmentVariables["ECHO_VIDEO_KEY"]=cacheKey;
   start.EnvironmentVariables["ECHO_STAGE_EXE"]=Entry.Stage;
   start.EnvironmentVariables.Remove("NODE_OPTIONS");
   start.EnvironmentVariables.Remove("LIVE_CHECK");
   start.EnvironmentVariables.Remove("TESTING");
   if(Entry.CheckHD)start.EnvironmentVariables["ECHO_HD_CHECK"]="1";
   if(Entry.CheckBiliAnalysis)start.EnvironmentVariables.Remove("ECHO_TEST_STEMS");
   start.EnvironmentVariables["PORT"]="3786";start.EnvironmentVariables["TLS_PORT"]="3787";
   if(Entry.Check){start.EnvironmentVariables["TESTING"]="1";start.EnvironmentVariables["PORT"]="15886";start.EnvironmentVariables["TLS_PORT"]="15887";}
   else start.EnvironmentVariables["ECHO_DATA"]=Entry.Data;
   server=new Process{StartInfo=start,EnableRaisingEvents=true};
   server.OutputDataReceived+=(o,e)=>{
    if(e.Data==null)return;
    if(e.Data.StartsWith("READY "))ready.TrySetResult(e.Data);
    if(!closing&&!Entry.Check&&System.Text.RegularExpressions.Regex.IsMatch(e.Data,@"^INSTALL [a-f0-9]{64}$")){
     string digest=e.Data.Substring(8);
     BeginInvoke(new Action(()=>{
      if(closing||MessageBox.Show(this,"新版已下载并校验。现在重启会结束当前房间，是否继续？","EchoParty 更新",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
      try{Entry.ReplaceVerified(Application.ExecutablePath,Entry.Stage,digest);}
      catch{MessageBox.Show(this,"校验或替换失败。请检查目录写入权限，或从 GitHub 下载。");return;}
      Entry.Restart=true;Close();
     }));
    }
   };
   server.ErrorDataReceived+=(o,e)=>{if(e.Data!=null)diagnostic+=e.Data+"\n";};
   server.Exited+=(o,e)=>{if(!closing)ready.TrySetException(new Exception("本机服务未能启动 "+diagnostic));};
   server.Start();server.BeginOutputReadLine();server.BeginErrorReadLine();
   if(await Task.WhenAny(ready.Task,Task.Delay(20000))!=ready.Task)throw new Exception("本机服务启动超时");
   var line=await ready.Task;
   if(closing)return;
   home="http://127.0.0.1:"+int.Parse(line.Split(' ')[1])+"/";
   var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(Entry.Base,Entry.Check&&!Entry.CheckHD?(Entry.CheckVideo?"VerifyGuest-"+Build.Id:"VerifyView"):"WebView"));
   if(closing)return;
   web=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=night};
   Controls.Add(web);
   await web.EnsureCoreWebView2Async(env);
   var core=web.CoreWebView2;
   core.Settings.IsStatusBarEnabled=false;core.Settings.AreDevToolsEnabled=false;
   core.Settings.IsZoomControlEnabled=true;
   core.AddWebResourceRequestedFilter(home+"host-access",CoreWebView2WebResourceContext.All);
   core.WebResourceRequested+=(o,e)=>{
    if(e.Request.Method=="POST"&&e.Request.Uri==home+"host-access"&&e.Request.Headers.GetHeader("Origin")==home.TrimEnd('/'))
     e.Request.Headers.SetHeader("X-Echo-Host",guard);
   };
   var bridge=File.ReadAllText(Path.Combine(Entry.Root,"desktop","frame-clock.js")).Replace("__HOST__",home.TrimEnd('/')).Replace("__VIDEO_KEY__",cacheKey);
   await core.AddScriptToExecuteOnDocumentCreatedAsync(bridge);
   core.WebMessageReceived+=(o,e)=>{
    if(!e.Source.StartsWith(home,StringComparison.OrdinalIgnoreCase))return;
    if(e.WebMessageAsJson=="\"echoparty-profile\""){OpenJoin(true);return;}
    if(e.WebMessageAsJson=="\"echoparty-join\""){OpenJoin();return;}
    if(e.WebMessageAsJson=="\"echoparty-bili-login\"")OpenBiliAccount(env);
    if(e.WebMessageAsJson=="\"echoparty-bili-manage\"")OpenBiliAccount(env,true);
   };
   core.NewWindowRequested+=(o,e)=>{
    e.Handled=true;
    if(!e.IsUserInitiated){
     if(Entry.Check)blockedAutomaticPopups++;
     return;
    }
    Uri source,local,destination;
    var sourceFrame=e.OriginalSourceFrameInfo;
    if(sourceFrame==null)return;
    if(!Uri.TryCreate(home,UriKind.Absolute,out local)||
       !Uri.TryCreate(sourceFrame.Source,UriKind.Absolute,out source)||
       !Uri.TryCreate(e.Uri,UriKind.Absolute,out destination))return;
    if(destination.Scheme!=Uri.UriSchemeHttps||
       Uri.Compare(local,source,UriComponents.SchemeAndServer,UriFormat.SafeUnescaped,StringComparison.OrdinalIgnoreCase)!=0)return;
    if(!Entry.Check)Process.Start(new ProcessStartInfo(destination.AbsoluteUri){UseShellExecute=true});
   };
   core.NavigationStarting+=(o,e)=>{if(!e.Uri.StartsWith(home,StringComparison.OrdinalIgnoreCase))e.Cancel=true;};
   core.ContainsFullScreenElementChanged+=(o,e)=>SetFullScreen(core.ContainsFullScreenElement);
   var loaded=new TaskCompletionSource<bool>();
   core.NavigationCompleted+=(o,e)=>loaded.TrySetResult(e.IsSuccess);
   if(Entry.Check)await core.AddScriptToExecuteOnDocumentCreatedAsync(
    "if(window===top&&location.origin==='"+home.TrimEnd('/')+"')window.addEventListener('load',()=>setTimeout(()=>window.open('https://www.bilibili.com/','_blank'),0),{once:true})");
   if(Entry.CheckVideo)await core.AddScriptToExecuteOnDocumentCreatedAsync("if(window===top)"+Probe);
   core.Navigate(home);
   if(await Task.WhenAny(loaded.Task,Task.Delay(18000))!=loaded.Task||!await loaded.Task)throw new Exception("本机页面加载失败");
   web.BringToFront();loading.Visible=false;web.Focus();
   if(Entry.Check){
    string result="";
    for(int i=0;i<300;i++){
     await Task.Delay(180);
     result=await core.ExecuteScriptAsync("Boolean(document.querySelector('#online:not([hidden])') && document.querySelector('#queue .row') && document.querySelector('#line').textContent && document.querySelector('#buffer').textContent==='✓')");
     if(result=="true")break;
    }
    if(result!="true")throw new Exception("练习曲和房间初始化未完成");
    for(int i=0;i<30&&blockedAutomaticPopups==0;i++)await Task.Delay(100);
    if(blockedAutomaticPopups==0)throw new Exception("自动弹窗未被拦截");
    line+=" automatic popups blocked";
    if(Array.IndexOf(Environment.GetCommandLineArgs(),"--verify-join")>=0){
     await core.ExecuteScriptAsync("document.getElementById('publicJoin').click()");
     bool shown=false;
     for(int k=0;k<150&&!shown;k++){
      await Task.Delay(150);
      var page=guestPage==null?null:guestPage.CoreWebView2;
      if(page!=null)shown=await page.ExecuteScriptAsync("!!document.querySelector('input[maxlength=\"6\"]')")=="true";
     }
     if(!shown)throw new Exception("未打开六位号入口");
     guest.Close();line+=" six-digit join OK";
    }
    if(Entry.CheckBiliAnalysis){
     await core.ExecuteScriptAsync("$('quickAdd').click();$('q').value='BV1JHLUz4EUy';$('bsearch').click()");
     for(int i=0;i<160;i++){
      await Task.Delay(200);
      result=await core.ExecuteScriptAsync("(()=>{const row=document.querySelector('[data-bv=BV1JHLUz4EUy] .primary');if(!row)return false;row.click();return true})()");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("B站视频点歌入口未就绪");
     for(int i=0;i<80;i++){
      await Task.Delay(200);
      result=await core.ExecuteScriptAsync("(()=>{const row=document.querySelector('#matches [data-lyric-id=\"2097486090\"]');if(!row||a.lineup.length!==1)return false;row.click();return true})()");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("未找到歌词版本或提前入队");
     for(int i=0;i<80;i++){
      await Task.Delay(200);
      result=await core.ExecuteScriptAsync("Boolean($('confirmLyrics')&&!$('confirmLyrics').disabled&&$('pickPreview').textContent&&a.lineup.length===1)");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("歌词预览失败");
     await core.ExecuteScriptAsync("$('confirmLyrics').click()");
     for(int i=0;i<480;i++){
      await Task.Delay(250);
      result=await core.ExecuteScriptAsync("Boolean(!a.hasSeparator&&a.queue[1]?.biliAudio==='BV1JHLUz4EUy'&&a.queue[1]?.lrc&&a.queue[1]?.estimatedGuide&&a.queue[1].notes.length>30)");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("B站自动分析未完成 "+await core.ExecuteScriptAsync("JSON.stringify([a.hasSeparator,a.queue[1]?.biliAudio,a.queue[1]?.lrc?.length,a.queue[1]?.notes?.length,$('jobs').innerText])"));
     File.WriteAllText(Path.Combine(Entry.Base,"verify.txt"),Build.Id+" Bilibili audio, timed lyrics and automatic fallback notes OK "+await core.ExecuteScriptAsync("a.queue[1].notes.length"));
     Close();
     return;
    }
    ClientSize=new Size(740,540);
    await Task.Delay(400);
    var compact=await core.ExecuteScriptAsync("Boolean(document.querySelector('#controls').getBoundingClientRect().bottom<=innerHeight&&document.querySelector('#quickAdd').offsetWidth>0)");
    if(compact!="true")throw new Exception("小窗口布局异常");
    await CheckFullScreen(core,"stage");
    await core.ExecuteScriptAsync("document.querySelector('#quickAdd').click();document.querySelector('#demo').click()");
    await Task.Delay(900);
    if(await core.ExecuteScriptAsync("document.querySelectorAll('#queue .row').length")!="2")throw new Exception("游客点歌失败");
    WindowState=FormWindowState.Maximized;
    await Task.Delay(500);
    if(await core.ExecuteScriptAsync("document.documentElement.scrollWidth<=innerWidth+1 && document.querySelector('#controls').getBoundingClientRect().bottom<=innerHeight")!="true")throw new Exception("最大化布局异常");
    await CheckFullScreen(core,"stage");
    line+=" KTV fullscreen normal/maximized OK";
    if(Environment.GetEnvironmentVariable("ECHO_CHECK_BAND")=="1"){
     await core.ExecuteScriptAsync("$('bandRoom').click()");
     for(int retry=0;retry<50;retry++){
      if(await core.ExecuteScriptAsync("Boolean($('bandFile')&&!$('bandChoose').disabled)")=="true")break;
      await Task.Delay(150);
     }
     if(await core.ExecuteScriptAsync("Boolean($('bandFile')&&!$('bandChoose').disabled)")!="true")throw new Exception("练习室未就绪");
     await core.ExecuteScriptAsync("window.originalPracticeQueue=a.queue.map(x=>x.uid).join('|');$('bandFind').click();$('demo').click()");
     for(int step=0;step<660;step++){
      await Task.Delay(500);
      if(await core.ExecuteScriptAsync("Boolean(!$('bandMix').hidden||$('bandError').textContent)")=="true")break;
     }
     if(await core.ExecuteScriptAsync("Boolean(!$('bandMix').hidden&&document.querySelectorAll('.bandRow:not([hidden])').length>0&&document.querySelectorAll('.bandRow').length===11&&$('bandAnalysis').textContent.includes('双模型'))")!="true")throw new Exception("扩展分轨验证失败");
     for(int retry=0;retry<30;retry++){
      if(await core.ExecuteScriptAsync("Boolean($('bandInk').querySelector('svg')&&$('bandInstrument').options.length>0&&$('bandInstrument').options.length<12)")=="true")break;
      await Task.Delay(200);
     }
     if(await core.ExecuteScriptAsync("Boolean($('bandInk').querySelector('svg')&&$('bandInstrument').options.length>0&&$('bandInstrument').options.length<12)")!="true")throw new Exception("标准谱验证失败");
     core.IsMuted=true;
     await core.ExecuteScriptAsync("$('bandStand').click();$('bandRate').value='0.75';$('bandRate').onchange();$('bandLoopBar').click();$('bandPlay').click()");
     var soundCheck="Boolean($('bandLab').classList.contains('stand')&&$('bandInk').querySelector('.bandMeasure[aria-pressed=true]')&&$('bandSeek').dataset.clock==='audio'&&+$('bandSeek').value>0.3&&!playing)";
     for(int retry=0;retry<55;retry++){
      if(await core.ExecuteScriptAsync(soundCheck)=="true")break;
      await Task.Delay(150);
     }
     if(await core.ExecuteScriptAsync(soundCheck)!="true")throw new Exception("练习室变速循环或全窗读谱验证失败");
     await core.ExecuteScriptAsync("$('bandPlay').click();$('bandClear').click();$('bandStand').click();$('bandExit').click()");
     if(await core.ExecuteScriptAsync("a.queue.map(x=>x.uid).join('|')===window.originalPracticeQueue")!="true")throw new Exception("练习室修改了房间队列");
     line+=" Band direct selection, queue, detected stems, dual + standard notation, 0.75x audio loop, reader OK";
    }
    if(await core.ExecuteScriptAsync("Boolean($('stage').classList.contains('albumMode') && parseFloat(getComputedStyle($('line')).fontSize)>parseFloat(getComputedStyle($('next')).fontSize))")!="true")throw new Exception("当前歌词字号异常");
    if(await core.ExecuteScriptAsync("(()=>{$('keyDown').click(); const ok=guideKey()===-1 && appliedKey===0 && requestedKey===0; $('keyReset').click(); return ok && guideKey()===0})()")!="true")throw new Exception("个人演唱标准校验失败");
    line+=" album lyric + personal guide OK";
    if(Entry.CheckVideo){
     WindowState=FormWindowState.Normal;
     ClientSize=new Size(1380,832);
     await Task.Delay(400);
     await core.ExecuteScriptAsync("music.volume=0; control('film','BV1sbUYBpEGd')");
     await Task.Delay(900);
     await core.ExecuteScriptAsync("control('play')");
     for(int i=0;i<300;i++){
      await Task.Delay(180);
      result=await core.ExecuteScriptAsync("Boolean(videoBridge && lastVideoTime?.rate && lastVideoTime.seconds>1 && $('video').clientHeight>=$('stage').clientHeight-2 && $('video').clientWidth>=$('stage').clientWidth-2 && $('transport').contains($('skip')))");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("内嵌 MV 未就绪 "+await core.ExecuteScriptAsync("JSON.stringify([videoBridge,lastVideoTime,$('video')?.clientHeight,$('stage').clientHeight])"));
     await core.ExecuteScriptAsync("seekTo(22)");
     await Task.Delay(3200);
     if(await core.ExecuteScriptAsync("Boolean(lastVideoTime?.seconds>21&&Math.abs(mediaClock()-lastVideoTime.seconds)<.7)")!="true")throw new Exception("MV 拖动后时间校验失败");
     using(var png=File.Create(Path.Combine(Entry.Base,"verify-video.png")))await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,png);
     line+=" visible MV, seek OK";
     if(!Entry.CheckHD){
      if(await core.ExecuteScriptAsync("Boolean(window.echoProbe&&!echoProbe[0]&&echoProbe[1]&&echoProbe[9]>0)")!="true")throw new Exception("Guest KTV decode failed");
      line+=" Guest KTV "+await core.ExecuteScriptAsync("echoProbe.slice(0,4)");
     }
     if(Entry.CheckHD){await core.ExecuteScriptAsync("control('pause',mediaClock())");line+=" KTV "+await core.ExecuteScriptAsync("window.echoProbe")+await CheckSync(env,core,bridge,false);}
     if(await core.ExecuteScriptAsync("Boolean($('mvQuality').offsetWidth && ($('mvQuality').click(),$('biliSignIn') && $('refreshBili')))")!="true")throw new Exception("MV 画质菜单未加载");
     await core.ExecuteScriptAsync("dialog.close()");
    }
    // A maximized WebView may deliver its first non-fullscreen layout a few frames later.
    for(int retry=0;retry<20;retry++){
     result=await core.ExecuteScriptAsync("Boolean((matchMedia('(min-width:851px)').matches ? $('stagePlay') : $('play')).offsetWidth && $('mic').offsetHeight>=40 && $('keyValue') && $('autoKey') && typeof techniqueReview==='function' && $('skipIntro') && $('sungList') && typeof voiceRelay.send==='function' && typeof cloudProfile==='function')");
     if(result=="true")break;
     await Task.Delay(100);
    }
    if(result!="true")throw new Exception("舞台控制栏验证失败 "+await core.ExecuteScriptAsync("[$('stagePlay')?.offsetWidth,$('mic')?.offsetHeight,innerWidth,innerHeight,Boolean(document.fullscreenElement)]"));
    await core.ExecuteScriptAsync("settings()");
    await Task.Delay(300);
    if(await core.ExecuteScriptAsync("Boolean($('devices') && $('outputs') && $('scanDevices') && $('tapDelay') && $('voiceDelay') && navigator.mediaDevices.enumerateDevices)")!="true")throw new Exception("音频设备面板初始化失败");
    line+=" device selectors + timing panel OK";
    if(await core.ExecuteScriptAsync("typeof AudioContext.prototype.setSinkId==='function' && typeof music.setSinkId==='function'")=="true")line+=" output API OK";
    await core.ExecuteScriptAsync("dialog.close();window.checkRoom=[s.id,a.code];$('status').click()");
    await Task.Delay(300);
    if(await core.ExecuteScriptAsync("Boolean($('networkReadings')?.querySelector('.linkUser'))")!="true")throw new Exception("联机自检未显示");
    await core.ExecuteScriptAsync("dialog.close();$('toWatch').click()");
    for(int i=0;i<55;i++){
     await Task.Delay(150);
     result=await core.ExecuteScriptAsync("Boolean($('hallView')?.contentDocument?.querySelector('#bili')?.offsetWidth && hall.shared.latest.mode==='watch' && hall.shared.latest.code===checkRoom[1] && s.id===checkRoom[0])");
     if(result=="true")break;
    }
    if(result!="true")throw new Exception("未能同房切换到观影厅");
    await core.ExecuteScriptAsync("$('hallView').contentDocument.querySelector('#ktv').click()");
    for(int i=0;i<45;i++){
     await Task.Delay(150);
     result=await core.ExecuteScriptAsync("Boolean(hall.active() && $('hallView').hidden && $('stage').offsetWidth && s.id===checkRoom[0] && a.code===checkRoom[1] && a.queue.length>=2)");
     if(result=="true")break;
    }
    if(result!="true")throw new Exception("未能切回原有 KTV 房间");
    line+=" diagnostics + same-room switch OK";
    core.Navigate(home+"watch.html");
    for(int i=0;i<260;i++){
     await Task.Delay(180);
     result=await core.ExecuteScriptAsync("Boolean(location.pathname==='/watch.html' && document.querySelector('#online:not([hidden])') && document.querySelector('#bili')?.offsetWidth>0 && document.querySelector('#mic')?.offsetWidth>=40)");
     if(result=="true")break;
    }
    if(result!="true")throw new Exception("观影厅初始化失败");
    if(await core.ExecuteScriptAsync("Boolean($('watchPanel') && $('pickVideo') && $('deckPlay') && $('filmQueue'))")!="true")throw new Exception("放映控制区未加载");
    await CheckFullScreen(core,"screen");
    line+=" cinema fullscreen OK";
    if(Entry.CheckVideo){
     await core.ExecuteScriptAsync("openBili();$('bv').value='春日影';$('bvForm').requestSubmit()");
     for(int i=0;i<55;i++){
      await Task.Delay(180);
      result=await core.ExecuteScriptAsync("Boolean(document.querySelector('.filmResult .videoDate')?.textContent.includes('-') && document.querySelector('.filmResult .metrics') && document.querySelector('.filmResult img')?.naturalWidth>0)");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("关键词搜索未返回完整结果");
     line+=" keyword and covers OK";
     await core.ExecuteScriptAsync("dialog.close()");
     await core.ExecuteScriptAsync("movie.volume=0;movie.muted=true;sendFilm({kind:'bili',bv:'BV1sbUYBpEGd',title:'MV',duration:258})");
     await Task.Delay(850);
     await core.ExecuteScriptAsync("controls('play')");
     for(int i=0;i<300;i++){
      await Task.Delay(180);
      result=await core.ExecuteScriptAsync("Boolean(bridge?.running && bridge.seconds>0)");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("观影厅未开始播放");
     await core.ExecuteScriptAsync("controls('seek',41)");
     for(int i=0;i<40;i++){
      await Task.Delay(180);
      result=await core.ExecuteScriptAsync("Boolean(bridge?.running && bridge.seconds>=41 && bridge.seconds<51)");
      if(result=="true")break;
     }
     if(result!="true")throw new Exception("观影厅拖动失败");
     await core.ExecuteScriptAsync("togglePlay()");
     await Task.Delay(650);
     if(await core.ExecuteScriptAsync("Boolean(!playing && bridge?.paused && Math.abs(bridge.seconds-pos())<.5)")!="true")throw new Exception("观影厅暂停失败");
     line+=" video play/seek/pause OK";
     if(!Entry.CheckHD){
      if(await core.ExecuteScriptAsync("Boolean(window.echoProbe&&!echoProbe[0]&&echoProbe[1]&&echoProbe[9]>0)")!="true")throw new Exception("Guest cinema decode failed");
      line+=" Guest Watch "+await core.ExecuteScriptAsync("echoProbe.slice(0,4)");
     }
     if(Entry.CheckHD)line+=" Watch "+await core.ExecuteScriptAsync("window.echoProbe")+await CheckSync(env,core,bridge,true);
     await core.ExecuteScriptAsync("$('chooseQuality').click()");
     for(int i=0;i<25;i++){
      await Task.Delay(180);
      result=await core.ExecuteScriptAsync("Boolean(document.querySelector('#filmSheet .qualityList button') && bridge?.width && !playing)");
      if(result=="true")break;
     }
     if(result=="true")line+=" quality menu OK";
     else if(await core.ExecuteScriptAsync("Boolean(document.querySelector('#filmSheet .nativeToggle') && !playing)")=="true")line+=" native quality controls OK";
     else throw new Exception("画质菜单校验失败");
     if(Entry.CheckHD){
      var roomBefore=await core.ExecuteScriptAsync("JSON.stringify([a.code,a.film.uid])");
      await core.ExecuteScriptAsync("filmOptions.close();$('account').click();$('biliSignIn').click()");
      for(int i=0;i<100&&signIns==0;i++)await Task.Delay(160);
      if(signIns==0||biliWindow!=null||roomBefore!=await core.ExecuteScriptAsync("JSON.stringify([a.code,a.film.uid])"))throw new Exception("Bili return failed");
      line+=" signed-in return to same room OK";
     }else{
     await core.ExecuteScriptAsync("filmOptions.close();$('account').click();$('biliSignIn').click()");
     for(int i=0;i<55&&(biliWindow==null||biliWindow.Tag==null);i++)await Task.Delay(175);
     if(biliWindow==null||biliWindow.Tag==null)throw new Exception("官方登录页未就绪");
     biliWindow.Close();
     line+=" official Bilibili login window OK";}
    }
    File.WriteAllText(Path.Combine(Entry.Base,"verify.txt"),Build.Id+" "+line+" WebView2 ready, compact layout, guest queue, maximized OK");
    Close();
   }
  }catch(Exception e){if(!closing){Entry.Failure(e.ToString());Close();}}
 }
}

