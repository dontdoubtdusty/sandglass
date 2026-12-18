# Copies the sandglass mod from this folder (the source of truth) to the
# installed copy that every Claude Code session loads, then validates it.
#   powershell -ExecutionPolicy Bypass -File .\sync.ps1

$ErrorActionPreference = 'Stop'
$src = $PSScriptRoot
$dst = Join-Path $env:USERPROFILE '.claude\mods\sandglass'

New-Item -ItemType Directory -Force (Join-Path $dst '.claude-plugin') | Out-Null
New-Item -ItemType Directory -Force (Join-Path $dst 'hooks') | Out-Null

$files = @(
  '.claude-plugin\plugin.json',
  'hooks\hooks.json',
  'hooks\register.tsx',
  'tsconfig.json'
)
foreach ($f in $files) {
  Copy-Item -Force (Join-Path $src $f) (Join-Path $dst $f)
  Write-Host "copied $f"
}

claude plugin validate $dst
