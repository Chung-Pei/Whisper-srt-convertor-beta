<#
.SYNOPSIS
  Build, test and package the PUBLIC WhisperBurninHelper-win64.zip (dual-version plan S3.2, MF-3).
.DESCRIPTION
  The public zip has exactly 4 files and NO ffmpeg: GUI exe, THIRD-PARTY-NOTICES.txt,
  the zh-TW usage guide and LICENSE.txt (MIT). The user fetches the pinned ffmpeg themselves;
  the GUI first-run guide verifies it. The pinned ffmpeg zip is downloaded at build time only,
  size+hash verified (zip, ffmpeg.exe, ffprobe.exe) before anything runs, used for the
  integration tests, and kept in build\cache - outside dist\ and outside the stage folder.
  dist\ ends with exactly 3 files: the public zip, SHA256SUMS.txt (zip + exe lines) and
  release-notes.md (draft). Assert-DistAllowlist runs before this script reports success;
  the packaging workflow runs it again before upload. Nothing is published by this script.
  The personal zip is assembled locally by a workspace script, never here, never in CI.
.PARAMETER SkipTests
  Skip the test step (not recommended; the packaging workflow never passes this).
.PARAMETER ExpectedTag
  When given (packaging dispatch input), fail unless it equals "helper-v<AssemblyVersion>".
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build\build.ps1
#>
[CmdletBinding()]
param(
    [switch]$SkipTests,
    [string]$ExpectedTag = ''
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')    # pin + hash + safe unzip + allowlist, shared
Set-Utf8Console    # code page 65001

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cache = Join-Path $root 'build\cache'
$appOut = Join-Path $root 'build\out'
$stage = Join-Path $root 'build\stage'    # stage lives OUTSIDE dist (MF-3)
$dist = Join-Path $root 'dist'
$folderName = [string]::Concat([char]0x5B57, [char]0x5E55, [char]0x71D2, [char]0x5165, [char]0x5C0F, [char]0x7A0B, [char]0x5F0F)   # zip root folder (zh-TW program name)
$guideName = [string]::Concat([char]0x4F7F, [char]0x7528, [char]0x8AAA, [char]0x660E, '.txt')   # zh-TW usage guide file name
$exeName = 'WhisperBurninHelper.exe'
$zipName = 'WhisperBurninHelper-win64.zip'

function Write-Utf8([string]$path, [string]$text, [bool]$bom) {
    [IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($bom)))
}

