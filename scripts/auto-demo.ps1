<#
.SYNOPSIS
    VELIQ v0.6.3 - Tam Otomatik Gercek Windows 11 Demo Video Kaydedici v2 (Eller Serbest)

.DESCRIPTION
    1. Temiz bos bir Windows 11 Sanal Masaustu acar (Win+Ctrl+D).
    2. Yalnizca ana monitoru (1920x1080) 60 FPS FFmpeg ile gercek olarak kaydeder.
    3. Windows UI Automation (Button/TabItem oncelikli + ScrollIntoView + Invoke/Select garantili)
       ve akici imlec hareketleriyle GERCEK VELIQ v0.6.3 ozelliklerinin TAMAMINI pat pat gosterir:
       - Temiz Masaustu (Ust Bar + Alt Dock + HUD)
       - Start Menu -> Temalar (Gruvbox Matte -> Catppuccin Mocha -> Tokyo Night)
       - Start Menu -> AI & Tools
       - Task Manager (Processes -> Performance canli grafikler)
       - Displays (Res / Hz / Rotate / Extend)
       - Per-App Audio Mixer
       - System Tray (^)
       - Files + Live Inspector (Space)
       - Minimal ASCII Screensaver
    4. Kaydi temizce bitirir, gecici sanal masaustunu kapatir (Win+Ctrl+F4), MP4 + WebM + QA karelerini uretir.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\auto-demo.ps1
#>

[CmdletBinding()]
param(
    [int]$CountdownSeconds = 3,
    [double]$SpeedMultiplier = 1.15,
    [switch]$SkipWebm
)

$ErrorActionPreference = 'Continue'

# --- Resolve paths ---
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$RawDir = Join-Path $env:USERPROFILE "Videos\VeliqCaptures"
$RawMp4 = Join-Path $RawDir "veliq-raw-demo.mp4"
$WebMp4 = Join-Path $RepoRoot "website\public\veliq-demo.mp4"
$WebWebm = Join-Path $RepoRoot "website\public\veliq-demo.webm"
$DocsMp4 = Join-Path $RepoRoot "docs\assets\veliq-v0.6.3-demo.mp4"

$ScratchDir = "C:\Users\ROBONENTA\.gemini\antigravity\brain\529c7a76-f6b4-4962-b775-acf8791b11a0\scratch"
$FramesDir = Join-Path $ScratchDir "demo_frames"
$LogPath = Join-Path $ScratchDir "demo_run.log"

New-Item -ItemType Directory -Force -Path $RawDir | Out-Null
New-Item -ItemType Directory -Force -Path (Split-Path $WebMp4 -Parent) | Out-Null
New-Item -ItemType Directory -Force -Path (Split-Path $DocsMp4 -Parent) | Out-Null
New-Item -ItemType Directory -Force -Path $FramesDir | Out-Null

Get-ChildItem -Path $FramesDir -Filter "*.jpg" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
"" | Set-Content -Path $LogPath -Encoding UTF8

$script:StartClock = [System.Diagnostics.Stopwatch]::StartNew()

function Write-Log {
    param([string]$Message, [string]$Color = "Gray")
    $elapsed = "{0:00.0}s" -f $script:StartClock.Elapsed.TotalSeconds
    $line = "[$elapsed] $Message"
    Add-Content -Path $LogPath -Value $line -Encoding UTF8
    Write-Host $line -ForegroundColor $Color
}

# --- Find FFmpeg ---
function Resolve-FfmpegPath {
    $cmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
    if ($cmd -and (Test-Path $cmd.Source)) {
        return $cmd.Source
    }
    $wingetRoot = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages"
    if (Test-Path $wingetRoot) {
        $found = Get-ChildItem -Path $wingetRoot -Recurse -Filter "ffmpeg.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found) {
            return $found.FullName
        }
    }
    return $null
}

$FfmpegExe = Resolve-FfmpegPath
if (-not $FfmpegExe) {
    Write-Host "HATA: ffmpeg.exe bulunamadi! 'winget install Gyan.FFmpeg' ile kurabilirsiniz." -ForegroundColor Red
    exit 1
}

