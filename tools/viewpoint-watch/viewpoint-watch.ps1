# Copyright (C) 2026 Okarim
# SPDX-License-Identifier: GPL-3.0-or-later
<#
.SYNOPSIS
    Shows a Windows notification when Project Viewpoint gets an update on the Steam Workshop.

.DESCRIPTION
    Dead County Nights is built against one Viewpoint version, so each Viewpoint update needs a manual check.
    This script asks the public Steam Web API (ISteamRemoteStorage/GetPublishedFileDetails/v1, no key) for the
    item's time_updated and compares it with the value saved in %LOCALAPPDATA%\viewpoint-watch\state.json.
    The first run only saves the value. Any later change shows a toast (or a message box if the toast fails)
    with a link to the Workshop change notes.

    The only network traffic is that one POST with the item id. Network errors are ignored silently.
    Uses only Windows PowerShell 5.1 and what ships with Windows; no extra modules.

.PARAMETER Install
    Copies this script to %LOCALAPPDATA%\viewpoint-watch\ and registers the scheduled task
    "Viewpoint Watch" for the current user (at logon and once a day). No admin rights needed.

.PARAMETER Uninstall
    Removes the scheduled task and the %LOCALAPPDATA%\viewpoint-watch\ folder.
#>
[CmdletBinding()]
param(
    [switch]$Install,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'

$ItemId       = '3809306528'   # Project Viewpoint (main item, not a fork or add-on)
$ApiUrl       = 'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/'
$ChangelogUrl = "https://steamcommunity.com/sharedfiles/filedetails/changelog/$ItemId"
$TaskName     = 'Viewpoint Watch'
$HomeDir      = Join-Path $env:LOCALAPPDATA 'viewpoint-watch'
$StateFile    = Join-Path $HomeDir 'state.json'
$InstalledPs1 = Join-Path $HomeDir 'viewpoint-watch.ps1'

function Install-Watch {
    New-Item -ItemType Directory -Force -Path $HomeDir | Out-Null
    if ($PSCommandPath -ne $InstalledPs1) {
        Copy-Item -LiteralPath $PSCommandPath -Destination $InstalledPs1 -Force
    }
    $user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $action = New-ScheduledTaskAction -Execute $psExe `
        -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$InstalledPs1`""
    $atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
    $atLogon.Delay = 'PT2M'   # give the network a moment after logon
    $daily = New-ScheduledTaskTrigger -Daily -At '12:00'
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $atLogon, $daily -Settings $settings `
        -Principal $principal -Description 'Notifies when Project Viewpoint is updated on the Steam Workshop.' `
        -Force | Out-Null
    Write-Host "Installed: task '$TaskName' runs $InstalledPs1"
}

function Uninstall-Watch {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $HomeDir) { Remove-Item -LiteralPath $HomeDir -Recurse -Force }
    Write-Host "Removed task '$TaskName' and $HomeDir"
}

function Get-TimeUpdated {
    # PowerShell 5.1 may default to TLS 1.0; Steam needs 1.2.
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $body = @{ 'itemcount' = '1'; 'publishedfileids[0]' = $ItemId }
    $r = Invoke-RestMethod -Uri $ApiUrl -Method Post -Body $body -TimeoutSec 30 -UseBasicParsing
    $d = $r.response.publishedfiledetails[0]
    if ($null -eq $d -or [int]$d.result -ne 1 -or -not $d.time_updated) { return $null }
    return [long]$d.time_updated
}

function Show-Alert([string]$text) {
    $title = 'Viewpoint Watch'
    try {
        $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
        $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime]
        $esc = [System.Security.SecurityElement]
        $xml = @"
<toast activationType="protocol" launch="$($esc::Escape($ChangelogUrl))" scenario="reminder">
  <visual><binding template="ToastGeneric">
    <text>$($esc::Escape($title))</text>
    <text>$($esc::Escape($text))</text>
  </binding></visual>
  <actions>
    <action content="Lista zmian" activationType="protocol" arguments="$($esc::Escape($ChangelogUrl))"/>
    <action content="Zamknij" activationType="system" arguments="dismiss"/>
  </actions>
</toast>
"@
        $doc = New-Object Windows.Data.Xml.Dom.XmlDocument
        $doc.LoadXml($xml)
        # Windows PowerShell's own AppUserModelID, so no app registration is needed.
        $appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show(
            [Windows.UI.Notifications.ToastNotification]::new($doc))
    } catch {
        Add-Type -AssemblyName System.Windows.Forms
        $answer = [System.Windows.Forms.MessageBox]::Show("$text`n`nOpen the change list?", $title,
            [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Information)
        if ($answer -eq [System.Windows.Forms.DialogResult]::Yes) { Start-Process $ChangelogUrl }
    }
}

if ($Install)   { Install-Watch;   return }
if ($Uninstall) { Uninstall-Watch; return }

try { $now = Get-TimeUpdated } catch { return }   # offline or Steam down: try again next time
if ($null -eq $now) { return }

New-Item -ItemType Directory -Force -Path $HomeDir | Out-Null
$saved = $null
if (Test-Path -LiteralPath $StateFile) {
    try { $saved = [long](Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json).time_updated } catch { $saved = $null }
}

if ($null -ne $saved -and $saved -ne $now) {
    $date = [DateTimeOffset]::FromUnixTimeSeconds($now).LocalDateTime.ToString('dd.MM.yyyy HH:mm')
    Show-Alert "Viewpoint was updated ($date). Check Dead County Nights.`n$ChangelogUrl"
}

if ($saved -ne $now) {
    @{ item = $ItemId; time_updated = $now } | ConvertTo-Json | Set-Content -LiteralPath $StateFile -Encoding UTF8
}
