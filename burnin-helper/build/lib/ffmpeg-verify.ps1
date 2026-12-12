<#
.SYNOPSIS
  Shared helpers for build\pin-ffmpeg.ps1, build\build.ps1, build\run-tests.ps1 and build\test-pin-flow.ps1 (dot-sourced).
.DESCRIPTION
  Dual-version plan (S3): the public package contains NO ffmpeg. The pinned ffmpeg zip is downloaded at
  build time only (packaging workflow), verified, and used to run integration tests; it never enters
  dist\ or the public zip. There is no source tarball any more: the pin file must not carry source fields.
  One rule: a downloaded file is never unpacked, and nothing inside it is ever run, until its size and
  SHA-256 equal values that were NOT computed from that same download (ffmpeg-pin.json, S2 evidence).
  Three hashes are verified before anything runs: zip, ffmpeg.exe, ffprobe.exe.
  ASCII only: Windows PowerShell 5.1 reads a file without BOM as ANSI.
#>

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Runner download guards (plan S3.2/S3.4): generous for a ~115 MB zip, still bounded.
$script:FfmpegDownloadTimeoutSec = 600
$script:FfmpegDownloadMaxBytes = 209715200    # 200 MiB

# ---------------------------------------------------------------- small helpers

function Get-Sha256 {
    param([string]$Path)
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant()
}

# '' stays ''. Anything else must be 64 hex characters; the result is lower case.
function ConvertTo-Sha256 {
    param([string]$Value, [string]$Label)
    if ([string]::IsNullOrWhiteSpace($Value)) { return '' }
    $v = $Value.Trim().ToLowerInvariant()
    if ($v -notmatch '^[0-9a-f]{64}$') { throw "$Label is not a 64-character hex SHA-256 value: '$Value'" }
    return $v
}

function Get-PinValue {
    param($Pin, [string]$Name)
    $p = $Pin.PSObject.Properties[$Name]
    if ($null -eq $p) { return '' }
    return [string]$p.Value
}

function Get-PinSize {
    param($Pin, [string]$Name)
    $p = $Pin.PSObject.Properties[$Name]
    if ($null -eq $p -or $null -eq $p.Value -or [string]$p.Value -eq '') { return [long]0 }
    $n = [long]0
    if (-not [long]::TryParse([string]$p.Value, [ref]$n) -or $n -le 0) {
        throw "ffmpeg-pin.json: '$Name' must be a positive integer byte count, got '$($p.Value)'."
    }
    return $n
}

function Assert-HttpsUrl {
    param([string]$Url, [string]$Label)
    if ($Url -notmatch '^https://[^/\s]+/') { throw "$Label must be an https:// URL, got '$Url'" }
}

function Get-UrlFileName {
    param([string]$Url)
    $name = [IO.Path]::GetFileName(([Uri]$Url).AbsolutePath)
    if ([string]::IsNullOrEmpty($name)) { throw "Cannot get a file name from '$Url'" }
    return $name
}

# Console code page 65001 so zh-TW names print correctly under Windows PowerShell 5.1 and pwsh.
# Best effort: a redirected console may refuse; that must not fail the build.
function Set-Utf8Console {
    try { [Console]::OutputEncoding = New-Object Text.UTF8Encoding($false) } catch { }
    try { $null = & chcp.com 65001 } catch { }
}

# ---------------------------------------------------------------- pin file

