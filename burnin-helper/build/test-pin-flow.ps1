<#
.SYNOPSIS
  Negative and positive tests for the "verify first, run later" pin flow (dual-version S3).
.DESCRIPTION
  Fake zip files and a fake ffmpeg/ffprobe runner; nothing real is downloaded or run.
  Every negative test checks two things: the pipeline throws, and the runner was NOT called
  (nothing downloaded was executed). Three hashes (zip, ffmpeg.exe, ffprobe.exe) plus sizes
  are verified before the first run. Also covers: source pin fields refused (MF-10),
  EnginePin.g.cs generation and one-character tamper (MF-15), single-pass template tokens,
  dist allowlist (MF-3), version consistency, download size cap and timeout plumbing.
  Run:  powershell -ExecutionPolicy Bypass -File .\build\test-pin-flow.ps1
  Throws when any test fails (no exit statements). Also called by build\run-tests.ps1.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

$script:Passed = 0
$script:Failed = 0
$script:Failures = New-Object 'System.Collections.Generic.List[string]'
$script:RunnerCalls = New-Object 'System.Collections.Generic.List[string]'
$script:DownloaderCalls = New-Object 'System.Collections.Generic.List[string]'
$script:FakeZipSource = ''
$script:Work = Join-Path ([IO.Path]::GetTempPath()) ('wbh-pintest-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $script:Work | Out-Null

$LicenseText = "                    GNU GENERAL PUBLIC LICENSE`n                       Version 3, 29 June 2007`n"
$FakeFfmpegBytes = 'fake ffmpeg.exe - not a program'
$FakeFfprobeBytes = 'fake ffprobe.exe - not a program'

function Get-TextSha256 {
    param([string]$Text)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return (-join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)) | ForEach-Object { $_.ToString('x2') })) }
    finally { $sha.Dispose() }
}

function Get-TextSize {
    param([string]$Text)
    return [Text.Encoding]::UTF8.GetByteCount($Text)
}

# Entries: name -> text. Names are stored exactly as given (so '../evil.txt' is possible).
function New-FakeZip {
    param([string]$Path, [hashtable]$Entries)
    $fs = [IO.File]::Open($Path, [IO.FileMode]::Create)
    try {
        $zip = New-Object -TypeName System.IO.Compression.ZipArchive -ArgumentList $fs, ([IO.Compression.ZipArchiveMode]::Create)
        try {
            foreach ($name in $Entries.Keys) {
                $entry = $zip.CreateEntry($name)
                $writer = New-Object -TypeName System.IO.StreamWriter -ArgumentList $entry.Open()
                try { $writer.Write([string]$Entries[$name]) } finally { $writer.Dispose() }
            }
        }
        finally { $zip.Dispose() }
    }
    finally { $fs.Dispose() }
}

function New-GoodEntries {
    return @{
        'ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe'  = $FakeFfmpegBytes
        'ffmpeg-9.0.2-essentials_build/bin/ffprobe.exe' = $FakeFfprobeBytes
        'ffmpeg-9.0.2-essentials_build/LICENSE'         = $LicenseText
    }
}

# The recording runner: every call is logged; it answers like a good ffmpeg/ffprobe pair.
$Runner = {
    param($Exe, $ArgList)
    $script:RunnerCalls.Add($Exe + ' ' + ($ArgList -join ' '))
    if ($Exe -like '*ffprobe*') {
        'ffprobe version 9.0.2-essentials_build-www.gyan.dev Copyright (c) 2007-2026 the FFmpeg developers'
    }
    elseif ($ArgList[0] -eq '-version') {
        'ffmpeg version 9.0.2-essentials_build-www.gyan.dev Copyright (c) 2000-2026 the FFmpeg developers'
        'configuration: --enable-gpl --enable-version3 --enable-libass --enable-libx264 --enable-nvenc --enable-amf --enable-libvpl'
    }
    elseif ($ArgList[1] -eq '-encoders') {
        ' V....D libx264              libx264 H.264'
        ' V....D h264_nvenc           NVIDIA NVENC H.264'
        ' V....D h264_qsv             H.264 (Intel Quick Sync Video)'
        ' V....D h264_amf             AMD AMF H.264'
        ' A....D aac                  AAC'
    }
    elseif ($ArgList[1] -eq '-filters') {
        ' .. subtitles         V->V       Render text subtitles onto input video using the libass library.'
    }
}

