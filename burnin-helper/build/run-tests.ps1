<#
.SYNOPSIS
  Build and run the C# test project (zero NuGet, own mini test runner), then the pin-flow tests.
.DESCRIPTION
  Exact-count formula (plan S3.5): build\test-baseline.json pins U (unit) and I (integration).
    -ExpectMode Unit  (helper-ci, no ffmpeg downloaded): passed U,   failed 0, skipped I
    -ExpectMode Full  (packaging, pinned ffmpeg):        passed U+I, failed 0, skipped 0
    -ExpectMode None  (local ad-hoc): only failed 0 is enforced
  Adding or removing a test means updating test-baseline.json in the same change, with a reason.
  SKIP lines are printed by name. Failures throw (no exit statements: callers must not be killed).
.PARAMETER FfmpegDir
  Folder that holds the hash-verified ffmpeg.exe and ffprobe.exe. Without it integration tests SKIP.
.PARAMETER Filter
  Only run C# tests whose "Class.Method" name contains this text. Pin-flow tests are skipped then.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build\run-tests.ps1 -ExpectMode Unit
#>
[CmdletBinding()]
param(
    [string]$FfmpegDir = '',
    [string]$Filter = '',
    [ValidateSet('None', 'Unit', 'Full')]
    [string]$ExpectMode = 'None'
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$out = Join-Path $root 'build\test-out'
$project = Join-Path $root 'tests\WhisperBurninHelper.Tests\WhisperBurninHelper.Tests.csproj'

# Tests compile Core\**\*.cs, which includes the generated EnginePin.g.cs: generate it first.
$pin = Read-FfmpegPin (Join-Path $root 'ffmpeg-pin.json')
$null = Write-EnginePinConstants $pin $root

$buildProps = @('-p:Deterministic=true', '-p:ContinuousIntegrationBuild=true', "-p:PathMap=$root=.")
& dotnet build $project -c Release -o $out --nologo -v:q @buildProps
if ($LASTEXITCODE -ne 0) { throw "Test project build failed (exit $LASTEXITCODE)." }

$oldFfmpegDir = $env:WBH_FFMPEG_DIR
$output = ''
$unitExit = 1
try {
    if ($FfmpegDir) { $env:WBH_FFMPEG_DIR = (Resolve-Path -LiteralPath $FfmpegDir).Path }
    elseif (Test-Path Env:WBH_FFMPEG_DIR) { Remove-Item Env:WBH_FFMPEG_DIR }

    $exe = Join-Path $out 'WhisperBurninHelper.Tests.exe'
    $stdoutFile = Join-Path $out 'test-stdout.txt'
    $stderrFile = Join-Path $out 'test-stderr.txt'
    if ($Filter) {
        $proc = Start-Process -FilePath $exe -ArgumentList @($Filter) -NoNewWindow -Wait -PassThru `
            -RedirectStandardOutput $stdoutFile -RedirectStandardError $stderrFile
    }
    else {
        $proc = Start-Process -FilePath $exe -NoNewWindow -Wait -PassThru `
            -RedirectStandardOutput $stdoutFile -RedirectStandardError $stderrFile
    }
    if (Test-Path -LiteralPath $stdoutFile) { $output = [IO.File]::ReadAllText($stdoutFile, [Text.Encoding]::UTF8) }
    Write-Host $output
    if (Test-Path -LiteralPath $stderrFile) {
        $errText = [IO.File]::ReadAllText($stderrFile, [Text.Encoding]::UTF8)
        if ($errText.Trim().Length -gt 0) { Write-Host $errText }
    }
    $unitExit = $proc.ExitCode
}
finally {
    if ($null -eq $oldFfmpegDir) {
        if (Test-Path Env:WBH_FFMPEG_DIR) { Remove-Item Env:WBH_FFMPEG_DIR }
    }
    else { $env:WBH_FFMPEG_DIR = $oldFfmpegDir }
}

$failures = @()
if ($unitExit -ne 0) { $failures += "C# tests failed (exit $unitExit)" }

# Exact-count formula. The summary line is the test runner's own: "passed X, failed Y, skipped Z".
$m = [regex]::Match($output, 'passed (\d+), failed (\d+), skipped (\d+)')
if (-not $m.Success) {
    $failures += 'C# test summary line not found; counts cannot be verified'
}
else {
    $passed = [int]$m.Groups[1].Value
    $failed = [int]$m.Groups[2].Value
    $skipped = [int]$m.Groups[3].Value
    $skipNames = @([regex]::Matches($output, '(?m)^SKIP\s+(\S+)') | ForEach-Object { $_.Groups[1].Value })
    if ($skipNames.Count -gt 0) { Write-Host ("SKIP by name: " + ($skipNames -join ', ')) }
    if ($failed -ne 0) { $failures += "C# tests: failed $failed, expected 0" }
    if ($ExpectMode -ne 'None' -and -not $Filter) {
        $baseline = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'test-baseline.json')) | ConvertFrom-Json
        $u = [int]$baseline.unitPassed
        $i = [int]$baseline.integration
        if ($ExpectMode -eq 'Unit') { $wantPassed = $u; $wantSkipped = $i }
        else { $wantPassed = $u + $i; $wantSkipped = 0 }
        Write-Host "Exact-count formula ($ExpectMode): expect passed $wantPassed, failed 0, skipped $wantSkipped (U=$u, I=$i); got passed $passed, failed $failed, skipped $skipped"
        if ($passed -ne $wantPassed -or $skipped -ne $wantSkipped) {
            $failures += "exact-count formula violated ($ExpectMode): expected passed $wantPassed skipped $wantSkipped, got passed $passed skipped $skipped. If tests were added or removed on purpose, update build\test-baseline.json in the same change and say why."
        }
    }
}

# Pin-flow tests: fake zips and a fake runner (no network, no real ffmpeg). Skipped under -Filter.
if (-not $Filter) {
    Write-Host ''
    Write-Host 'Pin flow tests (build\test-pin-flow.ps1)'
    try {
        & (Join-Path $PSScriptRoot 'test-pin-flow.ps1')
    }
    catch {
        $failures += ('pin-flow tests failed: ' + $_.Exception.Message)
    }
}

if ($failures.Count -gt 0) {
    throw ("Tests failed:`n  " + ($failures -join "`n  "))
}
Write-Host 'All tests passed.'
