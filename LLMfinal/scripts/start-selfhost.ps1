$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$runtimeRoot=Join-Path (Split-Path $projectRoot -Parent) 'tmp/instructiongap-selfhost'
$ollamaExe=Join-Path $runtimeRoot 'ollama/ollama.exe'
if (!(Test-Path -LiteralPath $ollamaExe)) { throw 'Ollama is missing. Run scripts/setup-selfhost.ps1 first.' }
$nodeExe=(Get-Command node -ErrorAction SilentlyContinue).Source
if (!$nodeExe) {
 $nodeExe=Get-ChildItem 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime*/dependencies/node/bin/node.exe' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (!$nodeExe) { throw 'Install Node.js 22 or later, then run again.' }
$env:OLLAMA_HOST='127.0.0.1:11435'
$env:OLLAMA_MODELS=Join-Path $runtimeRoot 'models'
$env:OLLAMA_NO_CLOUD='1'
$env:OLLAMA_NUM_PARALLEL='1'
$env:PORT='8793'
try { $null=Invoke-RestMethod 'http://127.0.0.1:11435/api/tags' -TimeoutSec 2 }
catch {
 $ollamaProcess=Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimeRoot 'server-out.log') -RedirectStandardError (Join-Path $runtimeRoot 'server-error.log')
 for($i=0;$i -lt 30;$i++){Start-Sleep -Seconds 1;try{$null=Invoke-RestMethod 'http://127.0.0.1:11435/api/tags' -TimeoutSec 2;break}catch{}}
}
$models=Invoke-RestMethod 'http://127.0.0.1:11435/api/tags'
if (!($models.models.name -contains 'qwen3-vl:4b-instruct')) { & $ollamaExe pull qwen3-vl:4b-instruct; if($LASTEXITCODE -ne 0){throw 'Model download failed.'} }
try { $state=Invoke-RestMethod 'http://127.0.0.1:8793/api/selfhost/health' -TimeoutSec 2; if($state.ready){ Write-Host 'Already running: http://127.0.0.1:8793/index.html';exit 0} } catch {}
Write-Host 'Open http://127.0.0.1:8793/index.html . Close this window to stop the web server.'
& $nodeExe (Join-Path $PSScriptRoot 'selfhost-server.mjs')

