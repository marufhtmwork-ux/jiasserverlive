<#
.SYNOPSIS
    Explicit opt-in helper to add or remove a narrow Private-profile Windows Firewall rule
    for JIASS Agent LAN access (TCP 4545, LocalSubnet only).
.DESCRIPTION
    NEVER runs automatically. Must be executed explicitly by an Administrator.
    Does not allow Public network profile inbound traffic.
#>
[CmdletBinding()]
param(
    [ValidateSet("enable", "disable")]
    [string]$Action = "enable",
    [int]$Port = 4545
)

$ErrorActionPreference = "Stop"
$RuleName = "JIASS Agent Private LAN"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Administrator privileges are required to modify Windows Firewall rules."
}

$existing = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
if ($existing) {
    Remove-NetFirewallRule -DisplayName $RuleName
    Write-Host "Removed existing firewall rule '$RuleName'."
}

if ($Action -eq "enable") {
    New-NetFirewallRule `
        -DisplayName $RuleName `
        -Direction Inbound `
        -Protocol TCP `
        -LocalPort $Port `
        -Profile Private,Domain `
        -RemoteAddress LocalSubnet `
        -Action Allow | Out-Null
    Write-Host "Enabled narrow Windows Firewall rule '$RuleName' (TCP $Port, Private/Domain, LocalSubnet only)."
}
