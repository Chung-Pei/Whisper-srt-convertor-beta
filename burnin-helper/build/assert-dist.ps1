<#
.SYNOPSIS
  Pre-upload allowlist assertion for dist\ (MF-3). The packaging workflow runs this as its own
  step immediately before upload-artifact, so a bad dist fails the workflow and uploads nothing.
.DESCRIPTION
  dist must contain exactly WhisperBurninHelper-win64.zip, SHA256SUMS.txt and release-notes.md,
  no subfolders, and no ffmpeg/ffprobe binary, LICENSE-ffmpeg, source archive or personal zip.
#>
[CmdletBinding()]
param([string]$DistDir = '')

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $DistDir) { $DistDir = Join-Path $root 'dist' }
Assert-DistAllowlist $DistDir 'WhisperBurninHelper-win64.zip'
