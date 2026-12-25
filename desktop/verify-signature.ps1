param([Parameter(Mandatory)][string]$File,[Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{40}$')][string]$Thumbprint,[string]$Version)
$ErrorActionPreference='Stop'
$item=Get-Item -LiteralPath $File
$sig=Get-AuthenticodeSignature -LiteralPath $item.FullName
if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode') {throw "Embedded Windows signature invalid: $($sig.Status)"}
if ($sig.SignerCertificate.Thumbprint -ne $Thumbprint) {throw 'Unexpected signing certificate'}
if (!$sig.TimeStamperCertificate) {throw 'Missing trusted timestamp'}
if ($Version -and ($item.VersionInfo.ProductVersion -ne $Version -or $item.VersionInfo.ProductName -ne 'EchoParty')) {throw 'Product or version mismatch'}
$tool=Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" | Sort-Object FullName -Descending | Select-Object -First 1
if (!$tool) {throw 'Windows SDK SignTool is required'}
& $tool.FullName verify /pa /all /tw $item.FullName
if ($LASTEXITCODE) {throw 'Windows trust verification failed'}
