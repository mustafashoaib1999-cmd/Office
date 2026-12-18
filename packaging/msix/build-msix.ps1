# Builds an MSIX package for the Microsoft Store from the release executable.
# The Store signs the package itself, so this package is deliberately unsigned.
# Usage: pwsh packaging/msix/build-msix.ps1 -Arch x64|arm64 -Exe <path to tessera-office.exe> -Out <file.msix>
param(
  [Parameter(Mandatory)][ValidateSet('x64', 'arm64')][string]$Arch,
  [Parameter(Mandatory)][string]$Exe,
  [Parameter(Mandatory)][string]$Out
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$root = Resolve-Path "$here/../.."

# Values from Partner Center (set as GitHub repository variables). The placeholders build a
# package for checking only; the Store rejects it until the real values are set.
$identity = if ($env:MSIX_IDENTITY_NAME) { $env:MSIX_IDENTITY_NAME } else { 'TesseraOffice.Unregistered' }
$publisher = if ($env:MSIX_PUBLISHER) { $env:MSIX_PUBLISHER } else { 'CN=TesseraOfficeUnregistered' }
$publisherName = if ($env:MSIX_PUBLISHER_DISPLAY_NAME) { $env:MSIX_PUBLISHER_DISPLAY_NAME } else { 'Tessera Office' }

$conf = Get-Content "$root/src-tauri/tauri.conf.json" -Raw | ConvertFrom-Json
$version = "$($conf.version).0"   # MSIX needs four parts; the last must be 0 for the Store

$layout = Join-Path ([IO.Path]::GetTempPath()) "tessera-msix-$Arch"
Remove-Item $layout -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory "$layout/Assets" | Out-Null
Copy-Item $Exe "$layout/tessera-office.exe"
foreach ($n in 'StoreLogo', 'Square44x44Logo', 'Square71x71Logo', 'Square150x150Logo', 'Square310x310Logo', 'Wide310x150Logo') {
  Copy-Item "$root/src-tauri/icons/$n.png" "$layout/Assets/$n.png"
}
(Get-Content "$here/AppxManifest.xml" -Raw).
  Replace('{{IDENTITY_NAME}}', $identity).
  Replace('{{PUBLISHER}}', [Security.SecurityElement]::Escape($publisher)).
  Replace('{{PUBLISHER_DISPLAY_NAME}}', [Security.SecurityElement]::Escape($publisherName)).
  Replace('{{VERSION}}', $version).
  Replace('{{ARCH}}', $Arch) | Set-Content "$layout/AppxManifest.xml" -Encoding utf8

# makeappx.exe ships with the Windows SDK; use the newest one installed.
$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" |
  Sort-Object { [version]($_.Directory.Parent.Name) } | Select-Object -Last 1
if (-not $makeappx) { throw 'makeappx.exe not found: install the Windows 10/11 SDK' }

New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
& $makeappx.FullName pack /o /d $layout /p $Out
if ($LASTEXITCODE -ne 0) { throw "makeappx failed with exit code $LASTEXITCODE" }
Write-Host "Built $Out (identity $identity, version $version, $Arch)"
