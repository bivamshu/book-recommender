# Start Book Tracker quietly whenever you log in to Windows.
#   powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\autostart.ps1 -Remove
param([switch]$Remove)

$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot
$link = Join-Path ([Environment]::GetFolderPath("Startup")) "Book Tracker.lnk"

if ($Remove) {
    if (Test-Path $link) { Remove-Item $link }
    Write-Host "Book Tracker will no longer start when you log in."
    exit
}

$python = Join-Path $root ".venv\Scripts\pythonw.exe"
if (-not (Test-Path $python)) { throw "Set the app up first. See README.md." }

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = $python
$shortcut.Arguments = "-m booktracker"
$shortcut.WorkingDirectory = Join-Path $root "backend"
$shortcut.Description = "Book Tracker"
$shortcut.Save()
Write-Host "Book Tracker will start when you log in. To start it now, open: $link"
