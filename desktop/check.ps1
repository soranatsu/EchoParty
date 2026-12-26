param([string]$Target='EchoParty.exe',[switch]$HD,[switch]$Video,[switch]$BiliAnalysis)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:TEMP ('EchoParty-check-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $dir|Out-Null
$exe=Join-Path $dir 'EchoParty.exe'
Copy-Item -LiteralPath $Target -Destination $exe
$busy=@()
try{
 foreach($port in 15886,15887){
 $socket=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port)
 $socket.Start()
 $busy+=$socket
 }
 $verify=if($HD){'--verify-hd'}elseif($BiliAnalysis){'--verify-bili-analysis'}elseif($Video){'--verify-mv'}else{'--verify'}
 $p=Start-Process -FilePath $exe -WorkingDirectory $dir -ArgumentList $verify -WindowStyle Hidden -PassThru
 if(!$p.WaitForExit($(if($env:ECHO_CHECK_BAND -eq '1'){450000}elseif($BiliAnalysis -or $HD){360000}else{175000}))){throw 'Verify timeout'}
 if ($p.ExitCode -ne 0){Get-Content "$env:LOCALAPPDATA\EchoParty\startup-error.txt" -ErrorAction SilentlyContinue;throw "Verification failed $($p.ExitCode)"}
 Get-Content "$env:LOCALAPPDATA\EchoParty\verify.txt"
}finally{foreach($socket in $busy){$socket.Stop()}}