# Returns an object with the same (camelCase) field names as ffmpeg-pin.json; hashes are lower case or ''.
# Any source* field is a hard error (MF-10: the source tarball is gone, the fields must not come back).
function Read-FfmpegPin {
    param([string]$PinPath)
    if (-not (Test-Path -LiteralPath $PinPath -PathType Leaf)) { throw "Pin file not found: $PinPath" }
    $json = [IO.File]::ReadAllText($PinPath) | ConvertFrom-Json
    foreach ($prop in $json.PSObject.Properties) {
        if ($prop.Name -like 'source*') {
            throw "ffmpeg-pin.json: field '$($prop.Name)' must not exist (dual-version plan MF-10: no source tarball). Remove it."
        }
    }
    foreach ($name in @('version', 'versionString', 'zipFileName', 'zipUrl')) {
        if ([string]::IsNullOrWhiteSpace((Get-PinValue $json $name))) { throw "ffmpeg-pin.json: '$name' is empty." }
    }
    $pin = [pscustomobject]@{
        version            = (Get-PinValue $json 'version')
        versionString      = (Get-PinValue $json 'versionString')
        zipFileName        = (Get-PinValue $json 'zipFileName')
        zipUrl             = (Get-PinValue $json 'zipUrl')
        zipSha256          = (ConvertTo-Sha256 (Get-PinValue $json 'zipSha256') 'zipSha256')
        zipSizeBytes       = (Get-PinSize $json 'zipSizeBytes')
        ffmpegExeSha256    = (ConvertTo-Sha256 (Get-PinValue $json 'ffmpegExeSha256') 'ffmpegExeSha256')
        ffmpegExeSizeBytes = (Get-PinSize $json 'ffmpegExeSizeBytes')
        ffprobeExeSha256   = (ConvertTo-Sha256 (Get-PinValue $json 'ffprobeExeSha256') 'ffprobeExeSha256')
        ffprobeExeSizeBytes = (Get-PinSize $json 'ffprobeExeSizeBytes')
    }
    Assert-HttpsUrl $pin.zipUrl 'zipUrl'
    if ((Get-UrlFileName $pin.zipUrl) -ne $pin.zipFileName) {
        throw "ffmpeg-pin.json: zipFileName '$($pin.zipFileName)' does not match the file name in zipUrl."
    }
    if ($pin.zipFileName.IndexOf($pin.version) -lt 0) { throw "ffmpeg-pin.json: zipFileName does not contain version '$($pin.version)'." }
    if (-not $pin.versionString.StartsWith($pin.version, [StringComparison]::Ordinal)) {
        throw "ffmpeg-pin.json: versionString does not start with version '$($pin.version)'."
    }
    return $pin
}

# Packaging needs all three hashes and all three sizes; an empty one means the pin was never completed.
function Assert-PinComplete {
    param($Pin)
    $missing = @()
    foreach ($name in @('zipSha256', 'ffmpegExeSha256', 'ffprobeExeSha256')) {
        if ([string]::IsNullOrEmpty([string]$Pin.$name)) { $missing += $name }
    }
    foreach ($name in @('zipSizeBytes', 'ffmpegExeSizeBytes', 'ffprobeExeSizeBytes')) {
        if ([long]$Pin.$name -le 0) { $missing += $name }
    }
    if ($missing.Count -gt 0) {
        throw ('ffmpeg-pin.json has empty pin fields (' + ($missing -join ', ') + '). Redo the S2 three-hash evidence, review the values, and commit the pin file.')
    }
}

# Fills ONE empty hash field in the raw JSON text (keeps the other text byte for byte). Refuses to overwrite.
# The write is atomic: temp file in the same folder, then replace, then re-read and verify.
function Set-PinHashField {
    param([string]$PinPath, [string]$Field, [string]$Value)
    if ($Value -notmatch '^[0-9a-f]{64}$') { throw "Refusing to write '$Value' into $Field" }
    $raw = [IO.File]::ReadAllText($PinPath)
    $pattern = '("' + $Field + '"\s*:\s*)""'
    if (-not [regex]::IsMatch($raw, $pattern)) { throw "$Field is not empty in the pin file; refusing to overwrite it." }
    $updated = [regex]::Replace($raw, $pattern, ('${1}"' + $Value + '"'))
    $tmp = $PinPath + '.tmp-' + [Guid]::NewGuid().ToString('N')
    try {
        [IO.File]::WriteAllText($tmp, $updated, (New-Object Text.UTF8Encoding($false)))
        Move-Item -LiteralPath $tmp -Destination $PinPath -Force
    }
    finally {
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
    }
    $check = Read-FfmpegPin $PinPath
    if ([string]$check.$Field -ne $Value) { throw "Pin file check after writing $Field failed." }
}

# ---------------------------------------------------------------- EnginePin.g.cs (MF-15)
# The GUI constants are generated from the pin file at build time; the generated file is NOT in the repo
# (.gitignore) and is overwritten on every build, so hand edits cannot survive. The C# side is the
# contract (src\WhisperBurninHelper\Core\EnginePin.cs): namespace WhisperBurninHelper.Core, class
# EnginePinGenerated, IsGenerated = true plus the six locked values (version string, two exe hashes,
# two exe sizes, download URL, zip file name). The fallback file has IsGenerated = false and empty
# hashes; packaging must never ship it (build.ps1 asserts the generated file, see below).

