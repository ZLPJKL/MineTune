param(
  [string]$Setup,
  [string]$WorkDir = 'D:\MineTuneQA\MineTune',
  [string]$CacheDir = 'D:\MineTuneCache',
  [string]$AppData = "$env:APPDATA\MineTune"
)

$ErrorActionPreference = 'Stop'
# The harness shell exports ELECTRON_RUN_AS_NODE=1; a packaged Electron app
# would then start as node and exit immediately.
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$regKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\264e9b1a-882b-599a-a562-478eabe3394e'
$marker = Join-Path $WorkDir '.minetune-install-root'
$uninstaller = Join-Path $WorkDir 'Uninstall MineTune.exe'
$failures = New-Object System.Collections.Generic.List[string]

function Step([string]$name) { Write-Host "== $name" }
function Check([bool]$ok, [string]$message) {
  if ($ok) { Write-Host "   ok  $message" } else { Write-Host "   FAIL $message"; $failures.Add($message) }
}
function Wait-Until([scriptblock]$condition, [int]$seconds = 60) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) { if (& $condition) { return $true }; Start-Sleep -Milliseconds 400 }
  return [bool](& $condition)
}
function Uninstall-Existing {
  if (Test-Path $uninstaller) { Start-Process -FilePath $uninstaller -ArgumentList '/S','/currentuser' | Out-Null; Wait-Until { -not (Test-Path $WorkDir) } 90 | Out-Null }
  if (Test-Path $regKey) { & reg.exe delete 'HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\264e9b1a-882b-599a-a562-478eabe3394e' /f | Out-Null }
}

if (-not $Setup) {
  $Setup = Get-ChildItem (Join-Path $PSScriptRoot '..\dist') -Filter 'MineTune-*-Setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Setup -or -not (Test-Path $Setup)) { throw 'Installer not found' }
Write-Host "installer: $Setup"

# Real user data/cache must survive the test.
$cacheBackup = $null
Step 'prepare isolated state'
Uninstall-Existing
if (Test-Path $WorkDir) { [System.IO.Directory]::Delete($WorkDir, $true) }
if (Test-Path $CacheDir) { $cacheBackup = $CacheDir + '.qa-backup'; if (Test-Path $cacheBackup) { [System.IO.Directory]::Delete($cacheBackup, $true) }; [System.IO.Directory]::Move($CacheDir, $cacheBackup) }
New-Item -ItemType Directory -Path (Join-Path $CacheDir 'beatmaps') -Force | Out-Null
'qa' | Set-Content (Join-Path $CacheDir 'beatmaps\qa.txt')
$appDataBefore = Test-Path $AppData

try {
  Step 'fresh install'
  Start-Process -FilePath $Setup -ArgumentList '/S', "/D=$WorkDir" -Wait
  Check (Test-Path $marker) 'install marker exists'
  Check (Test-Path $uninstaller) 'uninstaller exists'
  Check (Test-Path $regKey) 'uninstall registry entry exists'

  Step 'overwrite install while the app is running'
  $proc = Start-Process -FilePath (Join-Path $WorkDir 'MineTune.exe') -PassThru
  Start-Sleep -Seconds 8
  Check (-not $proc.HasExited) 'app started'
  Start-Process -FilePath $Setup -ArgumentList '/S', "/D=$WorkDir" -Wait
  Start-Sleep -Seconds 2
  Check (Test-Path $marker) 'marker survives overwrite'
  Check (Test-Path $regKey) 'registry survives overwrite'
  $stillRunning = @(Get-Process -Name MineTune -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq (Join-Path $WorkDir 'MineTune.exe') }).Count
  Check ($stillRunning -eq 0) 'installer closed the running copy before overwrite'

  Step 'uninstall'
  Start-Process -FilePath $uninstaller -ArgumentList '/S','/currentuser' | Out-Null
  $cleared = Wait-Until { -not (Test-Path $WorkDir) } 120
  Check $cleared 'install directory removed'
  Check (-not (Test-Path $regKey)) 'registry entry removed'
  Check (-not (Test-Path $CacheDir)) 'cache directory removed'
  Check ((Test-Path $AppData) -eq $appDataBefore) 'personal config preserved'
} finally {
  if ($cacheBackup -and (Test-Path $cacheBackup)) {
    if (Test-Path $CacheDir) { [System.IO.Directory]::Delete($CacheDir, $true) }
    [System.IO.Directory]::Move($cacheBackup, $CacheDir)
    Write-Host "restored real cache: $CacheDir"
  }
}

if ($failures.Count -gt 0) {
  Write-Host "`nINSTALLER QA FAILED ($($failures.Count))"
  $failures | ForEach-Object { Write-Host " - $_" }
  exit 1
}
Write-Host "`nINSTALLER QA PASSED"
exit 0