# Copies the prepared fake zip to the destination (stands in for Invoke-WebRequest).
# Records the timeout/size-cap arguments so tests can prove they are plumbed through.
$Downloader = {
    param($Url, $Dest, $TimeoutSec, $MaxBytes)
    $script:DownloaderCalls.Add("$Url timeout=$TimeoutSec max=$MaxBytes")
    Copy-Item -LiteralPath $script:FakeZipSource -Destination $Dest
}

function New-Case {
    # Returns paths for one isolated case. Pin values can be overridden per case.
    param([string]$Name, [hashtable]$Entries, [hashtable]$PinOverride)
    $dir = Join-Path $script:Work $Name
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $zip = Join-Path $dir 'prepared.zip'
    New-FakeZip $zip $Entries
    $script:FakeZipSource = $zip
    $good = @{
        zipSha256           = (Get-Sha256 $zip)
        zipSizeBytes        = (Get-Item -LiteralPath $zip).Length
        ffmpegExeSha256     = (Get-TextSha256 $FakeFfmpegBytes)
        ffmpegExeSizeBytes  = (Get-TextSize $FakeFfmpegBytes)
        ffprobeExeSha256    = (Get-TextSha256 $FakeFfprobeBytes)
        ffprobeExeSizeBytes = (Get-TextSize $FakeFfprobeBytes)
    }
    foreach ($k in $PinOverride.Keys) { $good[$k] = $PinOverride[$k] }
    $pinPath = Join-Path $dir 'ffmpeg-pin.json'
    $pinText = @"
{
  "_note": "test pin",
  "version": "9.0.2",
  "versionString": "9.0.2-essentials_build-www.gyan.dev",
  "zipFileName": "ffmpeg-9.0.2-essentials_build.zip",
  "zipUrl": "https://example.invalid/ffmpeg-9.0.2-essentials_build.zip",
  "zipSha256": "$($good.zipSha256)",
  "zipSizeBytes": $($good.zipSizeBytes),
  "ffmpegExeSha256": "$($good.ffmpegExeSha256)",
  "ffmpegExeSizeBytes": $($good.ffmpegExeSizeBytes),
  "ffprobeExeSha256": "$($good.ffprobeExeSha256)",
  "ffprobeExeSizeBytes": $($good.ffprobeExeSizeBytes)
}
"@
    [IO.File]::WriteAllText($pinPath, $pinText, (New-Object Text.UTF8Encoding($false)))
    $cache = Join-Path $dir 'cache'
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $script:RunnerCalls.Clear()
    $script:DownloaderCalls.Clear()
    return [pscustomobject]@{ Dir = $dir; Zip = $zip; Pin = $pinPath; Cache = $cache; Extract = (Join-Path $cache 'extract-9.0.2') }
}

function Test-Case {
    param([string]$Name, [scriptblock]$Body)
    try {
        & $Body
        $script:Passed++
        Write-Host "PASS  $Name"
    }
    catch {
        $script:Failed++
        $script:Failures.Add($Name + ': ' + $_.Exception.Message)
        Write-Host "FAIL  $Name"
        Write-Host ("      " + $_.Exception.Message)
    }
}

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

# Runs the pin pipeline and returns the error message ('' = it succeeded).
function Invoke-PinCase {
    param($Case, [switch]$Derive)
    try {
        Invoke-PinFfmpeg -PinPath $Case.Pin -CacheDir $Case.Cache -WriteDerivedHashes:$Derive -Runner $Runner -Downloader $Downloader | Out-Null
        return ''
    }
    catch { return $_.Exception.Message }
}

function Assert-FailedBeforeRunning {
    param([string]$Message, [string]$Expect)
    Assert-True ($Message.Length -gt 0) 'the pipeline succeeded but it must fail'
    Assert-True ($Message -like "*$Expect*") "wrong error. wanted '$Expect' in: $Message"
    Assert-True ($script:RunnerCalls.Count -eq 0) ('an exe was run before verification: ' + ($script:RunnerCalls -join ' | '))
}

# ---------------------------------------------------------------- positive

