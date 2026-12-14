# Installer lifecycle QA. Runs against a throwaway install root and preserves
# any real registration, shortcuts, and caches. Set -PreviousSetup to exercise
# an upgrade from an older installer.
param(
  [string]$Setup,
  [string]$PreviousSetup = '',
  [string]$WorkDir = 'D:\MineTuneQA\MineTune',
  [string]$CacheDir = 'D:\MineTuneCache',
  [string]$AppData = "$env:APPDATA\MineTune"
)

$ErrorActionPreference = 'Stop'
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue

$installGuid = '264e9b1a-882b-599a-a562-478eabe3394e'
$regKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$installGuid"
$regKeyNative = "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\$installGuid"
$installRegKey = "HKCU:\Software\$installGuid"
$installRegKeyNative = "HKCU\Software\$installGuid"
$stableRegKey = 'HKCU:\Software\MineTune'
$stableRegKeyNative = 'HKCU\Software\MineTune'
$qaRoot = Split-Path -Parent $WorkDir
$altDir = Join-Path $qaRoot 'Alt\MineTune'
$finalDir = Join-Path $qaRoot 'Final\MineTune'
$movedDir = Join-Path $qaRoot 'Moved'
$testPaths = @($WorkDir, $altDir, $finalDir, $movedDir)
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
$fallbackDir = $null
foreach ($drive in @('D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z')) {
  if (Test-Path -LiteralPath ($drive + ':\')) { $fallbackDir = "${drive}:\MineTune"; break }
}
if (-not $fallbackDir) { $fallbackDir = Join-Path $env:LOCALAPPDATA 'Programs\MineTune' }
$canTestDefaultPath = -not (Test-Path -LiteralPath $fallbackDir)
if ($canTestDefaultPath) {
  # If default-path selection regresses, the installer would create this
  # fallback folder. Include it in test cleanup only when it is known absent.
  $testPaths += $fallbackDir
} else {
  Write-Host "default-path test skipped: fallback path already exists: $fallbackDir"
}

function Step([string]$name) { Write-Host "`n== $name" }
function Check([bool]$ok, [string]$message) {
  if ($ok) { Write-Host "   ok  $message" } else { Write-Host "   FAIL $message"; $failures.Add($message) }
}
function Wait-Until([scriptblock]$condition, [int]$seconds = 60) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (& $condition) { return $true }
    Start-Sleep -Milliseconds 400
  }
  return [bool](& $condition)
}
function Test-UnderQaRoot([string]$path) {
  if (-not $path) { return $false }
  $root = $qaRoot.TrimEnd('\') + '\'
  return (($path.TrimEnd('\') + '\').StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase))
}
function Get-InstallLocation([string]$path) {
  if (-not (Test-Path $path)) { return '' }
  return [string](Get-ItemProperty $path -ErrorAction SilentlyContinue).InstallLocation
}
function Get-MineTuneUninstallEntries {
  $roots = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
  )
  $rows = @()
  foreach ($root in $roots) {
    if (-not (Test-Path $root)) { continue }
    Get-ChildItem $root -ErrorAction SilentlyContinue | ForEach-Object {
      $value = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue
      if ($value.DisplayName -like 'MineTune*') {
        $rows += [pscustomobject]@{
          Key = $_.PSPath
          DisplayName = $value.DisplayName
          InstallLocation = $value.InstallLocation
          UninstallString = $value.UninstallString
        }
      }
    }
  }
  return $rows
}
function Get-ShortcutTarget([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return '' }
  try {
    $shell = New-Object -ComObject WScript.Shell
    return [string]$shell.CreateShortcut($path).TargetPath
  } catch {
    return ''
  }
}
function Test-IsTestProcessPath([string]$path) {
  if (-not $path) { return $false }
  foreach ($testPath in $testPaths) {
    if (($path.TrimEnd('\') + '\').StartsWith($testPath.TrimEnd('\') + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
      return $true
    }
  }
  return $false
}
function Get-TestProcesses {
  return @(Get-Process -Name MineTune -ErrorAction SilentlyContinue | Where-Object { Test-IsTestProcessPath $_.Path })
}
function Stop-TestProcesses {
  Get-Process -Name MineTune -ErrorAction SilentlyContinue | Where-Object { Test-IsTestProcessPath $_.Path } | Stop-Process -Force -ErrorAction SilentlyContinue
}
function Remove-TestDir([string]$path) {
  if (Test-Path -LiteralPath $path) {
    try { [System.IO.Directory]::Delete($path, $true) } catch {}
  }
}
function Remove-AllTestInstalls {
  Stop-TestProcesses
  foreach ($path in $testPaths) {
    $uninstaller = Join-Path $path 'Uninstall MineTune.exe'
    if (Test-Path -LiteralPath $uninstaller) {
      Start-Process -FilePath $uninstaller -ArgumentList '/S','/currentuser' | Out-Null
      Wait-Until { -not (Test-Path -LiteralPath $path) } 60 | Out-Null
    }
    Remove-TestDir $path
  }
}
function Start-QaApp([string]$path) {
  $env:MINETUNE_STARTUP_QA_USER_DATA = Join-Path $guardDir 'qa-userdata'
  $env:MINETUNE_STARTUP_QA_HIDDEN = '1'
  $env:MINETUNE_STARTUP_QA_CACHE_ROOT = Join-Path $guardDir 'qa-userdata\cache'
  $env:MINETUNE_NO_DESKTOP_SHORTCUT = '1'
  $process = Start-Process -FilePath (Join-Path $path 'MineTune.exe') -PassThru
  foreach ($key in $qaEnvKeys) {
    [Environment]::SetEnvironmentVariable($key, $qaEnvOld[$key], 'Process')
  }
  return $process
}
function Install-At([string]$path) {
  Invoke-Setup $Setup $path
}
function Invoke-Setup([string]$setupFile, [string]$path) {
  $result = Start-Process -FilePath $setupFile -ArgumentList '/S','/currentuser',"/D=$path" -Wait -PassThru
  Check ($result.ExitCode -eq 0) "installer exit code 0 at $path (got $($result.ExitCode))"
}

if (-not $Setup) {
  $Setup = Get-ChildItem (Join-Path $PSScriptRoot '..\dist') -Filter 'MineTune-*-Setup.exe' |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $Setup -or -not (Test-Path $Setup)) { throw 'Installer not found' }
if ($PreviousSetup -and -not (Test-Path $PreviousSetup)) { throw "Previous installer not found: $PreviousSetup" }
$packageVersion = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\package.json'), [System.Text.Encoding]::UTF8) | ConvertFrom-Json).version
Write-Host "installer: $Setup"
if ($PreviousSetup) { Write-Host "previous installer for upgrade test: $PreviousSetup" }
Write-Host "test paths: $($testPaths -join ' | ')"

$runningReal = @(Get-Process -Name MineTune -ErrorAction SilentlyContinue | Where-Object {
  $path = $_.Path
  -not ($path -and (Test-UnderQaRoot $path))
})
if ($runningReal.Count -gt 0) {
  throw 'Close the installed MineTune before running installer QA: the test shares its installer registration and cache paths.'
}

$guardDir = Join-Path $env:TEMP ('minetune-lifecycle-qa-' + [guid]::NewGuid().ToString('N'))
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
    $entry.Preserve = -not (Test-UnderQaRoot (Get-InstallLocation $entry.Ps))
    if ($entry.Preserve) {
      & reg.exe export $entry.Native $entry.Backup /y 2>$null | Out-Null
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path $entry.Backup)) { throw "Failed to back up registry key: $($entry.Native)" }
    }
  }
}

$shortcutTargets = @(
  @{ Path = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'MineTune.lnk'); Backup = (Join-Path $guardDir 'desktop.lnk') },
  @{ Path = (Join-Path ([Environment]::GetFolderPath('Programs')) 'MineTune.lnk'); Backup = (Join-Path $guardDir 'start-menu.lnk') },
  @{ Path = (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\MineTune.lnk'); Backup = (Join-Path $guardDir 'taskbar.lnk') },
  @{ Path = (Join-Path $env:PUBLIC 'Desktop\MineTune.lnk'); Backup = (Join-Path $guardDir 'public-desktop.lnk') },
  @{ Path = (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\MineTune.lnk'); Backup = (Join-Path $guardDir 'common-start-menu.lnk') }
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

$desktopShortcut = $shortcutTargets[0].Path
$startMenuShortcut = $shortcutTargets[1].Path
$appDataBefore = Test-Path $AppData
$qaUserData = Join-Path $guardDir 'qa-userdata'
New-Item -ItemType Directory -Path $qaUserData -Force | Out-Null

try {
  Step 'prepare isolated state'
  Remove-AllTestInstalls
  foreach ($entry in $guardRegKeys) {
    if (Test-Path $entry.Ps) { & reg.exe delete $entry.Native /f 2>$null | Out-Null }
  }
  foreach ($entry in $shortcutTargets) {
    if (Test-Path -LiteralPath $entry.Path) { Remove-Item -LiteralPath $entry.Path -Force -ErrorAction SilentlyContinue }
  }
  if (Test-Path $CacheDir) { [System.IO.Directory]::Delete($CacheDir, $true) }
  if (Test-Path $localAppDataDir) { [System.IO.Directory]::Delete($localAppDataDir, $true) }
  foreach ($entry in @((Join-Path $qaUserData 'cache'))) {
    if (Test-Path $entry) { [System.IO.Directory]::Delete($entry, $true) }
  }
  $baseEntries = @(Get-MineTuneUninstallEntries)
  Check ($baseEntries.Count -eq 0) "no MineTune uninstall entry at start (found $($baseEntries.Count))"

  Step '1. fresh install to A'
  if ($PreviousSetup) {
    Invoke-Setup $PreviousSetup $WorkDir
  } else {
    Install-At $WorkDir
  }
  Check (Test-Path (Join-Path $WorkDir '.minetune-install-root')) 'A has ownership marker'
  Check (Test-Path (Join-Path $WorkDir 'Uninstall MineTune.exe')) 'A has uninstaller'
  Check ((Get-InstallLocation $regKey) -eq $WorkDir) 'uninstall registry points to A'
  Check (@(Get-MineTuneUninstallEntries).Count -eq 1) 'exactly one uninstall entry after fresh install'
  Check ((Get-ShortcutTarget $desktopShortcut) -eq (Join-Path $WorkDir 'MineTune.exe')) 'desktop shortcut targets A'
  Check ((Get-ShortcutTarget $startMenuShortcut) -eq (Join-Path $WorkDir 'MineTune.exe')) 'start menu shortcut targets A'

  Step '2. overwrite same path while A is running'
  $proc = Start-QaApp $WorkDir
  Start-Sleep -Seconds 7
  Check (-not $proc.HasExited) 'A app started'
  Install-At $WorkDir
  Start-Sleep -Seconds 2
  Check (Test-Path (Join-Path $WorkDir 'Uninstall MineTune.exe')) 'A uninstaller remains after overwrite'
  Check (Test-Path (Join-Path $WorkDir '.minetune-install-root')) 'A marker remains after overwrite'
  Check ((Get-InstallLocation $regKey) -eq $WorkDir) 'uninstall registry still points to A'
  Check ([string](Get-ItemProperty $regKey).DisplayVersion -eq $packageVersion) "display version updated to $packageVersion"
  Check (@(Get-MineTuneUninstallEntries).Count -eq 1) 'exactly one uninstall entry after overwrite'
  $leftA = @(Get-Process -Name MineTune -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$WorkDir\*" })
  Check ($leftA.Count -eq 0) 'installer closed A before overwrite'

  Step '3. install to B while A is running (old copy must be cleaned)'
  $proc = Start-QaApp $WorkDir
  Start-Sleep -Seconds 7
  Check (-not $proc.HasExited) 'A app restarted for cross-path install'
  Install-At $altDir
  Check (Wait-Until { -not (Test-Path $WorkDir) } 30) 'old A directory removed when installing to B'
  if (Test-Path $WorkDir) {
    Write-Host "   A leftover entries: $(@(Get-ChildItem -LiteralPath $WorkDir -Force -ErrorAction SilentlyContinue).Count)"
    Write-Host "   A leftover uninstaller: $(Test-Path (Join-Path $WorkDir 'Uninstall MineTune.exe')) marker: $(Test-Path (Join-Path $WorkDir '.minetune-install-root'))"
  }
  Check (Test-Path (Join-Path $altDir '.minetune-install-root')) 'B has ownership marker'
  Check (Test-Path (Join-Path $altDir 'Uninstall MineTune.exe')) 'B has uninstaller'
  Check ((Get-InstallLocation $regKey) -eq $altDir) 'uninstall registry points to B'
  $entriesB = @(Get-MineTuneUninstallEntries)
  Check ($entriesB.Count -eq 1) "exactly one uninstall entry after install to B (found $($entriesB.Count))"
  Check ((Get-ShortcutTarget $desktopShortcut) -eq (Join-Path $altDir 'MineTune.exe')) 'desktop shortcut targets B'
  Check ((Get-ShortcutTarget $startMenuShortcut) -eq (Join-Path $altDir 'MineTune.exe')) 'start menu shortcut targets B'
  Check (@(Get-TestProcesses).Count -eq 0) 'old A app process was closed'

  Step '4. move B to a renamed folder and start it to self-heal'
  Stop-TestProcesses
  Start-Sleep -Seconds 1
  Move-Item -LiteralPath $altDir -Destination $movedDir
  $proc = Start-QaApp $movedDir
  Start-Sleep -Seconds 7
  Check (-not $proc.HasExited) 'moved app started'
  Check (Wait-Until { (Get-InstallLocation $regKey) -eq $movedDir } 20) 'self-heal updated uninstall registry to moved folder'
  Check ((Get-ShortcutTarget $desktopShortcut) -eq (Join-Path $movedDir 'MineTune.exe')) 'self-heal updated desktop shortcut'
  Check ((Get-ShortcutTarget $startMenuShortcut) -eq (Join-Path $movedDir 'MineTune.exe')) 'self-heal updated start menu shortcut'

  Step '5. install to C while the moved app is running (relocated old copy must be cleaned)'
  Install-At $finalDir
  Check (Wait-Until { -not (Test-Path $movedDir) } 30) 'relocated old directory removed on reinstall'
  Check (Test-Path (Join-Path $finalDir 'Uninstall MineTune.exe')) 'C installed'
  Check ((Get-InstallLocation $regKey) -eq $finalDir) 'uninstall registry points to C'
  $entriesC = @(Get-MineTuneUninstallEntries)
  Check ($entriesC.Count -eq 1) "exactly one uninstall entry after relocated reinstall (found $($entriesC.Count))"
  Check ((Get-ShortcutTarget $desktopShortcut) -eq (Join-Path $finalDir 'MineTune.exe')) 'desktop shortcut targets C'
  Check (@(Get-TestProcesses).Count -eq 0) 'moved app process was closed by installer'

  Step '5b. installer without /D reuses the existing installation'
  if ($canTestDefaultPath) {
    $defaultSetup = Start-Process -FilePath $Setup -ArgumentList '/S','/currentuser' -Wait -PassThru
    Check ($defaultSetup.ExitCode -eq 0) 'default-path installer exited 0'
    Check ((Get-InstallLocation $regKey) -eq $finalDir) 'default install path reused existing C install'
    Check (Test-Path (Join-Path $finalDir 'Uninstall MineTune.exe')) 'C install survived default-path install'
    Check (-not (Test-Path -LiteralPath $fallbackDir)) 'no fallback install directory was created'
  } else {
    Write-Host "   skipped: $fallbackDir exists before the test"
  }

  Step '6. uninstall while C is running'
  $proc = Start-QaApp $finalDir
  Start-Sleep -Seconds 7
  Check (-not $proc.HasExited) 'C app started'
  $uninstaller = Join-Path $finalDir 'Uninstall MineTune.exe'
  Start-Process -FilePath $uninstaller -ArgumentList '/S','/currentuser' | Out-Null
  $cleanupDone = Wait-Until {
    (-not (Test-Path $finalDir)) -and
    (-not (Test-Path $regKey)) -and
    (-not (Test-Path $installRegKey)) -and
    (-not (Test-Path $stableRegKey)) -and
    (-not (Test-Path $desktopShortcut)) -and
    (-not (Test-Path $startMenuShortcut))
  } 90
  Check $cleanupDone 'uninstall cleanup completed (files, registry, shortcuts)'
  Check (@(Get-TestProcesses).Count -eq 0) 'app process gone after uninstall'
  Check (-not (Test-Path $regKey)) 'uninstall registry entry removed'
  Check (-not (Test-Path $installRegKey)) 'install registry key removed'
  Check (-not (Test-Path $stableRegKey)) 'stable registry key removed'
  Check (@(Get-MineTuneUninstallEntries).Count -eq 0) 'no repeat uninstall entry after uninstall'
  Check (-not (Test-Path $desktopShortcut)) 'desktop shortcut removed'
  Check (-not (Test-Path $startMenuShortcut)) 'start menu shortcut removed'
  Check (-not (Test-Path $CacheDir)) 'D cache removed'
  Check (-not (Test-Path $localAppDataDir)) 'local app data removed'
  Check ((Test-Path $AppData) -eq $appDataBefore) 'personal config preserved'
  foreach ($path in $testPaths) {
    Check (-not (Test-Path -LiteralPath $path)) "test path clean: $path"
  }
} finally {
  Stop-TestProcesses
  Remove-AllTestInstalls
  foreach ($testPath in $testPaths) { Remove-TestDir $testPath }
  foreach ($testPath in @((Join-Path $qaRoot 'Alt'), (Join-Path $qaRoot 'Final'))) { Remove-TestDir $testPath }
  if (Test-Path $CacheDir) { [System.IO.Directory]::Delete($CacheDir, $true) }
  if (Test-Path $appCacheDir) { [System.IO.Directory]::Delete($appCacheDir, $true) }
  if (Test-Path $localAppDataDir) { [System.IO.Directory]::Delete($localAppDataDir, $true) }
  foreach ($entry in $cacheTargets) {
    if ($entry.HasBackup -and (Test-Path -LiteralPath $entry.Backup)) {
      if (Test-Path -LiteralPath $entry.Path) { [System.IO.Directory]::Delete($entry.Path, $true) }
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
  if ($baseEntries -and $baseEntries.Count -gt 0) {
    Write-Host "base uninstall entries: $($baseEntries.Count)"
  }
  if (Test-Path -LiteralPath $guardDir) {
    try { [System.IO.Directory]::Delete($guardDir, $true) } catch {}
  }
}

if ($failures.Count -gt 0) {
  Write-Host "`nLIFECYCLE QA FAILED ($($failures.Count))"
  $failures | ForEach-Object { Write-Host " - $_" }
  exit 1
}
Write-Host "`nLIFECYCLE QA PASSED"
exit 0