function ConvertTo-CSharpStringLiteral {
    param([string]$Value)
    return '"' + $Value.Replace('\', '\\').Replace('"', '\"') + '"'
}

function Get-EnginePinConstantsText {
    param($Pin)
    $lines = @(
        '// <auto-generated> Generated from ffmpeg-pin.json by build\lib\ffmpeg-verify.ps1 (MF-15). Do not edit; do not commit.',
        'namespace WhisperBurninHelper.Core',
        '{',
        '    public static class EnginePinGenerated',
        '    {',
        '        public const bool IsGenerated = true;',
        ('        public const string VersionString = ' + (ConvertTo-CSharpStringLiteral $Pin.versionString) + ';'),
        ('        public const string FfmpegSha256 = ' + (ConvertTo-CSharpStringLiteral $Pin.ffmpegExeSha256) + ';'),
        ('        public const string FfprobeSha256 = ' + (ConvertTo-CSharpStringLiteral $Pin.ffprobeExeSha256) + ';'),
        ('        public const long FfmpegSize = ' + [string]$Pin.ffmpegExeSizeBytes + 'L;'),
        ('        public const long FfprobeSize = ' + [string]$Pin.ffprobeExeSizeBytes + 'L;'),
        ('        public const string DownloadUrl = ' + (ConvertTo-CSharpStringLiteral $Pin.zipUrl) + ';'),
        ('        public const string ZipFileName = ' + (ConvertTo-CSharpStringLiteral $Pin.zipFileName) + ';'),
        '    }',
        '}'
    )
    return ($lines -join "`n") + "`n"
}

function Get-EnginePinPath {
    param([string]$Root)
    return (Join-Path $Root 'src\WhisperBurninHelper\Core\EnginePin.g.cs')
}

function Write-EnginePinConstants {
    param($Pin, [string]$Root)
    Assert-PinComplete $Pin
    $path = Get-EnginePinPath $Root
    [IO.File]::WriteAllText($path, (Get-EnginePinConstantsText $Pin), (New-Object Text.UTF8Encoding($false)))
    Assert-EnginePinConstants $Pin $Root
    return $path
}

# Parses the generated file back and compares every constant with the pin, character for character.
# A one-character tamper in either the pin or the generated file makes this throw (negative test).
function Assert-EnginePinConstants {
    param($Pin, [string]$Root)
    $path = Get-EnginePinPath $Root
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "EnginePin.g.cs missing: $path (run build\gen-engine-pin.ps1)" }
    $text = [IO.File]::ReadAllText($path)
    # Contract shape first: a fallback-shaped file (IsGenerated = false) must never pass as generated.
    if ($text -notmatch '(?m)^namespace WhisperBurninHelper\.Core\s*$') {
        throw 'EnginePin.g.cs: namespace is not WhisperBurninHelper.Core. Regenerate; do not hand-edit.'
    }
    if ($text -notmatch 'public static class EnginePinGenerated') {
        throw 'EnginePin.g.cs: class EnginePinGenerated not found. Regenerate; do not hand-edit.'
    }
    if ($text -notmatch 'public const bool IsGenerated = true;') {
        throw 'EnginePin.g.cs: IsGenerated is not true (fallback pin must never ship). Regenerate; do not hand-edit.'
    }
    $strings = @{
        VersionString  = $Pin.versionString
        FfmpegSha256   = $Pin.ffmpegExeSha256
        FfprobeSha256  = $Pin.ffprobeExeSha256
        DownloadUrl    = $Pin.zipUrl
        ZipFileName    = $Pin.zipFileName
    }
    foreach ($name in $strings.Keys) {
        $m = [regex]::Match($text, 'public const string ' + $name + ' = "([^"]*)";')
        if (-not $m.Success) { throw "EnginePin.g.cs: constant $name not found." }
        if ($m.Groups[1].Value -cne [string]$strings[$name]) {
            throw "EnginePin.g.cs: $name does not match ffmpeg-pin.json. Regenerate; do not hand-edit."
        }
    }
    $sizes = @{ FfmpegSize = $Pin.ffmpegExeSizeBytes; FfprobeSize = $Pin.ffprobeExeSizeBytes }
    foreach ($name in $sizes.Keys) {
        $m = [regex]::Match($text, 'public const long ' + $name + ' = (\d+)L;')
        if (-not $m.Success) { throw "EnginePin.g.cs: constant $name not found." }
        if ([long]$m.Groups[1].Value -ne [long]$sizes[$name]) {
            throw "EnginePin.g.cs: $name does not match ffmpeg-pin.json. Regenerate; do not hand-edit."
        }
    }
}

# ---------------------------------------------------------------- version consistency (four places)
# AssemblyInfo.cs is the single source; app.manifest, the test csproj and the CHANGELOG first
# heading must agree. Returns the x.y.z version string.

