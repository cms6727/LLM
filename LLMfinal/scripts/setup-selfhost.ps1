$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$runtimeRoot=Join-Path (Split-Path $projectRoot -Parent) 'tmp/instructiongap-selfhost'
New-Item -ItemType Directory -Path $runtimeRoot -Force | Out-Null
$release=Invoke-RestMethod 'https://api.github.com/repos/ollama/ollama/releases/latest'
$asset=$release.assets | Where-Object name -eq 'ollama-windows-amd64.zip'
if (!$asset) { throw 'Official Ollama Windows package not found.' }
$archive=Join-Path $runtimeRoot 'ollama-windows-amd64.zip'
Write-Host 'Downloading official Ollama. This requires several GB of free disk space.'
Invoke-WebRequest $asset.browser_download_url -OutFile $archive
if ($asset.digest -like 'sha256:*') { if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLower() -ne $asset.digest.Substring(7)) { throw 'Download hash mismatch.' } }
Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $runtimeRoot 'ollama') -Force
Write-Host 'Setup finished. Run start-selfhost.cmd to download the model and start the service.'
