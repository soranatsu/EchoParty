param([string]$Target='EchoParty.exe',[string]$SigningThumbprint=$env:ECHO_SIGNING_THUMBPRINT,
 [string]$TimestampUrl='http://timestamp.digicert.com',[switch]$SignedRelease,[switch]$UnsignedRelease)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$version=(Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$releaseName="EchoParty-v$version-win-x64.exe"
if ($SignedRelease -and $UnsignedRelease) { throw 'Choose exactly one release mode.' }
if (($SignedRelease -or $UnsignedRelease) -and !$PSBoundParameters.ContainsKey('Target')) { $Target="release/$releaseName" }
$publish=$SignedRelease -or $UnsignedRelease -or ([IO.Path]::GetFileName($Target) -like 'EchoParty-v*-win-x64.exe')
if ($publish) {
 if ([IO.Path]::GetFileName($Target) -ne $releaseName) { throw "Expected $releaseName" }
 $Target=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Target)
 if ((Test-Path -LiteralPath $Target) -or (Test-Path -LiteralPath "$Target.sha256")) { throw 'Choose an empty release directory. Existing assets are preserved.' }
 if (!$UnsignedRelease) {
  if ($SigningThumbprint -notmatch '^[0-9a-f]{40}$') { throw 'A trusted code signing certificate is required. Set ECHO_SIGNING_THUMBPRINT or use -SigningThumbprint.' }
  $cert=Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Thumbprint -eq $SigningThumbprint -and $_.HasPrivateKey }
  if (!$cert -or !$cert.Verify()) { throw 'No matching valid, trusted code signing certificate with private key.' }
 $tool=Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" | Sort-Object FullName -Descending | Select-Object -First 1
  if (!$tool) { throw 'Windows SDK SignTool is required.' }
 }
 $destination=$Target
 $Target=Join-Path (Split-Path $destination) ("candidate-"+[guid]::NewGuid().ToString('N')+'.exe')
}
python desktop\package.py
if ($LASTEXITCODE) {throw 'Package failed'}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /utf8output /codepage:65001 /platform:x64 /target:winexe /optimize+ /win32icon:desktop\party.ico /resource:desktop\app.zip,echo.zip /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /reference:desktop\runtime\Microsoft.Web.WebView2.Core.dll /reference:desktop\runtime\Microsoft.Web.WebView2.WinForms.dll "/out:$Target" desktop\EchoParty.cs desktop\Build.cs
if ($LASTEXITCODE) {throw 'Build failed'}
if ($publish) {
 if ($UnsignedRelease) {
  Write-Warning 'Explicit unsigned Windows release. Publish the SHA-256 checksum and disclose the lack of publisher signature.'
 } else {
  & $tool.FullName sign /s My /sha1 $SigningThumbprint /fd SHA256 /tr $TimestampUrl /td SHA256 $Target
  if ($LASTEXITCODE) {throw 'Signing failed'}
  & "$PSScriptRoot\verify-signature.ps1" -File $Target -Thumbprint $SigningThumbprint -Version $version
 }
 $hash=(Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash.ToLowerInvariant()
 [IO.File]::Move($Target,$destination)
 $Target=$destination
 [IO.File]::WriteAllText("$Target.sha256","$hash  $releaseName`n",[Text.Encoding]::ASCII)
} else { Write-Warning 'Unsigned local test build only. Use -SignedRelease for distribution.' }
Get-Item -LiteralPath $Target|Select-Object FullName,Length


