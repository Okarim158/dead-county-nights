# Viewpoint Watch

Dead County Nights is built against one version of Project Viewpoint (Steam Workshop item `3809306528`), and each
Viewpoint update needs a manual check of the pack. `viewpoint-watch.ps1` shows a Windows notification when that
item's `time_updated` changes, with a link to the Workshop change notes.

- Asks the public Steam Web API (`ISteamRemoteStorage/GetPublishedFileDetails/v1`, POST, no key) for the item id only.
  Nothing else is sent anywhere.
- Saves the last seen value in `%LOCALAPPDATA%\viewpoint-watch\state.json`. The first run only saves it, no alert.
- Shows a toast; if toasts fail, a message box. No network means no output and no error.
- Windows PowerShell 5.1 and built-in Windows modules only. No admin rights.

Only the main Viewpoint item is watched. Nightly builds are shared outside the Workshop, so they are not covered.

## Install

From a PowerShell window, in the folder with the script:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\viewpoint-watch.ps1 -Install
```

This copies the script to `%LOCALAPPDATA%\viewpoint-watch\` and registers the scheduled task `Viewpoint Watch` for
the current user: at logon (after a 2-minute delay) and daily at 12:00 (or as soon as possible after a missed run),
in a hidden PowerShell window.

Check it: `schtasks /query /tn "Viewpoint Watch"`. Run it now: `schtasks /run /tn "Viewpoint Watch"`.

To test the alert, lower `time_updated` in `state.json` and run the task. The script saves the real value again.

## Remove

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\viewpoint-watch\viewpoint-watch.ps1" -Uninstall
```

This removes the task and the `%LOCALAPPDATA%\viewpoint-watch\` folder. To pause it instead:
`schtasks /change /tn "Viewpoint Watch" /disable`.