Test-Case 'good pin: three hashes verified, then ffmpeg report and ffprobe smoke run' {
    $c = New-Case 'good' (New-GoodEntries) @{}
    $err = Invoke-PinCase $c
    Assert-True ($err -eq '') "unexpected failure: $err"
    Assert-True ($script:RunnerCalls.Count -eq 4) "runner calls: $($script:RunnerCalls.Count) ($($script:RunnerCalls -join ' | '))"
    Assert-True (Test-Path -LiteralPath (Join-Path $c.Extract 'ffmpeg-9.0.2-essentials_build\bin\ffmpeg.exe')) 'not unpacked'
    Assert-True ($script:DownloaderCalls.Count -eq 1) 'exactly one download (the zip; no source tarball)'
    Assert-True ($script:DownloaderCalls[0] -like '*timeout=600 max=209715200*') "timeout/size cap not plumbed: $($script:DownloaderCalls[0])"
}

Test-Case 'empty exe hashes + -WriteDerivedHashes: measured after the zip matched, written, nothing else changed' {
    $c = New-Case 'derive' (New-GoodEntries) @{ ffmpegExeSha256 = ''; ffprobeExeSha256 = '' }
    $before = [IO.File]::ReadAllText($c.Pin)
    $err = Invoke-PinCase $c -Derive
    Assert-True ($err -eq '') "unexpected failure: $err"
    $pin = Read-FfmpegPin $c.Pin
    Assert-True ($pin.ffmpegExeSha256 -eq (Get-TextSha256 $FakeFfmpegBytes)) 'ffmpeg hash not written'
    Assert-True ($pin.ffprobeExeSha256 -eq (Get-TextSha256 $FakeFfprobeBytes)) 'ffprobe hash not written'
    $after = [IO.File]::ReadAllText($c.Pin)
    Assert-True ($after.Contains('"_note": "test pin"')) 'other text of the pin file changed'
    Assert-True ($before.Length -lt $after.Length) 'pin file did not grow'
}

Test-Case 'existing hashes are never overwritten, even with -WriteDerivedHashes' {
    $c = New-Case 'nooverwrite' (New-GoodEntries) @{}
    $before = [IO.File]::ReadAllText($c.Pin)
    $err = Invoke-PinCase $c -Derive
    Assert-True ($err -eq '') "unexpected failure: $err"
    Assert-True ([IO.File]::ReadAllText($c.Pin) -eq $before) 'pin file was rewritten'
}

# ---------------------------------------------------------------- negative: nothing may run

Test-Case 'wrong zip hash on a fresh download: fails, file deleted, not unpacked, nothing run' {
    $c = New-Case 'badzip' (New-GoodEntries) @{ zipSha256 = ('0' * 64) }
    $err = Invoke-PinCase $c
    Assert-FailedBeforeRunning $err 'does not match the expected SHA-256'
    Assert-True (-not (Test-Path -LiteralPath $c.Extract)) 'zip was unpacked'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $c.Cache 'ffmpeg-9.0.2-essentials_build.zip'))) 'bad download was kept'
}

Test-Case 'wrong zip size: fails before unpack, nothing run' {
    $c = New-Case 'badzipsize' (New-GoodEntries) @{ zipSizeBytes = 12345 }
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'ffmpeg zip size mismatch'
    Assert-True (-not (Test-Path -LiteralPath $c.Extract)) 'zip was unpacked'
}

Test-Case 'polluted cache: a reused file with a different hash fails, is NOT replaced, nothing run' {
    $c = New-Case 'poisoned' (New-GoodEntries) @{}
    $cached = Join-Path $c.Cache 'ffmpeg-9.0.2-essentials_build.zip'
    Copy-Item -LiteralPath $c.Zip -Destination $cached
    [IO.File]::AppendAllText($cached, 'x')    # same size class, different bytes: size check fires first is fine too
    $err = Invoke-PinCase $c
    Assert-True ($err.Length -gt 0) 'polluted cache was accepted'
    Assert-True ($script:RunnerCalls.Count -eq 0) 'an exe was run'
    Assert-True (Test-Path -LiteralPath $cached) 'the cache file was deleted silently'
    Assert-True (-not (Test-Path -LiteralPath $c.Extract)) 'zip was unpacked'
}

Test-Case 'wrong ffmpeg.exe hash: fails after unpack, before anything is run' {
    $c = New-Case 'badexe' (New-GoodEntries) @{ ffmpegExeSha256 = ('1' * 64) }
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'ffmpeg.exe SHA-256 mismatch'
}

Test-Case 'wrong ffprobe.exe hash: fails before anything is run' {
    $c = New-Case 'badprobe' (New-GoodEntries) @{ ffprobeExeSha256 = ('2' * 64) }
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'ffprobe.exe SHA-256 mismatch'
}