function Assert-VersionConsistency {
    param([string]$Root)
    $asmInfo = [IO.File]::ReadAllText((Join-Path $Root 'src\WhisperBurninHelper\Properties\AssemblyInfo.cs'))
    if ($asmInfo -notmatch 'AssemblyVersion\("(\d+)\.(\d+)\.(\d+)\.(\d+)"\)') { throw 'AssemblyVersion not found in AssemblyInfo.cs' }
    $version = "$($Matches[1]).$($Matches[2]).$($Matches[3])"
    $four = "$version.$($Matches[4])"
    if ($asmInfo -notmatch ('AssemblyFileVersion\("' + [regex]::Escape($four) + '"\)')) {
        throw "AssemblyInfo.cs: AssemblyFileVersion is not $four."
    }
    $manifest = [IO.File]::ReadAllText((Join-Path $Root 'src\WhisperBurninHelper\app.manifest'))
    if ($manifest -notmatch ('assemblyIdentity version="' + [regex]::Escape($four) + '"')) {
        throw "app.manifest: assemblyIdentity version is not $four."
    }
    $testProj = [IO.File]::ReadAllText((Join-Path $Root 'tests\WhisperBurninHelper.Tests\WhisperBurninHelper.Tests.csproj'))
    if ($testProj -notmatch ('<AssemblyVersion>' + [regex]::Escape($four) + '</AssemblyVersion>')) {
        throw "Tests csproj: AssemblyVersion is not $four."
    }
    $changelog = [IO.File]::ReadAllText((Join-Path $Root 'CHANGELOG.md'))
    $m = [regex]::Match($changelog, '(?m)^## (\d+\.\d+\.\d+)')
    if (-not $m.Success) { throw 'CHANGELOG.md: no "## x.y.z" heading found.' }
    if ($m.Groups[1].Value -ne $version) {
        throw "CHANGELOG.md: first heading is $($m.Groups[1].Value), AssemblyInfo version is $version."
    }
    return $version
}

# ---------------------------------------------------------------- template tokens (single pass)
# Every {{TOKEN}} in the template must be known; replacement is one regex pass, so a value that
# itself contains {{...}} is inserted literally and never rescanned.

function Expand-TemplateTokens {
    param([string]$Text, [hashtable]$Tokens, [string]$Label)
    foreach ($m in [regex]::Matches($Text, '\{\{[A-Z0-9_]+\}\}')) {
        if (-not $Tokens.ContainsKey($m.Value)) { throw "Unknown token $($m.Value) in $Label (build token list and template disagree)." }
    }
    $evaluator = [Text.RegularExpressions.MatchEvaluator]{
        param($m)
        return [string]$Tokens[$m.Value]
    }
    return [regex]::Replace($Text, '\{\{[A-Z0-9_]+\}\}', $evaluator)
}

# ---------------------------------------------------------------- download + hash

function Invoke-DefaultDownload {
    param([string]$Url, [string]$Dest, [int]$TimeoutSec, [long]$MaxBytes)
    $ProgressPreference = 'SilentlyContinue'    # the progress bar slows Invoke-WebRequest a lot in Windows PowerShell 5.1
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $Url -OutFile $Dest -UseBasicParsing -TimeoutSec $TimeoutSec
}

# Downloads when the file is not in the cache, otherwise reuses it. Never trusts the file:
# the caller must verify size and hash before using it. Oversize downloads are deleted and refused.
function Get-CachedDownload {
    param([string]$Url, [string]$Dest, [string]$Label, [scriptblock]$Downloader,
          [int]$TimeoutSec = 600, [long]$MaxBytes = 209715200)
    Assert-HttpsUrl $Url $Label
    $reused = Test-Path -LiteralPath $Dest -PathType Leaf
    if ($reused) {
        Write-Host "  $Label - reusing cache file $Dest"
    }
    else {
        Write-Host "  $Label - downloading $Url (timeout ${TimeoutSec}s, max $MaxBytes bytes)"
        $part = $Dest + '.download'
        if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
        try {
            & $Downloader $Url $part $TimeoutSec $MaxBytes
            if (-not (Test-Path -LiteralPath $part -PathType Leaf)) { throw "$Label download produced no file." }
            $partSize = (Get-Item -LiteralPath $part).Length
            if ($partSize -gt $MaxBytes) {
                throw "$Label download is $partSize bytes, over the $MaxBytes byte limit. Refused; nothing was unpacked or run."
            }
            Move-Item -LiteralPath $part -Destination $Dest
        }
        finally {
            if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
        }
    }
    $hash = Get-Sha256 $Dest
    $size = (Get-Item -LiteralPath $Dest).Length
    if ($size -gt $MaxBytes) { throw "$Label file is $size bytes, over the $MaxBytes byte limit. Refused." }
    Write-Host ('  {0} - {1:N0} bytes, sha256 {2}' -f $Label, $size, $hash)
    return [pscustomobject]@{ Path = $Dest; Sha256 = $hash; SizeBytes = $size; Reused = $reused }
}

