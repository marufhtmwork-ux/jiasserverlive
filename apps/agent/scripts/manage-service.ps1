<#
.SYNOPSIS
    Starts, stops, restarts, or checks status of JiassAgentService.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("status", "start", "stop", "restart")]
    [string]$Action
)

$ErrorActionPreference = "Stop"
$ServiceName = "JiassAgentService"

if ($Action -ne "status") {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "Administrator privileges are required to $Action Windows Services. Re-run PowerShell as Administrator."
    }
}

$service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if (-not $service) {
    Write-Host "Service '$ServiceName' is not installed."
    exit 1
}

switch ($Action) {
    "status" {
        $service | Format-Table Name, DisplayName, Status, StartType -AutoSize
    }
    "start" {
        Start-Service -Name $ServiceName
        $service.WaitForStatus("Running", [TimeSpan]::FromSeconds(30))
        Write-Host "Service '$ServiceName' started."
    }
    "stop" {
        Stop-Service -Name $ServiceName -Force
        $service.WaitForStatus("Stopped", [TimeSpan]::FromSeconds(30))
        Write-Host "Service '$ServiceName' stopped."
    }
    "restart" {
        Restart-Service -Name $ServiceName -Force
        $service.WaitForStatus("Running", [TimeSpan]::FromSeconds(30))
        Write-Host "Service '$ServiceName' restarted."
    }
}