# --- Ensure VELIQ is running ---
$veliqProcs = @(Get-Process -Name "veliq" -ErrorAction SilentlyContinue)
if ($veliqProcs.Count -eq 0) {
    $installedExe = Join-Path $env:LOCALAPPDATA "veliq\veliq.exe"
    if (Test-Path $installedExe) {
        Write-Host "VELIQ baslatiliyor: $installedExe" -ForegroundColor Cyan
        Start-Process -FilePath $installedExe
        Start-Sleep -Seconds 3
        $veliqProcs = @(Get-Process -Name "veliq" -ErrorAction SilentlyContinue)
    }
}
if ($veliqProcs.Count -eq 0) {
    Write-Host "HATA: VELIQ calismiyor! Once VELIQ'i baslatin." -ForegroundColor Red
    exit 1
}

# --- Load .NET UIAutomation + Forms + Win32 native input ---
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName WindowsBase

if (-not ("VeliqAutoWin32V2" -as [type])) {
    Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class VeliqAutoWin32V2
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("kernel32.dll")]
    public static extern IntPtr GetConsoleWindow();

    public const uint MOUSEEVENTF_LEFTDOWN  = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP    = 0x0004;
    public const uint MOUSEEVENTF_WHEEL     = 0x0800;
    public const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    public const uint KEYEVENTF_KEYUP       = 0x0002;
    public const uint WM_CLOSE              = 0x0010;
    public const int  SW_MINIMIZE           = 6;
    public const int  SW_RESTORE            = 9;

    private static uint KeyFlags(byte vk, bool isUp)
    {
        uint flags = isUp ? KEYEVENTF_KEYUP : 0;
        if (vk == 0x5B || vk == 0x5C || (vk >= 0x21 && vk <= 0x2E))
        {
            flags |= KEYEVENTF_EXTENDEDKEY;
        }
        return flags;
    }

    public static void SmoothMove(int targetX, int targetY, int durationMs)
    {
        POINT start;
        GetCursorPos(out start);
        int steps = Math.Max(8, durationMs / 10);
        double stepDelay = (double)durationMs / steps;
        for (int i = 1; i <= steps; i++)
        {
            double t = (double)i / steps;
            double ease = t < 0.5 ? 4.0 * t * t * t : 1.0 - Math.Pow(-2.0 * t + 2.0, 3.0) / 2.0;
            int cx = (int)Math.Round(start.X + (targetX - start.X) * ease);
            int cy = (int)Math.Round(start.Y + (targetY - start.Y) * ease);
            SetCursorPos(cx, cy);
            Thread.Sleep((int)Math.Max(5, stepDelay));
        }
        SetCursorPos(targetX, targetY);
    }

    public static void LeftClick()
    {
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
        Thread.Sleep(50);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }

    public static void ScrollWheel(int delta)
    {
        mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, UIntPtr.Zero);
    }

    public static void PressKey(byte vk)
    {
        keybd_event(vk, 0, KeyFlags(vk, false), UIntPtr.Zero);
        Thread.Sleep(45);
        keybd_event(vk, 0, KeyFlags(vk, true), UIntPtr.Zero);
    }

    public static void PressChord(byte[] vks)
    {
        for (int i = 0; i < vks.Length; i++)
        {
            keybd_event(vks[i], 0, KeyFlags(vks[i], false), UIntPtr.Zero);
            Thread.Sleep(25);
        }
        Thread.Sleep(75);
        for (int i = vks.Length - 1; i >= 0; i--)
        {
            keybd_event(vks[i], 0, KeyFlags(vks[i], true), UIntPtr.Zero);
            Thread.Sleep(20);
        }
    }

    public static IntPtr[] GetVisibleWindowsForPids(uint[] pids)
    {
        var pidSet = new HashSet<uint>(pids);
        var list = new List<IntPtr>();
        EnumWindows((hWnd, lParam) =>
        {
            if (!IsWindowVisible(hWnd)) return true;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pidSet.Contains(pid))
            {
                list.Add(hWnd);
            }
            return true;
        }, IntPtr.Zero);
        return list.ToArray();
    }

    public static string GetTitle(IntPtr hWnd)
    {
        var sb = new StringBuilder(256);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }
}
"@
}

