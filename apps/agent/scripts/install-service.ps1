<#
.SYNOPSIS
    Installs and configures JIASS Emulator Optimizer Agent as a transparent Windows Service.
.DESCRIPTION
    Publishes (if needed) or registers Jiass.Agent.exe with Windows Service Control Manager:
      - Service Name: JiassAgentService
      - Display Name: JIASS Emulator Optimizer Agent
      - Startup Type: Automatic (Session 0, non-interactive)
      - Failure Recovery: Restart after 5s / 15s / 60s
    Requires Administrator privileges.
#>
[CmdletBinding()]
param(
    [string]$ExecutablePath,
    [string]$Configuration = "Release",
    [switch]$StartAfterInstall
)

$ErrorActionPreference = "Stop"
$ServiceName = "JiassAgentService"
$DisplayName = "JIASS Emulator Optimizer Agent"
$Description = "Transparent local background service for JIASS Emulator Optimizer (loopback 127.0.0.1:4545 in Phase 3)."

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Administrator privileges are required to install Windows Services. Re-run PowerShell as Administrator."
}

$agentRoot = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($ExecutablePath)) {
    $publishDir = Join-Path $agentRoot "publish\win-x64"
    $projPath = Join-Path $agentRoot "src\Jiass.Agent\Jiass.Agent.csproj"
    Write-Host "Publishing Jiass.Agent ($Configuration) to $publishDir ..."
    & dotnet publish $projPath -c $Configuration -r win-x64 --self-contained false -o $publishDir
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet publish failed with exit code $LASTEXITCODE"
    }
    $ExecutablePath = Join-Path $publishDir "Jiass.Agent.exe"
}

$resolvedExe = (Resolve-Path $ExecutablePath).Path
if (-not (Test-Path $resolvedExe)) {
    throw "Agent executable not found at: $resolvedExe"
}

$programDataDir = Join-Path $env:ProgramData "JIASS\Agent"
New-Item -ItemType Directory -Path $programDataDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $programDataDir "logs") -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $programDataDir "secrets") -Force | Out-Null

# Restrict %ProgramData%\JIASS\Agent write access to SYSTEM and Administrators.
& icacls $programDataDir /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" | Out-Null

$existing = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($existing) {
    if ($existing.Status -ne "Stopped") {
        Write-Host "Stopping existing $ServiceName ..."
        Stop-Service -Name $ServiceName -Force
        $existing.WaitForStatus("Stopped", [TimeSpan]::FromSeconds(30))
    }
    Write-Host "Updating existing service configuration for $ServiceName ..."
    & sc.exe config $ServiceName binPath= "`"$resolvedExe`"" start= auto DisplayName= "`"$DisplayName`""
    if ($LASTEXITCODE -ne 0) { throw "sc.exe config failed with exit code $LASTEXITCODE" }
}
else {
    Write-Host "Creating Windows Service $ServiceName ..."
    & sc.exe create $ServiceName binPath= "`"$resolvedExe`"" start= auto DisplayName= "`"$DisplayName`""
    if ($LASTEXITCODE -ne 0) { throw "sc.exe create failed with exit code $LASTEXITCODE" }
}

& sc.exe description $ServiceName "`"$Description`"" | Out-Null
& sc.exe failure $ServiceName reset= 86400 actions= restart/5000/restart/15000/restart/60000 | Out-Null
& sc.exe failureflag $ServiceName 1 | Out-Null

Write-Host "Windows Service '$ServiceName' ($DisplayName) configured successfully."
if ($StartAfterInstall) {
    Start-Service -Name $ServiceName
    (Get-Service -Name $ServiceName).WaitForStatus("Running", [TimeSpan]::FromSeconds(30))
    Write-Host "Service '$ServiceName' is now Running."
}
