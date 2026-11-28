param([string]$Go = 'go')
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path $PSScriptRoot -Parent
$revision = 'cac5dbc0e1150c0f93e309d8de68bb483f50f499'
$taskBuild = Join-Path $taskRoot '.expo/hongguo-build'
New-Item -ItemType Directory -Force $taskBuild | Out-Null
$archive = Join-Path $taskBuild 'source.zip'
Invoke-WebRequest "https://codeload.github.com/beilunyang/openhongguo/zip/$revision" -OutFile $archive
Expand-Archive -LiteralPath $archive -DestinationPath $taskBuild -Force
$sourceRoot = Join-Path $taskBuild "openhongguo-$revision"

# Upstream PR #25: playback must retain x-medusa (the published 0.4.1 drops it).
$signer = Join-Path $sourceRoot 'internal/protocol/sign/playback.go'
$source = [IO.File]::ReadAllText($signer)
if (-not $source.Contains('delete(headers, "x-medusa")')) { throw 'Unexpected upstream playback signer' }
[IO.File]::WriteAllText($signer, $source.Replace('delete(headers, "x-medusa")', ''))
Copy-Item (Join-Path $PSScriptRoot 'hongguo-wasm/noval.go') (Join-Path $sourceRoot 'bindings/node/wasm/noval.go')
$oldOS = $env:GOOS
$oldArch = $env:GOARCH
try {
  $env:GOOS = 'js'
  $env:GOARCH = 'wasm'
  Push-Location $sourceRoot
  try {
    & $Go build -trimpath -o (Join-Path $taskRoot 'assets/hongguo/openhongguo.wasm') ./bindings/node/wasm
    if ($LASTEXITCODE -ne 0) { throw 'WASM build failed' }
    $goRoot = (& $Go env GOROOT).Trim()
    $runtimePath = Join-Path $goRoot 'lib/wasm/wasm_exec.js'
    $runtime = [IO.File]::ReadAllText($runtimePath) | ConvertTo-Json -Compress
    [IO.File]::WriteAllText((Join-Path $taskRoot 'src/dramas/vendor/wasmRuntime.ts'), "// Go runtime, BSD-3-Clause; see GO-LICENSE. Generated; do not edit.`nexport default $runtime;`n")
  } finally { Pop-Location }
} finally { $env:GOOS = $oldOS; $env:GOARCH = $oldArch }