# --- Primary monitor geometry ---
$PrimaryBounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$MonX = $PrimaryBounds.X
$MonY = $PrimaryBounds.Y
$MonW = $PrimaryBounds.Width
$MonH = $PrimaryBounds.Height

# Pass 1: interactive controls only (Button, TabItem, MenuItem) -> exact full-button bounding rect!
$UiaInteractiveCond = New-Object System.Windows.Automation.OrCondition(
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)),
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::TabItem)),
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem))
)

# Pass 2 fallback: Group / Text
$UiaFallbackCond = New-Object System.Windows.Automation.OrCondition(
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Group)),
    (New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text))
)

function Get-VeliqPids {
    $ids = @(Get-Process -Name "veliq" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
    $arr = New-Object uint32[] $ids.Count
    for ($i = 0; $i -lt $ids.Count; $i++) { $arr[$i] = [uint32]$ids[$i] }
    return ,$arr
}

function Search-VeliqCondition {
    param(
        [IntPtr[]]$Hwnds,
        [System.Windows.Automation.Condition]$Condition,
        [string[]]$Patterns,
        [switch]$TopBarOnly,
        [switch]$ContentOnly,
        [switch]$AllowOffscreen
    )

    foreach ($hwnd in $Hwnds) {
        try {
            $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
            if ($null -eq $root) { continue }

            $winRect = $root.Current.BoundingRectangle
            if ($winRect.IsEmpty -or $winRect.Width -lt 10 -or $winRect.Height -lt 10) { continue }
            if ($winRect.X -lt ($MonX - 20) -or $winRect.X -ge ($MonX + $MonW)) { continue }

            if ($TopBarOnly -and $winRect.Y -gt ($MonY + 70)) { continue }
            if ($ContentOnly -and ($winRect.Y + $winRect.Height) -lt ($MonY + 80)) { continue }

            $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $Condition)
            if ($null -eq $nodes -or $nodes.Count -eq 0) { continue }

            for ($i = 0; $i -lt $nodes.Count; $i++) {
                $el = $nodes.Item($i)
                try {
                    $name = $el.Current.Name
                    $help = $el.Current.HelpText
                    $combined = "$name | $help"

                    $matched = $false
                    foreach ($pat in $Patterns) {
                        if ($combined.IndexOf($pat, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                            $matched = $true
                            break
                        }
                    }
                    if (-not $matched) { continue }

                    if (-not $AllowOffscreen -and $el.Current.IsOffscreen) { continue }

                    # If offscreen allowed, scroll element into view first!
                    if ($el.Current.IsOffscreen) {
                        $scrollPat = $null
                        if ($el.TryGetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern, [ref]$scrollPat)) {
                            $scrollPat.ScrollIntoView()
                            Start-Sleep -Milliseconds 250
                        }
                    }

                    $rect = $el.Current.BoundingRectangle
                    if ($rect.IsEmpty -or $rect.Width -lt 8 -or $rect.Height -lt 8) { continue }
                    if ($rect.X -lt $MonX -or ($rect.X + $rect.Width) -gt ($MonX + $MonW + 6)) { continue }
                    if ($rect.Y -lt $MonY -or ($rect.Y + $rect.Height) -gt ($MonY + $MonH + 6)) { continue }

                    if ($TopBarOnly -and $rect.Y -gt ($MonY + 56)) { continue }
                    if ($ContentOnly -and $rect.Y -lt ($MonY + 46)) { continue }

                    return [PSCustomObject]@{
                        Element = $el
                        Hwnd    = $hwnd
                        Name    = $name
                        Help    = $help
                        X       = [int][Math]::Round($rect.X)
                        Y       = [int][Math]::Round($rect.Y)
                        Width   = [int][Math]::Round($rect.Width)
                        Height  = [int][Math]::Round($rect.Height)
                    }
                } catch {}
            }
        } catch {}
    }
    return $null
}

