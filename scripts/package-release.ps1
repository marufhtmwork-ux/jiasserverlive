<#
.SYNOPSIS
    Builds and packages JIASS Emulator Optimizer (Dashboard + Self-Contained Agent + WiX v5 MSI).
.DESCRIPTION
    1. Builds @jiass/local-dashboard production bundle (no dev demo data).
    2. Publishes Jiass.Agent (Release, win-x64, self-contained runtime).
    3. Bundles local-dashboard static files into Agent wwwroot/ and support scripts.
    4. Compiles WiX Toolset v5 MSI package under artifacts/release/.
    5. Computes SHA-256 checksum and emits unsigned-notice release metadata JSON.
#>
[CmdletBinding()]
param(
    [string]$Version = "1.0.0",
    [string]$Configuration = "Release",
    [switch]$SkipDashboardBuild
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$StagingDir = Join-Path $RepoRoot "artifacts\staging\win-x64"
$ReleaseDir = Join-Path $RepoRoot "artifacts\release"
$DashboardDist = Join-Path $RepoRoot "apps\local-dashboard\dist"
$AgentProj = Join-Path $RepoRoot "apps\agent\src\Jiass.Agent\Jiass.Agent.csproj"
$WixProj = Join-Path $RepoRoot "installer\wix\JiassInstaller.wixproj"

Write-Host "==> Preparing release packaging for JIASS Emulator Optimizer v$Version ..."

if (-not $SkipDashboardBuild) {
    Write-Host "==> Building @jiass/contracts, @jiass/design-tokens, and @jiass/local-dashboard ..."
    Push-Location $RepoRoot
    try {
        & pnpm --filter @jiass/contracts typecheck
        if ($LASTEXITCODE -ne 0) { throw "Contracts typecheck failed" }
        & pnpm --filter @jiass/design-tokens typecheck
        if ($LASTEXITCODE -ne 0) { throw "Design tokens typecheck failed" }
        & pnpm --filter @jiass/local-dashboard build
        if ($LASTEXITCODE -ne 0) { throw "Local dashboard build failed" }
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path (Join-Path $DashboardDist "index.html"))) {
    throw "Missing dashboard build output at $DashboardDist\index.html"
}

if (Test-Path $StagingDir) {
    Remove-Item -Path $StagingDir -Recurse -Force
}
New-Item -ItemType Directory -Path $StagingDir -Force | Out-Null
New-Item -ItemType Directory -Path $ReleaseDir -Force | Out-Null

Write-Host "==> Publishing self-contained Windows Agent (win-x64, $Configuration) ..."
& dotnet publish $AgentProj `
    -c $Configuration `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=false `
    -p:Version=$Version `
    -p:InformationalVersion=$Version `
    -o $StagingDir
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed with exit code $LASTEXITCODE" }

# Embed Local Dashboard static files into Agent wwwroot/
$WwwRoot = Join-Path $StagingDir "wwwroot"
New-Item -ItemType Directory -Path $WwwRoot -Force | Out-Null
Copy-Item -Path (Join-Path $DashboardDist "*") -Destination $WwwRoot -Recurse -Force

Write-Host "==> Compiling WiX v5 MSI package ..."
& dotnet build $WixProj `
    -c $Configuration `
    -p:ProductVersion=$Version `
    -p:StagingDir=$StagingDir
if ($LASTEXITCODE -ne 0) { throw "WiX MSI build failed with exit code $LASTEXITCODE" }

$MsiSource = Join-Path $RepoRoot "installer\wix\bin\x64\$Configuration\en-US\JiassEmulatorOptimizer-$Version-win-x64.msi"
if (-not (Test-Path $MsiSource)) {
    $AltMsi = Get-ChildItem -Path (Join-Path $RepoRoot "installer\wix\bin") -Filter "JiassEmulatorOptimizer-*.msi" -Recurse | Select-Object -First 1
    if ($AltMsi) {
        $MsiSource = $AltMsi.FullName
    }
    else {
        throw "Expected MSI output was not produced under installer\wix\bin."
    }
}

$MsiTarget = Join-Path $ReleaseDir "JiassEmulatorOptimizer-$Version-win-x64.msi"
Copy-Item -Path $MsiSource -Destination $MsiTarget -Force

$Hash = (Get-FileHash -Path $MsiTarget -Algorithm SHA256).Hash.ToLowerInvariant()
$FileInfo = Get-Item -Path $MsiTarget
$SizeMb = [Math]::Round($FileInfo.Length / 1MB, 2)

"$Hash  JiassEmulatorOptimizer-$Version-win-x64.msi" | Set-Content -Path "$MsiTarget.sha256" -Encoding ASCII

$Metadata = [ordered]@{
    productName         = "JIASS Emulator Optimizer"
    version             = $Version
    channel             = "stable"
    fileName            = $FileInfo.Name
    fileSizeBytes       = $FileInfo.Length
    fileSizeMb          = $SizeMb
    sha256Checksum      = $Hash
    signatureAlgorithm  = "Ed25519"
    authenticodeSigned  = $false
    signingNotice       = "MSI package is unsigned until Authenticode code-signing certificate is supplied with signtool.exe."
    minOsVersion        = "10.0.19041"
    builtAtUtc          = [DateTimeOffset]::UtcNow.ToString("O")
}
$MetadataJson = $Metadata | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText((Join-Path $ReleaseDir "release-metadata-$Version.json"), $MetadataJson, [System.Text.UTF8Encoding]::new($false))

Write-Host ""
Write-Host "Packaging complete:"
Write-Host "  MSI Installer : $MsiTarget ($SizeMb MB)"
Write-Host "  SHA-256       : $Hash"
Write-Host "  Metadata JSON : $(Join-Path $ReleaseDir "release-metadata-$Version.json")"
Write-Host "  Authenticode  : UNSIGNED (requires OV/EV certificate signing prior to public Windows SmartScreen distribution)"
