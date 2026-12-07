$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$FallbackVersion = '0.6.0'
$FallbackFilename = 'veliq_0.6.0_x64-setup.exe'
$FallbackSha256 = '57B60C256AC265EF7B7F421C633F07B96877AC9C07086D2BF3B229B9B3852EE0'
$ManifestUrl = 'https://github.com/ffalcon3098-droid/veliq-releases/releases/latest/download/latest.json'

function Test-AllowedUrl([string]$Url) {
  return $Url -match '^https://' -or $Url -match '^http://(127\.0\.0\.1|localhost)(:\d+)?/'
}

$DownloadUrl = $null
$ExpectedSha256 = $null
$VersionLabel = $FallbackVersion

$Base = if ($env:VELIQ_BASE) { $env:VELIQ_BASE.Trim().TrimEnd('/') } else { 'https://veliq.online' }
$PreferLocalBase = $Base -match '^http://(127\.0\.0\.1|localhost)(:\d+)?$'

if (-not $PreferLocalBase) {
  try {
    $manifest = Invoke-RestMethod -Uri $ManifestUrl -TimeoutSec 8
    $win = $manifest.platforms.'windows-x86_64'
    if ($win -and $win.url -and (Test-AllowedUrl $win.url)) {
      $DownloadUrl = [string]$win.url
      if ($manifest.version) {
        $VersionLabel = [string]$manifest.version
      }
      if ($win.sha256) {
        $ExpectedSha256 = ([string]$win.sha256).ToUpperInvariant()
      }
    }
  } catch {
    # Release manifest unavailable; fall back to site-hosted artifact when VELIQ_BASE is set.
  }
}

if (-not $DownloadUrl) {
  if ($Base -and (Test-AllowedUrl "$Base/")) {
    $DownloadUrl = "$Base/downloads/$FallbackFilename"
    $ExpectedSha256 = $FallbackSha256
  } else {
    $DownloadUrl = "https://github.com/ffalcon3098-droid/veliq-releases/releases/latest/download/veliq-setup.exe"
  }
}

$TempInstaller = Join-Path ([System.IO.Path]::GetTempPath()) ("veliq-setup-" + [System.Guid]::NewGuid().ToString('N') + ".exe")

try {
  Write-Host "[veliq] Downloading VELIQ Quarz v4 (v$VersionLabel) installer..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri $DownloadUrl -OutFile $TempInstaller -UseBasicParsing

  if (-not (Test-Path $TempInstaller) -or ((Get-Item $TempInstaller).Length -lt 102400)) {
    throw "Downloaded installer is missing or incomplete."
  }

  if ($ExpectedSha256) {
    $ActualSha256 = (Get-FileHash -Path $TempInstaller -Algorithm SHA256).Hash.ToUpperInvariant()
    if ($ActualSha256 -ne $ExpectedSha256) {
      throw "SHA-256 verification failed. Expected $ExpectedSha256, got $ActualSha256."
    }
    Write-Host "[veliq] SHA-256 checksum verified." -ForegroundColor Green
  }

  Write-Host "[veliq] Stopping any running veliq instance..." -ForegroundColor DarkGray
  Get-Process -Name "veliq" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 300

  Write-Host "[veliq] Installing silently to $env:LOCALAPPDATA\veliq..." -ForegroundColor Cyan
  $proc = Start-Process -FilePath $TempInstaller -ArgumentList '/S' -Wait -PassThru
  if ($proc.ExitCode -ne 0) {
    throw "Installer exited with code $($proc.ExitCode)."
  }

  # Mandatory Windhawk XAML Engine setup for native Windows 11 Explorer & Start Menu theming
  $WindhawkExe = "C:\Program Files\Windhawk\windhawk.exe"
  if (-not (Test-Path $WindhawkExe)) {
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      Write-Host "[veliq] Installing Windhawk XAML Engine (required for native Explorer & Start theming)..." -ForegroundColor Cyan
      try {
        winget install --id RamenSoftware.Windhawk --accept-package-agreements --accept-source-agreements
      } catch {
        Write-Host "[veliq] Windhawk setup skipped or cancelled; you can install it anytime from VELIQ OS settings." -ForegroundColor Yellow
      }
    }
  } else {
    Write-Host "[veliq] Windhawk XAML Engine already installed." -ForegroundColor Green
  }

  $InstalledExe = Join-Path $env:LOCALAPPDATA "veliq\veliq.exe"
  if (Test-Path $InstalledExe) {
    Write-Host "[veliq] Installed successfully. Launching veliq..." -ForegroundColor Green
    Start-Process -FilePath $InstalledExe
  } else {
    Write-Host "[veliq] Installation completed." -ForegroundColor Green
  }
} finally {
  if (Test-Path $TempInstaller) {
    Remove-Item -Path $TempInstaller -Force -ErrorAction SilentlyContinue
  }
}
