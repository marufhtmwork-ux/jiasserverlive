<#
.SYNOPSIS
    Cleanly stops and uninstalls JIASS Emulator Optimizer Agent Windows Service.
#>
[CmdletBinding()]
param(
    [switch]$PurgeProgramData
)

$ErrorActionPreference = "Stop"
$ServiceName = "JiassAgentService"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Administrator privileges are required to uninstall Windows Services. Re-run PowerShell as Administrator."
}

$service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if (-not $service) {
    Write-Host "Service '$ServiceName' is not installed."
}
else {
    if ($service.Status -ne "Stopped") {
        Write-Host "Stopping $ServiceName ..."
        Stop-Service -Name $ServiceName -Force
        $service.WaitForStatus("Stopped", [TimeSpan]::FromSeconds(30))
    }

    Write-Host "Removing Windows Service $ServiceName ..."
    & sc.exe delete $ServiceName
    if ($LASTEXITCODE -ne 0) {
        throw "sc.exe delete failed with exit code $LASTEXITCODE"
    }
    Write-Host "Service '$ServiceName' removed cleanly."
}

if ($PurgeProgramData) {
    $programDataDir = Join-Path $env:ProgramData "JIASS\Agent"
    if (Test-Path $programDataDir) {
        Remove-Item -Path $programDataDir -Recurse -Force
        Write-Host "Removed $programDataDir."
    }
}