function Find-VeliqTarget {
    param(
        [string[]]$Patterns,
        [switch]$TopBarOnly,
        [switch]$ContentOnly,
        [switch]$AllowOffscreen,
        [int]$TimeoutMs = 2800
    )

    $deadline = [DateTime]::UtcNow.AddMilliseconds($TimeoutMs)
    while ([DateTime]::UtcNow -lt $deadline) {
        $pids = Get-VeliqPids
        if ($pids.Length -eq 0) { return $null }
        $hwnds = [VeliqAutoWin32V2]::GetVisibleWindowsForPids($pids)

        # Pass 1: Interactive controls (Button, TabItem, MenuItem)
        $hit = Search-VeliqCondition -Hwnds $hwnds -Condition $UiaInteractiveCond -Patterns $Patterns -TopBarOnly:$TopBarOnly -ContentOnly:$ContentOnly -AllowOffscreen:$AllowOffscreen
        if ($null -ne $hit) { return $hit }

        # Pass 2: Fallback Group/Text
        $hit = Search-VeliqCondition -Hwnds $hwnds -Condition $UiaFallbackCond -Patterns $Patterns -TopBarOnly:$TopBarOnly -ContentOnly:$ContentOnly -AllowOffscreen:$AllowOffscreen
        if ($null -ne $hit) { return $hit }

        Start-Sleep -Milliseconds 180
    }
    return $null
}

function Click-Veliq {
    param(
        [string]$StepLabel,
        [string[]]$Patterns,
        [switch]$TopBarOnly,
        [switch]$ContentOnly,
        [switch]$AllowOffscreen,
        [switch]$AlsoInvokeUia,
        [double]$OffsetXRatio = 0.50,
        [double]$OffsetYRatio = 0.50,
        [int]$MoveMs = 250,
        [int]$TimeoutMs = 2800
    )

    $target = Find-VeliqTarget -Patterns $Patterns -TopBarOnly:$TopBarOnly -ContentOnly:$ContentOnly -AllowOffscreen:$AllowOffscreen -TimeoutMs $TimeoutMs
    if ($null -eq $target) {
        Write-Log "MISS: $StepLabel (aranan: $($Patterns -join ', '))" "Yellow"
        return $false
    }

    if ($ContentOnly -and $target.Hwnd -ne [IntPtr]::Zero) {
        [void][VeliqAutoWin32V2]::SetForegroundWindow($target.Hwnd)
        Start-Sleep -Milliseconds 70
    }

    $cx = [int][Math]::Round($target.X + ($target.Width * $OffsetXRatio))
    $cy = [int][Math]::Round($target.Y + ($target.Height * $OffsetYRatio))
    [VeliqAutoWin32V2]::SmoothMove($cx, $cy, $MoveMs)
    Start-Sleep -Milliseconds 50
    [VeliqAutoWin32V2]::LeftClick()

    # Guaranteed activation backup via UIA SelectionItemPattern / InvokePattern for tabs & content buttons
    if ($AlsoInvokeUia -and $null -ne $target.Element) {
        Start-Sleep -Milliseconds 70
        try {
            $selPat = $null
            if ($target.Element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selPat)) {
                if (-not $selPat.Current.IsSelected) {
                    $selPat.Select()
                }
            }
        } catch {}
    }

    Write-Log "OK:   $StepLabel -> ($cx, $cy) [$($target.Name)]" "Green"
    return $true
}

function Close-PopoverSafely {
    param([int]$WaitMs = 420)
    [VeliqAutoWin32V2]::PressKey([byte]0x1B)
    Start-Sleep -Milliseconds 140
    # Click safe empty left desktop spot so any blur-to-close launcher/popover is guaranteed closed
    [VeliqAutoWin32V2]::SetCursorPos($MonX + 180, $MonY + [int]($MonH * 0.50))
    [VeliqAutoWin32V2]::LeftClick()
    Start-Sleep -Milliseconds $WaitMs
}

function Close-VeliqFilesWindow {
    $pids = Get-VeliqPids
    $hwnds = [VeliqAutoWin32V2]::GetVisibleWindowsForPids($pids)
    foreach ($hwnd in $hwnds) {
        $title = [VeliqAutoWin32V2]::GetTitle($hwnd)
        if ($title -eq "Files" -or $title -like "*Veliq Files*") {
            [void][VeliqAutoWin32V2]::PostMessage($hwnd, [VeliqAutoWin32V2]::WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero)
            Write-Log "OK:   Files penceresi WM_CLOSE ile kapatildi" "Green"
            return $true
        }
    }
    return $false
}