function Assert-ExpectedSize {
    param([long]$Actual, [long]$Expected, [string]$Label)
    if ($Expected -le 0) { throw "$Label has no expected size in the pin file." }
    if ($Actual -ne $Expected) {
        throw "$Label size mismatch. Nothing was unpacked or run.`n  expected $Expected bytes`n  actual   $Actual bytes"
    }
    Write-Host "  size OK: $Label ($Actual bytes)"
}

function Assert-ExpectedHash {
    param($File, [string]$Expected, [string]$Label)
    if ([string]::IsNullOrEmpty($Expected)) { throw "$Label has no expected SHA-256 in the pin file." }
    if ($File.Sha256 -eq $Expected) {
        Write-Host "  hash OK: $Label"
        return
    }
    if ($File.Reused) {
        throw ("$Label cache file does not match the expected SHA-256 (the cache may be damaged or replaced).`n" +
            "  file     $($File.Path)`n  expected $Expected`n  actual   $($File.Sha256)`n" +
            '  Nothing was unpacked or run. The file was NOT deleted or replaced. Delete it yourself and rerun for a fresh download.')
    }
    Remove-Item -LiteralPath $File.Path -Force
    throw ("$Label download does not match the expected SHA-256.`n" +
        "  expected $Expected`n  actual   $($File.Sha256)`n" +
        '  The downloaded file was deleted. Nothing was unpacked or run. Check the expected value and its source before changing it.')
}

function Assert-LocalHash {
    param([string]$Path, [string]$Expected, [string]$Label)
    $actual = Get-Sha256 $Path
    if ($actual -ne $Expected) {
        throw "$Label SHA-256 mismatch. Nothing was run.`n  expected $Expected`n  actual   $actual"
    }
    Write-Host "  hash OK: $Label"
}

# ---------------------------------------------------------------- safe unzip

