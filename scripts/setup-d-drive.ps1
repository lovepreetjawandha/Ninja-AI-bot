<#
.SYNOPSIS
  Configures Ninja AI, Ollama models, HuggingFace/Whisper cache, and Python STT venv on D: drive.
#>
param(
  [string]$DataRoot = "D:\Ninja AI\data"
)

$ErrorActionPreference = "Stop"

$dirs = @(
  $DataRoot,
  "$DataRoot\ollama-models",
  "$DataRoot\whisper-cache",
  "$DataRoot\pip-cache",
  "$DataRoot\logs",
  "$DataRoot\tmp"
)

foreach ($dir in $dirs) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
}

[Environment]::SetEnvironmentVariable("NINJA_DATA_DIR", $DataRoot, "User")
[Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "$DataRoot\ollama-models", "User")
[Environment]::SetEnvironmentVariable("HF_HOME", "$DataRoot\whisper-cache", "User")
[Environment]::SetEnvironmentVariable("HUGGINGFACE_HUB_CACHE", "$DataRoot\whisper-cache", "User")

Write-Host "Configured D: drive storage variables:"
Write-Host "  NINJA_DATA_DIR        = $DataRoot"
Write-Host "  OLLAMA_MODELS         = $DataRoot\ollama-models"
Write-Host "  HF_HOME               = $DataRoot\whisper-cache"
Write-Host ""
Write-Host "If installing Ollama locally, run: winget install Ollama.Ollama"
Write-Host "Ollama will automatically store pulled models in $DataRoot\ollama-models."
