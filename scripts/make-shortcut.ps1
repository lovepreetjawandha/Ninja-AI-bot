$WshShell = New-Object -comObject WScript.Shell
$desktopPath = [System.Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopPath "Ninja AI.lnk"

$Shortcut = $WshShell.CreateShortcut($shortcutPath)
$Shortcut.TargetPath = "D:\Ninja AI\node_modules\electron\dist\electron.exe"
$Shortcut.Arguments = "`"D:\Ninja AI`""
$Shortcut.WorkingDirectory = "D:\Ninja AI"
$Shortcut.Description = "Ninja AI Desktop Assistant"
$Shortcut.IconLocation = "D:\Ninja AI\node_modules\electron\dist\electron.exe,0"
$Shortcut.Save()

Write-Host "Direct GUI shortcut created successfully at: $shortcutPath"
