<#
.SYNOPSIS
  GUI launch smoke test for helper-ci (plan S3.3 CI smoke, downgraded claim - see below).
.DESCRIPTION
  Copies the GUI exe alone into a temp folder (no ffmpeg next to it, like the public zip),
  starts it, waits for a main window title, prints the title, then closes the process.
  Downgraded claim, on purpose: this proves the GUI starts and shows a window without the
  engine present and does not crash. It does NOT prove the guide dialog text is correct;
  that is verified on a real device (S7). No screenshot is taken or uploaded.
.PARAMETER ExePath
  Path to WhisperBurninHelper.exe.
.PARAMETER TimeoutSec
  How long to wait for a window title.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$ExePath,
    [int]$TimeoutSec = 60
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) { throw "GUI exe not found: $ExePath" }
$work = Join-Path ([IO.Path]::GetTempPath()) ('wbh-smoke-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$proc = $null
try {
    $copy = Join-Path $work 'WhisperBurninHelper.exe'
    Copy-Item -LiteralPath $ExePath -Destination $copy
    $proc = Start-Process -FilePath $copy -WorkingDirectory $work -PassThru
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    $title = ''
    while ((Get-Date) -lt $deadline) {
        if ($proc.HasExited) { throw "GUI exited during smoke test (exit $($proc.ExitCode))." }
        $proc.Refresh()
        $title = $proc.MainWindowTitle
        if (-not [string]::IsNullOrWhiteSpace($title)) { break }
        Start-Sleep -Milliseconds 500
    }
    if ([string]::IsNullOrWhiteSpace($title)) {
        throw "GUI showed no main window title within ${TimeoutSec}s (process alive: $(-not $proc.HasExited))."
    }
    Write-Host "GUI smoke OK: process alive, main window title: $title"
    Write-Host 'Claim limit: start/no-crash only; guide correctness is a real-device check (S7).'
}
finally {
    if ($null -ne $proc -and -not $proc.HasExited) {
        try { $null = $proc.CloseMainWindow() } catch { }
        if (-not $proc.WaitForExit(5000)) { Stop-Process -Id $proc.Id -Force }
    }
    if (Test-Path -LiteralPath $work) { Remove-Item -Recurse -Force -LiteralPath $work }
}