Test-Case 'wrong ffmpeg.exe size: fails before anything is run' {
    $c = New-Case 'badexesize' (New-GoodEntries) @{ ffmpegExeSizeBytes = 999 }
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'ffmpeg.exe size mismatch'
}

Test-Case 'wrong ffprobe.exe size: fails before anything is run' {
    $c = New-Case 'badprobesize' (New-GoodEntries) @{ ffprobeExeSizeBytes = 999 }
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'ffprobe.exe size mismatch'
}

Test-Case 'empty exe hash without -WriteDerivedHashes: fails, nothing run' {
    $c = New-Case 'emptyexe' (New-GoodEntries) @{ ffmpegExeSha256 = '' }
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'ffmpegExeSha256 is empty'
}

Test-Case 'empty zipSha256 (stage one): measures and STOPS, nothing unpacked, nothing run, pin untouched' {
    $c = New-Case 'nozip' (New-GoodEntries) @{ zipSha256 = '' }
    $before = [IO.File]::ReadAllText($c.Pin)
    Assert-FailedBeforeRunning (Invoke-PinCase $c -Derive) 'STOPPED'
    Assert-True (-not (Test-Path -LiteralPath $c.Extract)) 'zip was unpacked'
    Assert-True ([IO.File]::ReadAllText($c.Pin) -eq $before) 'pin file was written'
}

Test-Case 'a source field in the pin is refused outright (MF-10)' {
    $c = New-Case 'sourcefield' (New-GoodEntries) @{}
    $text = [IO.File]::ReadAllText($c.Pin).Replace('"zipSizeBytes"', '"sourceUrl": "https://example.invalid/x.tar.xz", "zipSizeBytes"')
    [IO.File]::WriteAllText($c.Pin, $text)
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'must not exist'
}

Test-Case 'non-https URL is refused' {
    $c = New-Case 'http' (New-GoodEntries) @{}
    $text = [IO.File]::ReadAllText($c.Pin).Replace('https://example.invalid/ffmpeg-9.0.2-essentials_build.zip', 'http://example.invalid/ffmpeg-9.0.2-essentials_build.zip')
    [IO.File]::WriteAllText($c.Pin, $text)
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'https'
}

Test-Case 'zipFileName disagreeing with zipUrl is refused' {
    $c = New-Case 'nameclash' (New-GoodEntries) @{}
    $text = [IO.File]::ReadAllText($c.Pin).Replace('"zipFileName": "ffmpeg-9.0.2-essentials_build.zip"', '"zipFileName": "ffmpeg-9.0.2-full_build.zip"')
    [IO.File]::WriteAllText($c.Pin, $text)
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'does not match'
}

Test-Case 'LICENSE that is not GPLv3 is refused before anything is run' {
    $entries = New-GoodEntries
    $entries['ffmpeg-9.0.2-essentials_build/LICENSE'] = "GNU LESSER GENERAL PUBLIC LICENSE`nVersion 2.1, February 1999`n"
    $c = New-Case 'lgpl' $entries @{}
    Assert-FailedBeforeRunning (Invoke-PinCase $c) 'GPL version 3'
}

Test-Case 'a ffmpeg that lacks the subtitles filter is refused' {
    $c = New-Case 'nofilter' (New-GoodEntries) @{}
    $bad = { param($Exe, $ArgList)
        if ($Exe -like '*ffprobe*') { 'ffprobe version 9.0.2-essentials_build-www.gyan.dev' }
        elseif ($ArgList[0] -eq '-version') { 'ffmpeg version 9.0.2-essentials_build-www.gyan.dev'; 'configuration: --enable-gpl --enable-version3 --enable-libass --enable-libx264' }
        elseif ($ArgList[1] -eq '-encoders') { ' V....D libx264 x'; ' V....D h264_nvenc x'; ' V....D h264_qsv x'; ' V....D h264_amf x'; ' A....D aac x' }
        else { ' ... scale V->V Scale' } }
    $threw = $false
    try { Invoke-PinFfmpeg -PinPath $c.Pin -CacheDir $c.Cache -Runner $bad -Downloader $Downloader | Out-Null } catch { $threw = $_.Exception.Message -like "*subtitles*" }
    Assert-True $threw 'missing subtitles filter was not reported'
}

