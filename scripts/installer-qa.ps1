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
$installGuid = '264e9b1a-882b-599a-a562-478eabe3394e'
$regKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$installGuid"
$regKeyNative = "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\$installGuid"
$installRegKey = "HKCU:\Software\$installGuid"
$installRegKeyNative = "HKCU\Software\$installGuid"
$stableRegKey = 'HKCU:\Software\MineTune'
$stableRegKeyNative = 'HKCU\Software\MineTune'
$marker = Join-Path $WorkDir '.minetune-install-root'
$uninstaller = Join-Path $WorkDir 'Uninstall MineTune.exe'
$failures = New-Object System.Collections.Generic.List[string]
$appCacheDir = Join-Path $AppData 'cache'
$localAppDataDir = Join-Path $env:LOCALAPPDATA 'MineTune'
$qaEnvKeys = @(
  'MINETUNE_STARTUP_QA_USER_DATA',
  'MINETUNE_STARTUP_QA_HIDDEN',
  'MINETUNE_STARTUP_QA_CACHE_ROOT',
  'MINETUNE_NO_DESKTOP_SHORTCUT'
)
$qaEnvOld = @{}
foreach ($key in $qaEnvKeys) {
  $qaEnvOld[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
}

function Step([string]$name) { Write-Host "== $name" }
function Check([bool]$ok, [string]$message) {
  if ($ok) { Write-Host "   ok  $message" } else { Write-Host "   FAIL $message"; $failures.Add($message) }
}
function Wait-Until([scriptblock]$condition, [int]$seconds = 60) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) { if (& $condition) { return $true }; Start-Sleep -Milliseconds 400 }
  return [bool](& $condition)
}
function Get-InstallLocation([string]$path) {
  if (-not (Test-Path $path)) { return '' }
  return [string](Get-ItemProperty $path -ErrorAction SilentlyContinue).InstallLocation
}
function Test-QaPath([string]$path) {
  if (-not $path) { return $false }
  $workRoot = $WorkDir.TrimEnd('\') + '\'
  return (($path.TrimEnd('\') + '\').StartsWith($workRoot, [System.StringComparison]::OrdinalIgnoreCase))
}
function Uninstall-Existing {
  if (Test-Path $uninstaller) {
    Start-Process -FilePath $uninstaller -ArgumentList '/S','/currentuser' | Out-Null
    Wait-Until { -not (Test-Path $WorkDir) } 90 | Out-Null
  }
}

if (-not $Setup) {
  $Setup = Get-ChildItem (Join-Path $PSScriptRoot '..\dist') -Filter 'MineTune-*-Setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Setup -or -not (Test-Path $Setup)) { throw 'Installer not found' }
Write-Host "installer: $Setup"

$runningReal = @(Get-Process -Name MineTune -ErrorAction SilentlyContinue | Where-Object {
  $path = $_.Path
  -not ($path -and (Test-QaPath $path))
})
if ($runningReal.Count -gt 0) {
  throw 'Close the installed MineTune before running installer QA: the test shares its installer registration and cache paths.'
}

# The installer uses the same AppID/registration and cache locations as a real
# installation. Preserve the real installation's registration, shortcuts and
# caches for the duration of the test; QA runs with its own keys and a
# throwaway user-data directory.
$guardDir = Join-Path $env:TEMP ('minetune-installer-qa-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $guardDir -Force | Out-Null

$guardRegKeys = @(
  @{ Label = 'uninstall'; Ps = $regKey; Native = $regKeyNative; Backup = (Join-Path $guardDir 'uninstall.reg') },
  @{ Label = 'install'; Ps = $installRegKey; Native = $installRegKeyNative; Backup = (Join-Path $guardDir 'install.reg') },
  @{ Label = 'stable'; Ps = $stableRegKey; Native = $stableRegKeyNative; Backup = (Join-Path $guardDir 'stable.reg') }
)
foreach ($entry in $guardRegKeys) {
  $entry.Exists = Test-Path $entry.Ps
  $entry.Preserve = $false
  if ($entry.Exists) {
    $entry.Preserve = -not (Test-QaPath (Get-InstallLocation $entry.Ps))
    if ($entry.Preserve) {
      & reg.exe export $entry.Native $entry.Backup /y 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path $entry.Backup)) { throw "Failed to back up registry key: $($entry.Native)" }
    }
  }
}

$shortcutTargets = @(
  @{ Path = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'MineTune.lnk'); Backup = (Join-Path $guardDir 'desktop.lnk') },
  @{ Path = (Join-Path ([Environment]::GetFolderPath('Programs')) 'MineTune.lnk'); Backup = (Join-Path $guardDir 'start-menu.lnk') }
)
foreach ($entry in $shortcutTargets) {
  $entry.Exists = Test-Path -LiteralPath $entry.Path
  if ($entry.Exists) {
    Copy-Item -LiteralPath $entry.Path -Destination $entry.Backup
  }
}

$cacheTargets = @(
  @{ Path = $CacheDir; Backup = ($CacheDir + '.qa-backup') },
  @{ Path = $appCacheDir; Backup = ($appCacheDir + '.qa-backup') },
  @{ Path = $localAppDataDir; Backup = ($localAppDataDir + '.qa-backup') }
)
foreach ($entry in $cacheTargets) {
  $entry.HasBackup = $false
  if (Test-Path -LiteralPath $entry.Path) {
    if (Test-Path -LiteralPath $entry.Backup) { throw "A previous QA cache backup still exists: $($entry.Backup)" }
    Move-Item -LiteralPath $entry.Path -Destination $entry.Backup
    $entry.HasBackup = $true
  }
}

$qaUserData = Join-Path $guardDir 'qa-userdata'
New-Item -ItemType Directory -Path $qaUserData -Force | Out-Null
$qaProcess = $null

try {
  Step 'prepare isolated state'
  Uninstall-Existing
  foreach ($entry in $guardRegKeys) {
    if (Test-Path $entry.Ps) { & reg.exe delete $entry.Native /f 2>$null | Out-Null }
  }
  if (Test-Path $WorkDir) { [System.IO.Directory]::Delete($WorkDir, $true) }
  New-Item -ItemType Directory -Path (Join-Path $CacheDir 'beatmaps') -Force | Out-Null
  'qa' | Set-Content (Join-Path $CacheDir 'beatmaps\qa.txt')
  $appDataBefore = Test-Path $AppData

  Step 'fresh install'
  Start-Process -FilePath $Setup -ArgumentList '/S', "/D=$WorkDir" -Wait
  Check (Test-Path $marker) 'install marker exists'
  Check (Test-Path $uninstaller) 'uninstaller exists'
  Check (Test-Path $regKey) 'uninstall registry entry exists'

  Step 'overwrite install while the app is running'
  $env:MINETUNE_STARTUP_QA_USER_DATA = $qaUserData
  $env:MINETUNE_STARTUP_QA_HIDDEN = '1'
  $env:MINETUNE_STARTUP_QA_CACHE_ROOT = Join-Path $qaUserData 'cache'
  $env:MINETUNE_NO_DESKTOP_SHORTCUT = '1'
  $qaProcess = Start-Process -FilePath (Join-Path $WorkDir 'MineTune.exe') -PassThru
  foreach ($key in $qaEnvKeys) {
    [Environment]::SetEnvironmentVariable($key, $qaEnvOld[$key], 'Process')
  }
  Start-Sleep -Seconds 8
  Check (-not $qaProcess.HasExited) 'app started'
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
  foreach ($entry in $cacheTargets) {
    if ($entry.HasBackup -and (Test-Path -LiteralPath $entry.Backup)) {
      if (Test-Path -LiteralPath $entry.Path) { Remove-Item -LiteralPath $entry.Path -Recurse -Force }
      Move-Item -LiteralPath $entry.Backup -Destination $entry.Path
      Write-Host "restored real cache: $($entry.Path)"
    }
  }
  foreach ($entry in $guardRegKeys) {
    if (Test-Path $entry.Ps) { & reg.exe delete $entry.Native /f 2>$null | Out-Null }
    if ($entry.Preserve) {
      & reg.exe import $entry.Backup 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0) { $failures.Add("registry restore failed: $($entry.Native)") }
    }
  }
  foreach ($entry in $shortcutTargets) {
    if (Test-Path -LiteralPath $entry.Path) { Remove-Item -LiteralPath $entry.Path -Force }
    if ($entry.Exists -and (Test-Path -LiteralPath $entry.Backup)) {
      Copy-Item -LiteralPath $entry.Backup -Destination $entry.Path -Force
    }
  }
  foreach ($key in $qaEnvKeys) {
    [Environment]::SetEnvironmentVariable($key, $qaEnvOld[$key], 'Process')
  }
  Get-Process -Name MineTune -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and (Test-QaPath $_.Path) } |
    Stop-Process -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $guardDir -Recurse -Force -ErrorAction SilentlyContinue
}

if ($failures.Count -gt 0) {
  Write-Host "`nINSTALLER QA FAILED ($($failures.Count))"
  $failures | ForEach-Object { Write-Host " - $_" }
  exit 1
}
Write-Host "`nINSTALLER QA PASSED"
exit 0
