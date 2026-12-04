$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Test-Path (Join-Path $root 'runtime\python.exe'))) {
    Write-Host 'First run Setup Runtime.bat to bundle the official portable Python runtime.' -ForegroundColor Red
    exit 1
}
$staging = Join-Path $env:TEMP ('Multiverse-RP-release-' + [guid]::NewGuid().ToString('N'))
$package = Join-Path $staging 'Multiverse RP'
$destination = Join-Path (Split-Path -Parent $root) 'Multiverse-RP-Windows-Portable-OFFLINE.zip'
try {
    New-Item -Path $package -ItemType Directory -Force | Out-Null
    foreach ($folder in @('app', 'server', 'runtime', 'offline-model')) {
        Copy-Item (Join-Path $root $folder) (Join-Path $package $folder) -Recurse -Force
    }
    foreach ($name in @('Start Multiverse RP.bat', 'README-FIRST.txt', 'Setup Runtime.bat', 'Setup Runtime.ps1', 'Build OFFLINE shareable ZIP.bat', 'Build OFFLINE shareable ZIP.ps1', 'Setup Semantic Recall.bat', 'README-SEMANTIC-RECALL.txt')) {
        Copy-Item (Join-Path $root $name) (Join-Path $package $name) -Force
    }
    # Intentionally never ship someone's private Data (stories, media, API keys).
    New-Item -Path (Join-Path $package 'Data') -ItemType Directory -Force | Out-Null
    Copy-Item (Join-Path $root 'Data\README.txt') (Join-Path $package 'Data\README.txt')
    if (Test-Path $destination) { Remove-Item $destination -Force }
    Compress-Archive -Path $package -DestinationPath $destination -CompressionLevel Optimal
    Write-Host "Offline-ready package saved: $destination" -ForegroundColor Green
    Write-Host 'The ZIP includes Python + the offline BGE model, excluding private stories, media and API keys.'
    exit 0
} catch {
    Write-Host ('Unable to build release: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
} finally {
    if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
}