Test-Case 'configuration with --enable-nonfree is refused; without --enable-version3 is refused' {
    foreach ($cfg in @('--enable-gpl --enable-version3 --enable-libass --enable-libx264 --enable-nonfree',
                       '--enable-gpl --enable-libass --enable-libx264')) {
        $c = New-Case ('cfg' + [Guid]::NewGuid().ToString('N').Substring(0, 6)) (New-GoodEntries) @{}
        $badCfg = $cfg
        $bad = { param($Exe, $ArgList)
            if ($Exe -like '*ffprobe*') { 'ffprobe version 9.0.2-essentials_build-www.gyan.dev' }
            elseif ($ArgList[0] -eq '-version') { 'ffmpeg version 9.0.2-essentials_build-www.gyan.dev'; ('configuration: ' + $badCfg) }
            elseif ($ArgList[1] -eq '-encoders') { ' V....D libx264 x'; ' V....D h264_nvenc x'; ' V....D h264_qsv x'; ' V....D h264_amf x'; ' A....D aac x' }
            else { ' T.. subtitles V->V x' } }.GetNewClosure()
        $threw = $false
        try { Invoke-PinFfmpeg -PinPath $c.Pin -CacheDir $c.Cache -Runner $bad -Downloader $Downloader | Out-Null } catch { $threw = $true }
        Assert-True $threw "configuration '$cfg' was accepted"
    }
}

Test-Case 'ffprobe version mismatch is refused' {
    $c = New-Case 'badprobever' (New-GoodEntries) @{}
    $bad = { param($Exe, $ArgList)
        if ($Exe -like '*ffprobe*') { 'ffprobe version 8.0.1-essentials_build-www.gyan.dev' }
        elseif ($ArgList[0] -eq '-version') { 'ffmpeg version 9.0.2-essentials_build-www.gyan.dev'; 'configuration: --enable-gpl --enable-version3 --enable-libass --enable-libx264' }
        elseif ($ArgList[1] -eq '-encoders') { ' V....D libx264 x'; ' V....D h264_nvenc x'; ' V....D h264_qsv x'; ' V....D h264_amf x'; ' A....D aac x' }
        else { ' T.. subtitles V->V x' } }
    $threw = $false
    try { Invoke-PinFfmpeg -PinPath $c.Pin -CacheDir $c.Cache -Runner $bad -Downloader $Downloader | Out-Null } catch { $threw = $_.Exception.Message -like "*ffprobe -version*" }
    Assert-True $threw 'ffprobe version mismatch was not reported'
}

Test-Case 'oversize download is refused and deleted, nothing unpacked' {
    $dir = Join-Path $script:Work 'oversize'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $big = { param($Url, $Dest, $TimeoutSec, $MaxBytes) [IO.File]::WriteAllText($Dest, ('x' * 5000)) }
    $threw = $false
    try {
        Get-CachedDownload 'https://example.invalid/ffmpeg-9.0.2-essentials_build.zip' (Join-Path $dir 'x.zip') 'ffmpeg zip' $big -TimeoutSec 5 -MaxBytes 1000 | Out-Null
    }
    catch { $threw = $_.Exception.Message -like '*over the 1000 byte limit*' }
    Assert-True $threw 'oversize download was accepted'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $dir 'x.zip'))) 'oversize file was kept'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $dir 'x.zip.download'))) 'partial file was kept'
}

# ---------------------------------------------------------------- EnginePin.g.cs (MF-15)

