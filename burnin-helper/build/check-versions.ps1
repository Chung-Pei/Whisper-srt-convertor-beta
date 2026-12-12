<#
.SYNOPSIS
  Version consistency across the four places (plan S3.4): AssemblyInfo.cs (single source),
  app.manifest, tests csproj, CHANGELOG.md first heading. Throws on any disagreement.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$version = Assert-VersionConsistency $root
Write-Host "Version consistency OK: $version (AssemblyInfo / manifest / test csproj / CHANGELOG)"
