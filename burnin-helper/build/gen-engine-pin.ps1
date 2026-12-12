<#
.SYNOPSIS
  Generate src\WhisperBurninHelper\Core\EnginePin.g.cs from ffmpeg-pin.json (MF-15).
.DESCRIPTION
  The generated file is gitignored and overwritten on every build; hand edits do not survive.
  Run this before any dotnet build that does not go through build.ps1 / run-tests.ps1
  (helper-ci does). Throws when the pin is incomplete or a constant disagrees with the pin.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
. (Join-Path $PSScriptRoot 'lib\ffmpeg-verify.ps1')
Set-Utf8Console    # code page 65001

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$pin = Read-FfmpegPin (Join-Path $root 'ffmpeg-pin.json')
$path = Write-EnginePinConstants $pin $root
Write-Host "EnginePin constants generated from ffmpeg-pin.json: $path"