Test-Case 'EnginePin constants generate from the pin and verify; one-character tamper fails' {
    $c = New-Case 'enginepin' (New-GoodEntries) @{}
    $fakeRoot = Join-Path $c.Dir 'root'
    New-Item -ItemType Directory -Force -Path (Join-Path $fakeRoot 'src\WhisperBurninHelper\Core') | Out-Null
    $pin = Read-FfmpegPin $c.Pin
    $path = Write-EnginePinConstants $pin $fakeRoot
    Assert-True (Test-Path -LiteralPath $path) 'EnginePin.g.cs not written'
    $text = [IO.File]::ReadAllText($path)
    foreach ($name in @('IsGenerated', 'VersionString', 'FfmpegSha256', 'FfprobeSha256', 'FfmpegSize', 'FfprobeSize', 'DownloadUrl', 'ZipFileName')) {
        Assert-True ($text.Contains($name)) "constant $name missing"
    }
    Assert-True ($text.Contains('namespace WhisperBurninHelper.Core')) 'generated namespace is not WhisperBurninHelper.Core'
    Assert-True ($text.Contains('public static class EnginePinGenerated')) 'generated class is not EnginePinGenerated'
    Assert-True ($text.Contains('public const bool IsGenerated = true;')) 'generated IsGenerated is not true'
    Assert-EnginePinConstants $pin $fakeRoot
    # A fallback-shaped file (IsGenerated = false) must never pass as generated.
    [IO.File]::WriteAllText($path, $text.Replace('IsGenerated = true', 'IsGenerated = false'))
    $threw = $false
    try { Assert-EnginePinConstants $pin $fakeRoot } catch { $threw = $_.Exception.Message -like '*IsGenerated*' }
    Assert-True $threw 'fallback-shaped EnginePin.g.cs was accepted'
    # Tamper one character of a hash in the generated file.
    $tampered = $text.Replace($pin.ffmpegExeSha256, ('0' + $pin.ffmpegExeSha256.Substring(1)))
    [IO.File]::WriteAllText($path, $tampered)
    $threw = $false
    try { Assert-EnginePinConstants $pin $fakeRoot } catch { $threw = $_.Exception.Message -like '*FfmpegSha256*' }
    Assert-True $threw 'tampered generated constant was accepted'
    # Tamper the pin instead: regenerate, then check against a mutated pin object.
    $null = Write-EnginePinConstants $pin $fakeRoot
    $mutated = Read-FfmpegPin $c.Pin
    $mutated.zipUrl = 'https://example.invalid/ffmpeg-9.0.2-essentials_build.zip?x=1'
    $threw = $false
    try { Assert-EnginePinConstants $mutated $fakeRoot } catch { $threw = $_.Exception.Message -like '*DownloadUrl*' }
    Assert-True $threw 'pin/generated URL disagreement was accepted'
    $mutated2 = Read-FfmpegPin $c.Pin
    $mutated2.ffmpegExeSizeBytes = $mutated2.ffmpegExeSizeBytes + 1
    $threw = $false
    try { Assert-EnginePinConstants $mutated2 $fakeRoot } catch { $threw = $_.Exception.Message -like '*FfmpegSize*' }
    Assert-True $threw 'pin/generated size disagreement was accepted'
}

# ---------------------------------------------------------------- template tokens

Test-Case 'template tokens replace in a single pass; unknown token throws' {
    $out = Expand-TemplateTokens 'a {{ONE}} b {{TWO}} c' @{ '{{ONE}}' = '{{TWO}}'; '{{TWO}}' = 'done' } 'test'
    Assert-True ($out -eq 'a {{TWO}} b done c') "single-pass violated: $out"
    $threw = $false
    try { Expand-TemplateTokens '{{NOPE}}' @{ '{{ONE}}' = 'x' } 'test' | Out-Null } catch { $threw = $_.Exception.Message -like '*Unknown token*' }
    Assert-True $threw 'unknown token was accepted'
}

# ---------------------------------------------------------------- dist allowlist (MF-3)

Test-Case 'dist allowlist: exactly 3 files passes; engine, extra file and stage folder all fail' {
    $dist = Join-Path $script:Work 'dist-ok'
    New-Item -ItemType Directory -Force -Path $dist | Out-Null
    foreach ($n in @('WhisperBurninHelper-win64.zip', 'SHA256SUMS.txt', 'release-notes.md')) {
        [IO.File]::WriteAllText((Join-Path $dist $n), 'x')
    }
    Assert-DistAllowlist $dist 'WhisperBurninHelper-win64.zip'
    [IO.File]::WriteAllText((Join-Path $dist 'ffmpeg.exe'), 'x')
    $threw = $false
    try { Assert-DistAllowlist $dist 'WhisperBurninHelper-win64.zip' } catch { $threw = $true }
    Assert-True $threw 'ffmpeg.exe in dist was accepted'
    Remove-Item -LiteralPath (Join-Path $dist 'ffmpeg.exe') -Force
    New-Item -ItemType Directory -Force -Path (Join-Path $dist 'stage') | Out-Null
    $threw = $false
    try { Assert-DistAllowlist $dist 'WhisperBurninHelper-win64.zip' } catch { $threw = $true }
    Assert-True $threw 'stage folder in dist was accepted'
}

# ---------------------------------------------------------------- version consistency

