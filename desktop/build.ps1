param([string]$Target='EchoParty.exe')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
python desktop\package.py
if ($LASTEXITCODE) {throw 'Package failed'}
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /utf8output /codepage:65001 /platform:x64 /target:winexe /optimize+ /win32icon:desktop\party.ico /resource:desktop\app.zip,echo.zip /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /reference:desktop\runtime\Microsoft.Web.WebView2.Core.dll /reference:desktop\runtime\Microsoft.Web.WebView2.WinForms.dll "/out:$Target" desktop\EchoParty.cs desktop\Build.cs
if ($LASTEXITCODE) {throw 'Build failed'}
Get-Item -LiteralPath $Target|Select-Object FullName,Length


