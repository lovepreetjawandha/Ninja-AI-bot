$WshShell = New-Object -comObject WScript.Shell
$desktopPath = [System.Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopPath "Ninja AI.lnk"
$batchPath = "D:\Ninja AI\Ninja-AI.bat"

$lines = @(
    '@echo off',
    'cd /d "D:\Ninja AI"',
    'start "" "D:\Ninja AI\node_modules\.bin\electron.cmd" .',
    'exit'
)
Set-Content -Path $batchPath -Value $lines -Encoding ASCII

$Shortcut = $WshShell.CreateShortcut($shortcutPath)
$Shortcut.TargetPath = "D:\Ninja AI\Ninja-AI.bat"
$Shortcut.WorkingDirectory = "D:\Ninja AI"
$Shortcut.Description = "Ninja AI Desktop Assistant"
$Shortcut.WindowStyle = 7
$Shortcut.Save()

Write-Host "Created Desktop shortcut at: $shortcutPath"
Write-Host "Created launcher batch at: $batchPath"
