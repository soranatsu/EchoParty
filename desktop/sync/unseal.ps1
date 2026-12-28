param([switch]$Device)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$root=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'EchoParty\PrivateSyncTrial'
$f=Join-Path $root $(if($Device){'private.dpapi'}else{'access.dpapi'})
foreach($part in @((Split-Path $root -Parent),$root,$f)){
 if((Get-Item -Force -LiteralPath $part).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Invalid device directory'}
}
$plain=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($f),$null,'CurrentUser')
try {
 $d=[Text.Encoding]::UTF8.GetString($plain)|ConvertFrom-Json
 if($Device){$d|Select-Object cert,key,owner,serverCert,endpoint,port,until|ConvertTo-Json -Compress}
 else{$d|Select-Object primary,manager|ConvertTo-Json -Compress}
}finally{[Array]::Clear($plain,0,$plain.Length)}