# Returns a list of problems (nothing = safe). Writes nothing to disk.
function Get-ZipEntryProblems {
    param([string]$ZipPath, [string]$DestDir)
    $problems = New-Object 'System.Collections.Generic.List[string]'
    $destFull = [IO.Path]::GetFullPath($DestDir).TrimEnd('\') + '\'
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $zip = [IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        foreach ($entry in $zip.Entries) {
            $name = $entry.FullName
            if ([string]::IsNullOrEmpty($name)) { $problems.Add('entry with an empty name'); continue }
            $shown = "'" + $name + "'"
            if ($name.IndexOf([char]0) -ge 0) { $problems.Add("$shown contains a NUL character"); continue }
            $rel = $name.Replace('/', '\')
            if ($rel.StartsWith('\')) { $problems.Add("$shown is an absolute or UNC path"); continue }
            if ($rel.IndexOf(':') -ge 0) { $problems.Add("$shown contains ':' (drive letter or alternate data stream)"); continue }
            $bad = $false
            foreach ($seg in $rel.TrimEnd('\').Split('\')) {
                if ($seg -eq '..' -or $seg -eq '.') { $bad = $true }
                elseif ($seg.Length -gt 0 -and ($seg.EndsWith('.') -or $seg.EndsWith(' '))) { $bad = $true }
            }
            if ($bad) { $problems.Add("$shown has a '.', '..' or trailing dot/space path segment"); continue }
            try { $full = [IO.Path]::GetFullPath((Join-Path $destFull $rel)) }
            catch { $problems.Add("$shown is not a valid Windows path"); continue }
            if (-not $full.StartsWith($destFull, [StringComparison]::OrdinalIgnoreCase)) { $problems.Add("$shown resolves outside the target folder"); continue }
            if (-not $seen.Add($full.TrimEnd('\'))) { $problems.Add("$shown appears twice (same path after normalizing)") }
        }
    }
    finally { $zip.Dispose() }
    return $problems.ToArray()
}

# Checks EVERY entry first; when anything is wrong it throws before a single file is written.
function Expand-ZipSafely {
    param([string]$ZipPath, [string]$DestDir)
    $problems = @(Get-ZipEntryProblems $ZipPath $DestDir)
    if ($problems.Count -gt 0) {
        throw ("Unsafe zip, nothing was unpacked:`n  " + ((@($problems) | Select-Object -First 10) -join "`n  "))
    }
    New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
    $destFull = [IO.Path]::GetFullPath($DestDir).TrimEnd('\') + '\'
    $zip = [IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        foreach ($entry in $zip.Entries) {
            $rel = $entry.FullName.Replace('/', '\')
            $target = [IO.Path]::GetFullPath((Join-Path $destFull $rel))
            if (-not $target.StartsWith($destFull, [StringComparison]::OrdinalIgnoreCase)) { throw "Entry '$($entry.FullName)' resolves outside the target folder." }
            if ($entry.FullName.EndsWith('/') -or $entry.FullName.EndsWith('\')) {
                New-Item -ItemType Directory -Force -Path $target | Out-Null
            }
            else {
                New-Item -ItemType Directory -Force -Path ([IO.Path]::GetDirectoryName($target)) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $false)
            }
        }
    }
    finally { $zip.Dispose() }
}

# ---------------------------------------------------------------- ffmpeg package layout

# The gyan.dev zip has one top-level folder holding LICENSE and bin\. The exact paths are required;
# the first match of a recursive search is not good enough (spec P0-04).
function Resolve-FfmpegLayout {
    param([string]$ExtractDir)
    $top = @(Get-ChildItem -LiteralPath $ExtractDir -Force)
    $folders = @($top | Where-Object { $_.PSIsContainer })
    $root = $ExtractDir
    if ($top.Count -eq 1 -and $folders.Count -eq 1) { $root = $folders[0].FullName }
    $layout = [pscustomobject]@{
        Root    = $root
        Ffmpeg  = (Join-Path $root 'bin\ffmpeg.exe')
        Ffprobe = (Join-Path $root 'bin\ffprobe.exe')
        License = (Join-Path $root 'LICENSE')
    }
    foreach ($path in @($layout.Ffmpeg, $layout.Ffprobe, $layout.License)) {
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            $names = (@($top | ForEach-Object { $_.Name }) -join ', ')
            throw "Expected file not found in the ffmpeg package: $path (top level of the zip: $names)"
        }
    }
    return $layout
}

function Assert-Gplv3License {
    param([string]$Path)
    $lines = @([IO.File]::ReadAllLines($Path) | Where-Object { $_.Trim().Length -gt 0 } | Select-Object -First 5)
    $head = (@($lines | ForEach-Object { $_.Trim() }) -join ' ')
    if (($head -notmatch 'GNU GENERAL PUBLIC LICENSE') -or ($head -notmatch 'Version 3, 29 June 2007')) {
        throw "LICENSE in the ffmpeg package is not the GNU GPL version 3 text. First lines: $head"
    }
}

# Verify zip size+hash -> safe unpack -> exact layout -> GPLv3 text -> verify both exe size+hash.
# Never runs anything. With -AllowDerived an empty exe hash in the pin is accepted: the value is
# measured now, AFTER the zip hash matched, and returned in .Derived (the caller decides to write it).
function Expand-VerifiedFfmpeg {
    param($Pin, $ZipFile, [string]$ExtractDir, [switch]$AllowDerived)
    Assert-ExpectedSize $ZipFile.SizeBytes $Pin.zipSizeBytes 'ffmpeg zip'
    Assert-ExpectedHash $ZipFile $Pin.zipSha256 'ffmpeg zip'
    if (Test-Path -LiteralPath $ExtractDir) { Remove-Item -Recurse -Force -LiteralPath $ExtractDir }
    Expand-ZipSafely $ZipFile.Path $ExtractDir
    $layout = Resolve-FfmpegLayout $ExtractDir
    Assert-Gplv3License $layout.License
    $derived = @{}
    $targets = @(
        @{ Field = 'ffmpegExeSha256'; SizeField = 'ffmpegExeSizeBytes'; Path = $layout.Ffmpeg; Label = 'ffmpeg.exe' },
        @{ Field = 'ffprobeExeSha256'; SizeField = 'ffprobeExeSizeBytes'; Path = $layout.Ffprobe; Label = 'ffprobe.exe' }
    )
    foreach ($t in $targets) {
        $actualSize = (Get-Item -LiteralPath $t.Path).Length
        Assert-ExpectedSize $actualSize ([long]$Pin.($t.SizeField)) $t.Label
        $expected = [string]$Pin.($t.Field)
        if (-not [string]::IsNullOrEmpty($expected)) {
            Assert-LocalHash $t.Path $expected $t.Label
        }
        elseif ($AllowDerived) {
            $derived[$t.Field] = Get-Sha256 $t.Path
            Write-Host ('  ' + $t.Label + ' hash measured from the verified zip (not independent): ' + $derived[$t.Field])
        }
        else {
            throw ($t.Field + ' is empty in the pin file. Redo the S2 three-hash evidence and fill it in.')
        }
    }
    return [pscustomobject]@{ Layout = $layout; Derived = $derived }
}

# ---------------------------------------------------------------- the only place ffmpeg is run

function Invoke-DefaultFfmpeg {
    param([string]$Exe, [string[]]$ArgList)
    & $Exe @ArgList
    if ($LASTEXITCODE -ne 0) { throw "$Exe $($ArgList -join ' ') failed (exit $LASTEXITCODE)." }
}

function Get-FfmpegReport {
    param([string]$Exe, [scriptblock]$Runner)
    $version = @(& $Runner $Exe @('-version') | ForEach-Object { [string]$_ })
    $encoders = (@(& $Runner $Exe @('-hide_banner', '-encoders') | ForEach-Object { [string]$_ }) -join "`n")
    $filters = (@(& $Runner $Exe @('-hide_banner', '-filters') | ForEach-Object { [string]$_ }) -join "`n")
    $config = @($version | Where-Object { $_ -like 'configuration:*' })
    $firstVersionLine = ''
    if ($version.Count -gt 0) { $firstVersionLine = $version[0] }
    $configLine = ''
    if ($config.Count -gt 0) { $configLine = $config[0] }
    return [pscustomobject]@{
        VersionLines = $version
        VersionLine  = $firstVersionLine
        ConfigLine   = $configLine
        EncodersText = $encoders
        FiltersText  = $filters
    }
}

# Version string, GPLv3 configuration, libass, libx264, hardware encoders, aac, subtitles filter.
# Must contain --enable-version3; must NOT contain --enable-nonfree (plan S5 configuration list).
function Assert-FfmpegReport {
    param($Report, [string]$VersionString)
    $expectedStart = 'ffmpeg version ' + $VersionString
    if (-not $Report.VersionLine.StartsWith($expectedStart, [StringComparison]::Ordinal)) {
        throw "ffmpeg -version does not start with '$expectedStart'. Got: $($Report.VersionLine)"
    }
    foreach ($flag in @('--enable-gpl', '--enable-version3', '--enable-libass', '--enable-libx264')) {
        if ($Report.ConfigLine.IndexOf($flag, [StringComparison]::Ordinal) -lt 0) { throw "ffmpeg configuration does not contain $flag" }
    }
    if ($Report.ConfigLine.IndexOf('--enable-nonfree', [StringComparison]::Ordinal) -ge 0) {
        throw 'ffmpeg configuration contains --enable-nonfree; this build must not be used.'
    }
    foreach ($encoder in @('libx264', 'h264_nvenc', 'h264_qsv', 'h264_amf', 'aac')) {
        $pattern = '(?m)^\s*[VAS][A-Za-z.]{5}\s+' + [regex]::Escape($encoder) + '\s'
        if ($Report.EncodersText -notmatch $pattern) { throw "ffmpeg has no '$encoder' encoder" }
    }
    if ($Report.FiltersText -notmatch '(?m)^\s*[A-Za-z.]{2,3}\s+subtitles\s') { throw "ffmpeg has no 'subtitles' filter" }
}

# ffprobe smoke run, only after its size and hash matched the pin.
function Assert-FfprobeVersion {
    param([string]$Exe, [scriptblock]$Runner, [string]$VersionString)
    $lines = @(& $Runner $Exe @('-version') | ForEach-Object { [string]$_ })
    $expectedStart = 'ffprobe version ' + $VersionString
    if ($lines.Count -eq 0 -or -not $lines[0].StartsWith($expectedStart, [StringComparison]::Ordinal)) {
        $got = ''
        if ($lines.Count -gt 0) { $got = $lines[0] }
        throw "ffprobe -version does not start with '$expectedStart'. Got: $got"
    }
    Write-Host "  $($lines[0])"
}

# ---------------------------------------------------------------- dist allowlist (MF-3)
# dist must hold exactly the three public files and nothing else, anywhere in the tree.
# No ffmpeg/ffprobe binary, no LICENSE-ffmpeg, no source archive, no stage folder.

function Assert-DistAllowlist {
    param([string]$DistDir, [string]$ZipName)
    if (-not (Test-Path -LiteralPath $DistDir -PathType Container)) { throw "dist folder not found: $DistDir" }
    $expected = @($ZipName, 'SHA256SUMS.txt', 'release-notes.md') | Sort-Object
    $all = @(Get-ChildItem -LiteralPath $DistDir -Recurse -Force)
    $files = @($all | Where-Object { -not $_.PSIsContainer })
    $dirs = @($all | Where-Object { $_.PSIsContainer })
    if ($dirs.Count -gt 0) {
        throw ('dist must contain no subfolders (stage belongs outside dist): ' + ((@($dirs | ForEach-Object { $_.Name })) -join ', '))
    }
    $actual = @($files | ForEach-Object { $_.Name } | Sort-Object)
    if (($expected -join '|') -ne ($actual -join '|')) {
        throw "dist allowlist mismatch. Nothing may be uploaded.`n  expected exactly: $($expected -join ', ')`n  actual:           $($actual -join ', ')"
    }
    foreach ($f in $files) {
        if ($f.Name -match '^(ffmpeg|ffprobe).*\.exe$' -or $f.Name -like 'LICENSE-ffmpeg*' -or $f.Name -like '*.tar.xz' -or $f.Name -like '*-personal.zip') {
            throw "Forbidden file in dist: $($f.Name). Nothing may be uploaded."
        }
    }
    Write-Host "  dist allowlist OK (exactly $($actual.Count) files, no ffmpeg)"
}

# ---------------------------------------------------------------- pin-ffmpeg.ps1 pipeline

function Invoke-PinFfmpeg {
    param(
        [string]$PinPath,
        [string]$CacheDir,
        [switch]$WriteDerivedHashes,
        [scriptblock]$Runner,
        [scriptblock]$Downloader
    )
    if (-not $Runner) { $Runner = ${function:Invoke-DefaultFfmpeg} }
    if (-not $Downloader) { $Downloader = ${function:Invoke-DefaultDownload} }

    $pin = Read-FfmpegPin $PinPath
    New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null

    Write-Host 'Step 1: get the pinned zip (nothing is unpacked or run yet)'
    $zipFile = Get-CachedDownload $pin.zipUrl (Join-Path $CacheDir $pin.zipFileName) 'ffmpeg zip' $Downloader `
        -TimeoutSec $script:FfmpegDownloadTimeoutSec -MaxBytes $script:FfmpegDownloadMaxBytes

    if ([string]::IsNullOrEmpty($pin.zipSha256)) {
        throw ("STOPPED. ffmpeg-pin.json has no expected value for zipSha256, so nothing was unpacked or run.`n" +
            "  zip    $($zipFile.Sha256)  $($pin.zipUrl)`n" +
            "  That number was measured from the file just downloaded. It is NOT trusted yet.`n" +
            "  Compare it with the publisher .sha256 and the GitHub asset digest (S2 evidence),`n" +
            '  write the verified value into ffmpeg-pin.json, and run this script again.')
    }

    $extract = Join-Path $CacheDir ('extract-' + $pin.version)
    Write-Host 'Step 2: verify zip size+hash, check entries, unpack, verify ffmpeg.exe and ffprobe.exe size+hash (still nothing is run)'
    $bundle = Expand-VerifiedFfmpeg -Pin $pin -ZipFile $zipFile -ExtractDir $extract -AllowDerived:$WriteDerivedHashes

    Write-Host 'Step 3: run ffmpeg and ffprobe (only now, all three hashes matched) and check version/configuration'
    $report = Get-FfmpegReport $bundle.Layout.Ffmpeg $Runner
    Assert-FfmpegReport $report $pin.versionString
    Assert-FfprobeVersion $bundle.Layout.Ffprobe $Runner $pin.versionString

    foreach ($field in @($bundle.Derived.Keys)) {
        Set-PinHashField $PinPath $field ([string]$bundle.Derived[$field])
        Write-Host "  wrote $field into the pin file (measured from the verified zip)"
    }

    Write-Host ''
    Write-Host 'Pin check passed:'
    Write-Host "  version  $($report.VersionLine)"
    Write-Host "  config   $($report.ConfigLine)"
    Write-Host "  zip      $($zipFile.Sha256)"
    return [pscustomobject]@{ Report = $report; Bundle = $bundle; Zip = $zipFile }
}