function Find-VeliqFilesRect {
    param([int]$TimeoutMs = 2600)
    $deadline = [DateTime]::UtcNow.AddMilliseconds($TimeoutMs)
    while ([DateTime]::UtcNow -lt $deadline) {
        $pids = Get-VeliqPids
        $hwnds = [VeliqAutoWin32V2]::GetVisibleWindowsForPids($pids)
        foreach ($hwnd in $hwnds) {
            $title = [VeliqAutoWin32V2]::GetTitle($hwnd)
            if ($title -eq "Files" -or $title -like "*Veliq Files*") {
                try {
                    $el = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
                    $r = $el.Current.BoundingRectangle
                    if (-not $r.IsEmpty -and $r.Width -gt 300) {
                        return $r
                    }
                } catch {}
            }
        }
        Start-Sleep -Milliseconds 150
    }
    return $null
}

# --- Banner & Countdown ---
Clear-Host
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  VELIQ v0.6.3 - TAM OTOMATIK GERCEK WINDOWS 11 DEMO KAYDI (v2)" -ForegroundColor White
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  Ana Monitor : ${MonW}x${MonH} @ (${MonX}, ${MonY}) - 60 FPS" -ForegroundColor Gray
Write-Host "  Cikti MP4   : $WebMp4" -ForegroundColor Gray
Write-Host "  Cikti WebM  : $WebWebm" -ForegroundColor Gray
Write-Host ""
Write-Host "  NOT: Altta Chrome Remote Desktop cubugu gorunuyorsa solundaki" -ForegroundColor Yellow
Write-Host "       kucuk oka tiklayip gizleyebilirsin (Paylasmayi Durdur'a BASMA!)." -ForegroundColor Yellow
Write-Host "  Kayit bitene kadar (~34 sn) fare ve klavyeye dokunma." -ForegroundColor Yellow
Write-Host ""

for ($i = $CountdownSeconds; $i -ge 1; $i--) {
    Write-Host "  Basliyor... $i" -ForegroundColor Cyan
    Start-Sleep -Seconds 1
}

$ConsoleHwnd = [VeliqAutoWin32V2]::GetConsoleWindow()
$FfmpegProc = $null
$CreatedVirtualDesktop = $false

$VK_LWIN    = [byte]0x5B
$VK_CONTROL = [byte]0x11
$VK_D       = [byte]0x44
$VK_F4      = [byte]0x73
$VK_ESCAPE  = [byte]0x1B
$VK_SPACE   = [byte]0x20
$VK_DOWN    = [byte]0x28