# Recursive delete guard: only ever delete the exact folders this script owns.
function Remove-OwnedFolder([string]$path, [string]$expectedLeaf) {
    if (-not (Test-Path -LiteralPath $path)) { return }
    $full = [IO.Path]::GetFullPath($path)
    if ([IO.Path]::GetFileName($full.TrimEnd('\')) -ne $expectedLeaf) { throw "Refusing to delete unexpected folder: $full" }
    if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw "Refusing to delete folder outside the project: $full" }
    Remove-Item -Recurse -Force -LiteralPath $full
}

# ---------- version: AssemblyInfo.cs single source, four places must agree
$version = Assert-VersionConsistency $root
Write-Host "Version $version (AssemblyInfo / manifest / test csproj / CHANGELOG agree)"
if ($ExpectedTag -and $ExpectedTag -ne "helper-v$version") {
    throw "Tag '$ExpectedTag' does not match AssemblyInfo version (expected helper-v$version)."
}

# ---------- pin: three hashes + three sizes, all filled in (S2 evidence); no source fields
$pin = Read-FfmpegPin (Join-Path $root 'ffmpeg-pin.json')
Assert-PinComplete $pin
New-Item -ItemType Directory -Force -Path $cache | Out-Null

# ---------- EnginePin.g.cs from the pin (MF-15; generated, gitignored, overwritten every build)
$enginePinPath = Write-EnginePinConstants $pin $root
Write-Host "EnginePin constants generated: $enginePinPath"
if (-not (Test-Path -LiteralPath $enginePinPath -PathType Leaf)) {
    throw "EnginePin.g.cs missing after generation: $enginePinPath (refusing to package the fallback pin)"
}
if ([IO.File]::ReadAllText($enginePinPath) -notmatch 'public const bool IsGenerated = true;') {
    throw 'EnginePin.g.cs does not contain IsGenerated = true (refusing to package the fallback pin).'
}
Assert-EnginePinConstants $pin $root

# ---------- pinned ffmpeg, build-time only: verify size+hash of zip and both exe BEFORE running
Write-Host 'ffmpeg (build-time test engine only; never packaged)'
$zipFile = Get-CachedDownload $pin.zipUrl (Join-Path $cache $pin.zipFileName) 'ffmpeg zip' ${function:Invoke-DefaultDownload} `
    -TimeoutSec $script:FfmpegDownloadTimeoutSec -MaxBytes $script:FfmpegDownloadMaxBytes
$bundle = Expand-VerifiedFfmpeg -Pin $pin -ZipFile $zipFile -ExtractDir (Join-Path $cache ('extract-' + $pin.version))
$ffmpegPath = $bundle.Layout.Ffmpeg
$ffprobePath = $bundle.Layout.Ffprobe
$report = Get-FfmpegReport $ffmpegPath ${function:Invoke-DefaultFfmpeg}
Assert-FfmpegReport $report $pin.versionString
Assert-FfprobeVersion $ffprobePath ${function:Invoke-DefaultFfmpeg} $pin.versionString
Write-Host "  $($report.VersionLine)"
Write-Host "  $($report.ConfigLine)"

# ---------- GUI (deterministic: same source + same SDK gives the same exe bytes)
Write-Host 'GUI'
Remove-OwnedFolder $appOut 'out'
$buildProps = @('-p:Deterministic=true', '-p:ContinuousIntegrationBuild=true', "-p:PathMap=$root=.")
if ($env:GITHUB_SHA) { $buildProps += "-p:SourceRevisionId=$($env:GITHUB_SHA)" }
& dotnet build (Join-Path $root 'src\WhisperBurninHelper\WhisperBurninHelper.csproj') -c Release -o $appOut --nologo -v:q @buildProps
if ($LASTEXITCODE -ne 0) { throw "GUI build failed (exit $LASTEXITCODE)." }
$exePath = Join-Path $appOut $exeName
if (-not (Test-Path -LiteralPath $exePath)) { throw "$exeName was not produced." }

# ---------- tests: unit + integration against the pinned ffmpeg, exact-count formula (Full)
if (-not $SkipTests) {
    Write-Host 'Tests'
    & (Join-Path $PSScriptRoot 'run-tests.ps1') -FfmpegDir (Split-Path -Parent $ffmpegPath) -ExpectMode Full
    # run-tests.ps1 throws on failure (throw-ified); reaching here means the formula held.
}

# ---------- stage (outside dist): exactly the 4 public files, zero ffmpeg
Remove-OwnedFolder $stage 'stage'
Remove-OwnedFolder $dist 'dist'
$stageApp = Join-Path $stage $folderName
New-Item -ItemType Directory -Force -Path $stageApp | Out-Null
New-Item -ItemType Directory -Force -Path $dist | Out-Null

try {
    Copy-Item -LiteralPath $exePath -Destination (Join-Path $stageApp $exeName)
    # MIT license: single source is burnin-helper\LICENSE, shipped as LICENSE.txt
    Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $stageApp 'LICENSE.txt')

    # One token list for NOTICES and the usage guide (single-pass replacement; unknown token = fail).
    # No source tokens: the public package carries no ffmpeg and no source archive (MF-10).
    # Template alignment (S3, locked by dev-verification/test_static_repo.py): every token used by
    # THIRD-PARTY-NOTICES.template.txt is in this list; FFMPEG_EXE_SIZE_BYTES/FFPROBE_EXE_SIZE_BYTES
    # are provided but currently unused by the templates. usage-guide.txt is static (no tokens,
    # engine file name/URL written out); it still passes Expand-TemplateTokens so a stray token fails.
    $tokens = @{
        '{{APP_VERSION}}'            = $version
        '{{FFMPEG_VERSION_STRING}}'  = $pin.versionString
        '{{FFMPEG_ZIP_FILE_NAME}}'   = $pin.zipFileName
        '{{FFMPEG_ZIP_URL}}'         = $pin.zipUrl
        '{{FFMPEG_ZIP_SHA256}}'      = $pin.zipSha256
        '{{FFMPEG_EXE_SHA256}}'      = $pin.ffmpegExeSha256
        '{{FFMPEG_EXE_SIZE_BYTES}}'  = [string]$pin.ffmpegExeSizeBytes
        '{{FFPROBE_EXE_SHA256}}'     = $pin.ffprobeExeSha256
        '{{FFPROBE_EXE_SIZE_BYTES}}' = [string]$pin.ffprobeExeSizeBytes
        '{{FFMPEG_VERSION_LINE}}'    = $report.VersionLine
        '{{FFMPEG_CONFIGURATION}}'   = $report.ConfigLine
    }
    $notices = [IO.File]::ReadAllText((Join-Path $root 'docs\THIRD-PARTY-NOTICES.template.txt'), [Text.Encoding]::UTF8)
    $notices = Expand-TemplateTokens $notices $tokens 'THIRD-PARTY-NOTICES.template.txt'
    Write-Utf8 (Join-Path $stageApp 'THIRD-PARTY-NOTICES.txt') $notices $true

    $guide = [IO.File]::ReadAllText((Join-Path $root 'docs\usage-guide.txt'), [Text.Encoding]::UTF8)
    $guide = Expand-TemplateTokens $guide $tokens 'usage-guide.txt'
    Write-Utf8 (Join-Path $stageApp $guideName) $guide $true

    # ---------- zip: entries written by hand with '/' separators (identical on 5.1 and pwsh),
    # UTF-8 file-name flag, fixed entry timestamp for reproducibility.
    $zipOut = Join-Path $dist $zipName
    $expectedEntries = @($exeName, 'THIRD-PARTY-NOTICES.txt', $guideName, 'LICENSE.txt') |
        ForEach-Object { "$folderName/$_" } | Sort-Object
    $entryTime = New-Object DateTimeOffset(1980, 1, 2, 0, 0, 0, [TimeSpan]::Zero)
    $fs = [IO.File]::Open($zipOut, [IO.FileMode]::Create)
    try {
        $zip = New-Object -TypeName System.IO.Compression.ZipArchive -ArgumentList $fs, ([IO.Compression.ZipArchiveMode]::Create), $false, ([Text.Encoding]::UTF8)
        try {
            foreach ($entryName in $expectedEntries) {
                $leaf = $entryName.Substring($folderName.Length + 1)
                $entry = $zip.CreateEntry($entryName, [IO.Compression.CompressionLevel]::Optimal)
                $entry.LastWriteTime = $entryTime
                $src = [IO.File]::OpenRead((Join-Path $stageApp $leaf))
                try {
                    $dst = $entry.Open()
                    try { $src.CopyTo($dst) } finally { $dst.Dispose() }
                }
                finally { $src.Dispose() }
            }
        }
        finally { $zip.Dispose() }
    }
    finally { $fs.Dispose() }

    # ---------- zip content check: exactly these 4 entries, '/' separators, zero ffmpeg
    $zipRead = [IO.Compression.ZipFile]::OpenRead($zipOut)
    try { $actualEntries = @($zipRead.Entries | ForEach-Object { $_.FullName } | Sort-Object) } finally { $zipRead.Dispose() }
    if (($expectedEntries -join '|') -ne ($actualEntries -join '|')) {
        throw "zip content mismatch.`n  expected: $($expectedEntries -join ', ')`n  actual:   $($actualEntries -join ', ')"
    }
    foreach ($e in $actualEntries) {
        if ($e.IndexOf('\') -ge 0) { throw "zip entry uses a backslash separator: $e" }
        if ($e -match '(ffmpeg|ffprobe).*\.exe$' -or $e -like '*LICENSE-ffmpeg*') { throw "Forbidden engine file in public zip: $e" }
    }
    Write-Host "  zip content OK ($($actualEntries.Count) files, zero ffmpeg)"

    # ---------- SHA256SUMS.txt: zip line + exe line (exe line is for after-unzip checking)
    $zipHash = Get-Sha256 $zipOut
    $exeHash = Get-Sha256 $exePath
    Write-Utf8 (Join-Path $dist 'SHA256SUMS.txt') ("$zipHash  $zipName`n$exeHash  $exeName`n") $false

    # ---------- release-notes.md draft
    $changes = '(see CHANGELOG.md)'
    $changelog = [IO.File]::ReadAllText((Join-Path $root 'CHANGELOG.md'), [Text.Encoding]::UTF8)
    $m = [regex]::Match($changelog, '(?ms)^## ' + [regex]::Escape($version) + '[^\r\n]*\r?\n(.*?)(?=^## |\z)')
    if ($m.Success) { $changes = $m.Groups[1].Value.Trim() }
    $notes = [IO.File]::ReadAllText((Join-Path $root 'docs\release-notes.template.md'), [Text.Encoding]::UTF8)
    # release-notes alignment: every token in release-notes.template.md is in this list.
    $noteTokens = @{
        '{{VERSION}}'            = $version
        '{{CHANGES}}'            = $changes
        '{{FFMPEG_VERSION}}'     = $pin.versionString
        '{{FFMPEG_ZIP_FILE_NAME}}' = $pin.zipFileName
        '{{FFMPEG_ZIP_URL}}'     = $pin.zipUrl
        '{{ZIP_SHA256}}'         = $zipHash
        '{{EXE_SHA256}}'         = $exeHash
        '{{ZIP_NAME}}'           = $zipName
    }
    $notes = Expand-TemplateTokens $notes $noteTokens 'release-notes.template.md'
    Write-Utf8 (Join-Path $dist 'release-notes.md') $notes $false
}
finally {
    Remove-OwnedFolder $stage 'stage'
}

# ---------- upload gate (MF-3): dist exactly 3 files, no engine anywhere; workflow re-checks
Assert-DistAllowlist $dist $zipName

Write-Host ''
Write-Host "Done. Output in $dist"
Get-ChildItem -LiteralPath $dist | ForEach-Object { Write-Host ("  {0,12:N0}  {1}" -f $_.Length, $_.Name) }