Test-Case 'version consistency: four places agree passes, one disagreement throws' {
    $fakeRoot = Join-Path $script:Work 'verroot'
    New-Item -ItemType Directory -Force -Path (Join-Path $fakeRoot 'src\WhisperBurninHelper\Properties') | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $fakeRoot 'tests\WhisperBurninHelper.Tests') | Out-Null
    [IO.File]::WriteAllText((Join-Path $fakeRoot 'src\WhisperBurninHelper\Properties\AssemblyInfo.cs'),
        "[assembly: AssemblyVersion(`"1.2.3.0`")]`n[assembly: AssemblyFileVersion(`"1.2.3.0`")]`n")
    [IO.File]::WriteAllText((Join-Path $fakeRoot 'src\WhisperBurninHelper\app.manifest'),
        '<assemblyIdentity version="1.2.3.0" name="WhisperBurninHelper.app" />')
    [IO.File]::WriteAllText((Join-Path $fakeRoot 'tests\WhisperBurninHelper.Tests\WhisperBurninHelper.Tests.csproj'),
        '<AssemblyVersion>1.2.3.0</AssemblyVersion>')
    [IO.File]::WriteAllText((Join-Path $fakeRoot 'CHANGELOG.md'), "# x`n`n## 1.2.3 (2026-12-12)`n")
    Assert-True ((Assert-VersionConsistency $fakeRoot) -eq '1.2.3') 'version not returned'
    [IO.File]::WriteAllText((Join-Path $fakeRoot 'CHANGELOG.md'), "# x`n`n## 1.2.4 (2026-12-12)`n")
    $threw = $false
    try { Assert-VersionConsistency $fakeRoot | Out-Null } catch { $threw = $_.Exception.Message -like '*CHANGELOG*' }
    Assert-True $threw 'CHANGELOG disagreement was accepted'
}

# ---------------------------------------------------------------- zip entry safety

$evil = @(
    @{ Name = 'dotdot';   Entry = '../evil.txt' },
    @{ Name = 'nested';   Entry = 'ffmpeg-9.0.2-essentials_build/../../evil.txt' },
    @{ Name = 'backslash'; Entry = '..\evil.txt' },
    @{ Name = 'absolute'; Entry = '/evil.txt' },
    @{ Name = 'drive';    Entry = 'C:\evil.txt' },
    @{ Name = 'unc';      Entry = '\\server\share\evil.txt' },
    @{ Name = 'stream';   Entry = 'ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe:evil' },
    @{ Name = 'trailingdot'; Entry = 'ffmpeg-9.0.2-essentials_build/bin/ffmpeg.exe.' }
)
foreach ($e in $evil) {
    $entry = $e.Entry
    $caseName = $e.Name
    Test-Case "unsafe zip entry '$entry': refused before any file is written" {
        $entries = New-GoodEntries
        $entries[$entry] = 'evil'
        $c = New-Case ('zipslip-' + $caseName) $entries @{}
        $err = Invoke-PinCase $c
        Assert-FailedBeforeRunning $err 'Unsafe zip'
        Assert-True (-not (Test-Path -LiteralPath $c.Extract)) 'something was unpacked'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $c.Dir 'evil.txt'))) 'evil.txt escaped'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $script:Work 'evil.txt'))) 'evil.txt escaped one level up'
    }
}

Test-Case 'duplicate entry (same path after normalizing) is refused' {
    $zipPath = Join-Path $script:Work 'dup.zip'
    New-FakeZip $zipPath @{ 'a/b.txt' = '1'; 'A\B.txt' = '2' }
    $problems = @(Get-ZipEntryProblems $zipPath (Join-Path $script:Work 'dup-out'))
    Assert-True ($problems.Count -gt 0) 'duplicate not detected'
}

Test-Case 'a normal package passes the entry check and unpacks' {
    $zipPath = Join-Path $script:Work 'normal.zip'
    New-FakeZip $zipPath (New-GoodEntries)
    $out = Join-Path $script:Work 'normal-out'
    Expand-ZipSafely $zipPath $out
    Assert-True (Test-Path -LiteralPath (Join-Path $out 'ffmpeg-9.0.2-essentials_build\LICENSE')) 'LICENSE missing after unpack'
}

# ----------------------------------------------------------------

Remove-Item -Recurse -Force -LiteralPath $script:Work
Write-Host ''
Write-Host ("{0} passed, {1} failed" -f $script:Passed, $script:Failed)
if ($script:Failed -gt 0) {
    throw ("Pin-flow tests failed:`n  " + ($script:Failures -join "`n  "))
}
