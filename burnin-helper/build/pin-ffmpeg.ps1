<#
.SYNOPSIS
  Check the pinned ffmpeg build: verify first, run later (dual-version plan S2/S3).
.DESCRIPTION
  ffmpeg-pin.json holds EXPECTED values from the S2 three-hash evidence (publisher .sha256 +
  GitHub asset digest for the zip; both exe hashes and sizes derived from the verified zip).
  The order is fixed:
    1. download (or reuse the cache file) - nothing is unpacked or run
    2. zip size and SHA-256 must equal the expected values
    3. every zip entry path is checked, then the zip is unpacked
    4. ffmpeg.exe and ffprobe.exe size and SHA-256 must equal the expected values
    5. only now ffmpeg.exe and ffprobe.exe are run (version, configuration, encoders, filter)
  There is no source tarball and no source pin fields (MF-10). When zipSha256 is empty the
  script measures it, prints it and STOPS by throwing: that number is not trusted until it is
  compared with the publisher value and the platform digest and written into the pin file.
  An empty ffmpegExeSha256 / ffprobeExeSha256 can be measured from the verified zip with
  -WriteDerivedHashes. A value already in the pin file is never overwritten.
.PARAMETER WriteDerivedHashes
  Write ffmpegExeSha256 / ffprobeExeSha256 into the pin file when they are empty and the zip hash matched.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build\pin-ffmpeg.ps1
#>
[CmdletBinding()]
param([switch]$WriteDerivedHashes)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Invoke-PinFfmpeg -PinPath (Join-Path $root 'ffmpeg-pin.json') -CacheDir (Join-Path $root 'build\cache') -WriteDerivedHashes:$WriteDerivedHashes | Out-Null

Write-Host ''
Write-Host 'Pin check passed. Upgrading ffmpeg later means a new helper release: redo the S2 evidence and the acceptance matrix.'