try {
    $script:StartClock.Restart()
    Write-Log "Demo akisi v2 basladi (${MonW}x${MonH} @ ${MonX},${MonY})" "Cyan"

    if ($ConsoleHwnd -ne [IntPtr]::Zero) {
        [void][VeliqAutoWin32V2]::ShowWindow($ConsoleHwnd, [VeliqAutoWin32V2]::SW_MINIMIZE)
        Start-Sleep -Milliseconds 250
    }

    # Switch to clean empty Windows 11 Virtual Desktop (Win+Ctrl+D)
    [VeliqAutoWin32V2]::PressChord([byte[]]@($VK_LWIN, $VK_CONTROL, $VK_D))
    $CreatedVirtualDesktop = $true
    Start-Sleep -Milliseconds 1150

    [VeliqAutoWin32V2]::SetCursorPos($MonX + [int]($MonW / 2), $MonY + [int]($MonH / 2))
    Start-Sleep -Milliseconds 200

    # Start FFmpeg 60 FPS primary-monitor capture
    $ffArgs = @(
        "-y",
        "-f", "gdigrab",
        "-framerate", "60",
        "-draw_mouse", "1",
        "-offset_x", "$MonX",
        "-offset_y", "$MonY",
        "-video_size", "${MonW}x${MonH}",
        "-i", "desktop",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "15",
        "-pix_fmt", "yuv420p",
        "`"$RawMp4`""
    ) -join " "

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $FfmpegExe
    $psi.Arguments = $ffArgs
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true

    $FfmpegProc = New-Object System.Diagnostics.Process
    $FfmpegProc.StartInfo = $psi
    [void]$FfmpegProc.Start()
    $null = $FfmpegProc.StandardError.ReadToEndAsync()

    Start-Sleep -Milliseconds 450
    Write-Log "FFmpeg kaydi basladi (PID $($FfmpegProc.Id))" "Green"

    # =========================================================================
    # SCENE 1: Clean Real VELIQ Desktop (1.0s)
    # =========================================================================
    Start-Sleep -Milliseconds 1000

    # =========================================================================
    # SCENE 2: Start Menu (Apps -> Themes live cascade -> AI & Tools)
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> Launcher" -Patterns @("Launcher") -TopBarOnly -MoveMs 280) {
        Start-Sleep -Milliseconds 1050

        if (Click-Veliq -StepLabel "Launcher -> Themes tab" -Patterns @("Themes", "Temalar") -ContentOnly -AlsoInvokeUia -MoveMs 240) {
            Start-Sleep -Milliseconds 500

            if (Click-Veliq -StepLabel "Theme -> Gruvbox Matte" -Patterns @("Gruvbox Matte") -ContentOnly -OffsetXRatio 0.38 -OffsetYRatio 0.58 -MoveMs 240) {
                Start-Sleep -Milliseconds 1400
            }
            if (Click-Veliq -StepLabel "Theme -> Catppuccin Mocha" -Patterns @("Catppuccin Mocha") -ContentOnly -OffsetXRatio 0.38 -OffsetYRatio 0.58 -MoveMs 240) {
                Start-Sleep -Milliseconds 1400
            }
            if (Click-Veliq -StepLabel "Theme -> Tokyo Night" -Patterns @("Tokyo Night") -ContentOnly -OffsetXRatio 0.38 -OffsetYRatio 0.58 -MoveMs 240) {
                Start-Sleep -Milliseconds 1400
            }
        }

        # Switch to AI & Tools tab (with guaranteed SetForegroundWindow + UIA SelectionItemPattern)
        if (Click-Veliq -StepLabel "Launcher -> AI & Tools tab" -Patterns @("AI & Tools", "AI & Ara") -ContentOnly -AlsoInvokeUia -MoveMs 250) {
            Start-Sleep -Milliseconds 550
            [VeliqAutoWin32V2]::SmoothMove($MonX + [int]($MonW * 0.45), $MonY + [int]($MonH * 0.50), 380)
            Start-Sleep -Milliseconds 550
            [VeliqAutoWin32V2]::SmoothMove($MonX + [int]($MonW * 0.56), $MonY + [int]($MonH * 0.62), 380)
            Start-Sleep -Milliseconds 950
        }

        Close-PopoverSafely -WaitMs 450
    }

    # =========================================================================
    # SCENE 3: Rebuilt 2-Tab Task Manager (Processes -> Performance live charts)
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> System Monitor" -Patterns @("System Monitor", "Activity Monitor") -TopBarOnly -MoveMs 300) {
        Start-Sleep -Milliseconds 1700
        if (Click-Veliq -StepLabel "Task Manager -> Performance tab" -Patterns @("Performance", "Performans") -ContentOnly -AlsoInvokeUia -MoveMs 250) {
            Start-Sleep -Milliseconds 1950
        }
        Close-PopoverSafely -WaitMs 420
    }

    # =========================================================================
    # SCENE 4: Native Win32 Displays Panel
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> Displays" -Patterns @("Displays & Monitors", "Displays") -TopBarOnly -MoveMs 250) {
        Start-Sleep -Milliseconds 1650
        Close-PopoverSafely -WaitMs 400
    }

    # =========================================================================
    # SCENE 5: Per-App CoreAudio Mixer
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> Audio Mixer" -Patterns @("Audio Mixer") -TopBarOnly -MoveMs 240) {
        Start-Sleep -Milliseconds 1650
        Close-PopoverSafely -WaitMs 400
    }

    # =========================================================================
    # SCENE 6: Native Windows System Tray (^)
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> System Tray (^)" -Patterns @("System Tray") -TopBarOnly -MoveMs 240) {
        Start-Sleep -Milliseconds 1650
        Close-PopoverSafely -WaitMs 400
    }

    # =========================================================================
    # SCENE 7: Redesigned File Explorer + Live Inspector (Space)
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> Files" -Patterns @("Files") -TopBarOnly -MoveMs 300) {
        $filesRect = Find-VeliqFilesRect -TimeoutMs 2800
        Start-Sleep -Milliseconds 650
        if ($null -ne $filesRect) {
            $fx = [int][Math]::Round($filesRect.X + ($filesRect.Width * 0.42))
            $fy = [int][Math]::Round($filesRect.Y + ($filesRect.Height * 0.34))
            [VeliqAutoWin32V2]::SmoothMove($fx, $fy, 240)
            [VeliqAutoWin32V2]::LeftClick()
            Start-Sleep -Milliseconds 300
            [VeliqAutoWin32V2]::PressKey($VK_DOWN)
            Start-Sleep -Milliseconds 220
            [VeliqAutoWin32V2]::PressKey($VK_SPACE)
            Write-Log "OK:   Files -> Inspector acildi (Space)" "Green"
            Start-Sleep -Milliseconds 1650
        } else {
            Start-Sleep -Milliseconds 1100
        }
        [void](Close-VeliqFilesWindow)
        Start-Sleep -Milliseconds 420
    }

    # =========================================================================
    # SCENE 8: Minimal ASCII Screensaver Finale
    # =========================================================================
    if (Click-Veliq -StepLabel "TopBar -> Launcher (Screensaver)" -Patterns @("Launcher") -TopBarOnly -MoveMs 260) {
        Start-Sleep -Milliseconds 600
        if (Click-Veliq -StepLabel "Launcher -> AI & Tools (Screensaver)" -Patterns @("AI & Tools", "AI & Ara") -ContentOnly -AlsoInvokeUia -MoveMs 240) {
            Start-Sleep -Milliseconds 550
            # AllowOffscreen enables automatic UIA ScrollIntoView if Screensaver tile is below fold
            if (Click-Veliq -StepLabel "AI & Tools -> Screensaver" -Patterns @("Screensaver", "Ekran Koruyucu") -ContentOnly -AllowOffscreen -MoveMs 250) {
                Start-Sleep -Milliseconds 2350
                [VeliqAutoWin32V2]::PressKey($VK_SPACE)
                Start-Sleep -Milliseconds 500
            } else {
                Close-PopoverSafely -WaitMs 300
            }
        } else {
            Close-PopoverSafely -WaitMs 300
        }
    }

    [VeliqAutoWin32V2]::SmoothMove($MonX + [int]($MonW * 0.50), $MonY + [int]($MonH * 0.50), 240)
    Start-Sleep -Milliseconds 550
    Write-Log "Sahne akisi tamamlandi, kayit kapatiliyor..." "Cyan"
}
finally {
    if ($null -ne $FfmpegProc -and -not $FfmpegProc.HasExited) {
        try {
            $FfmpegProc.StandardInput.WriteLine("q")
            $FfmpegProc.StandardInput.Flush()
            $FfmpegProc.StandardInput.Close()
            if (-not $FfmpegProc.WaitForExit(6000)) {
                $FfmpegProc.Kill()
            }
        } catch {
            try { $FfmpegProc.Kill() } catch {}
        }
    }

    if ($CreatedVirtualDesktop) {
        Start-Sleep -Milliseconds 350
        [VeliqAutoWin32V2]::PressChord([byte[]]@($VK_LWIN, $VK_CONTROL, $VK_F4))
        Start-Sleep -Milliseconds 500
    }

    if ($ConsoleHwnd -ne [IntPtr]::Zero) {
        [void][VeliqAutoWin32V2]::ShowWindow($ConsoleHwnd, [VeliqAutoWin32V2]::SW_RESTORE)
    }
}

# =========================================================================
# POST-PRODUCTION
# =========================================================================
if (-not (Test-Path $RawMp4) -or (Get-Item $RawMp4).Length -lt 50000) {
    Write-Host "HATA: Ham video kaydedilemedi veya bos: $RawMp4" -ForegroundColor Red
    exit 1
}

$rawSizeMb = [Math]::Round((Get-Item $RawMp4).Length / 1MB, 2)
Write-Log "Ham kayit hazir: $RawMp4 ($rawSizeMb MB)" "Green"
Write-Host ""
Write-Host "Post-production calisiyor (kirpma + hizlandirma + MP4/WebM + QA kareleri)..." -ForegroundColor Cyan

$FfprobeExe = Join-Path (Split-Path $FfmpegExe -Parent) "ffprobe.exe"
$RawDuration = 34.0
if (Test-Path $FfprobeExe) {
    $durStr = & $FfprobeExe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 $RawMp4 2>$null
    $parsed = 0.0
    if ([double]::TryParse(($durStr -replace '\s',''), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$parsed)) {
        $RawDuration = $parsed
    }
}

$TrimStart = 0.35
$TrimEnd = [Math]::Max(3.0, $RawDuration - 0.30)
$TrimDur = [Math]::Round($TrimEnd - $TrimStart, 2)
$PtsExpr = "setpts=PTS/$($SpeedMultiplier.ToString([System.Globalization.CultureInfo]::InvariantCulture))"

Write-Log "Ham sure: $([Math]::Round($RawDuration, 2))s -> Kirpilan: ${TrimDur}s @ ${SpeedMultiplier}x" "Gray"

& $FfmpegExe -y -hide_banner -loglevel error `
    -ss $TrimStart -t $TrimDur -i $RawMp4 `
    -vf $PtsExpr `
    -r 60 -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -movflags +faststart -an `
    $WebMp4

if ($LASTEXITCODE -ne 0 -or -not (Test-Path $WebMp4)) {
    Write-Host "HATA: Final MP4 encode basarisiz!" -ForegroundColor Red
    exit 1
}
Copy-Item -Path $WebMp4 -Destination $DocsMp4 -Force

if (-not $SkipWebm) {
    & $FfmpegExe -y -hide_banner -loglevel error `
        -ss $TrimStart -t $TrimDur -i $RawMp4 `
        -vf $PtsExpr `
        -r 30 -c:v libvpx-vp9 -crf 32 -b:v 0 -row-mt 1 -deadline good -cpu-used 4 -pix_fmt yuv420p -an `
        $WebWebm
}

$FinalDur = $TrimDur / $SpeedMultiplier
for ($k = 1; $k -le 8; $k++) {
    $ts = [Math]::Round(($FinalDur * ($k - 0.45)) / 8.0, 2)
    $tsStr = $ts.ToString([System.Globalization.CultureInfo]::InvariantCulture)
    $outFrame = Join-Path $FramesDir ("frame_{0:D2}.jpg" -f $k)
    & $FfmpegExe -y -hide_banner -loglevel error -ss $tsStr -i $WebMp4 -frames:v 1 -q:v 3 $outFrame
}

$mp4Mb  = [Math]::Round((Get-Item $WebMp4).Length / 1MB, 2)
$webmMb = if (Test-Path $WebWebm) { [Math]::Round((Get-Item $WebWebm).Length / 1MB, 2) } else { 0 }

Write-Log "TAMAMLANDI! MP4=${mp4Mb} MB, WebM=${webmMb} MB" "Green"

Write-Host ""
Write-Host "================================================================" -ForegroundColor Green
Write-Host "  TAMAMLANDI! GERCEK VELIQ v0.6.3 DEMO VIDEOSU HAZIR (v2)" -ForegroundColor White
Write-Host "================================================================" -ForegroundColor Green
Write-Host "  Web / Hero MP4 : $WebMp4 ($mp4Mb MB)" -ForegroundColor White
if (Test-Path $WebWebm) {
    Write-Host "  Web / Hero WebM: $WebWebm ($webmMb MB)" -ForegroundColor White
}
Write-Host "  Paylasim MP4   : $DocsMp4 ($mp4Mb MB)" -ForegroundColor White
Write-Host ""
Write-Host "  Sohbete donup 'bitti' yazman yeterli!" -ForegroundColor Cyan
Write-Host ""
