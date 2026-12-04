$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$runtime = Join-Path $root 'runtime'
$zipLocal = Join-Path $root 'python-3.13.11-embed-amd64.zip'
$downloadUrl = 'https://www.python.org/ftp/python/3.13.11/python-3.13.11-embed-amd64.zip'
$downloaded = $false

try {
    if (Test-Path (Join-Path $runtime 'python.exe')) {
        Write-Host 'Portable Python is already present. No setup required.'
        exit 0
    }
    if (-not (Test-Path $zipLocal)) {
        Write-Host 'Downloading official Python 3.13.11 embeddable package (64-bit)...'
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -Uri $downloadUrl -OutFile $zipLocal -UseBasicParsing
        $downloaded = $true
    } else {
        Write-Host 'Using Python ZIP placed beside launcher (offline setup).'
    }
    if (-not (Test-Path $runtime)) { New-Item -Path $runtime -ItemType Directory | Out-Null }
    Expand-Archive -Path $zipLocal -DestinationPath $runtime -Force
    $pth = Join-Path $runtime 'python313._pth'
    if (-not (Test-Path $pth)) { throw 'Python embeddable runtime is missing python313._pth.' }
    $lines = @(Get-Content $pth)
    if ($lines -notcontains '..\server') { Add-Content -Path $pth -Value '..\server' -Encoding ascii }
    if (-not (Test-Path (Join-Path $runtime 'python.exe'))) { throw 'Python executable was not extracted.' }
    Write-Host 'Runtime ready. This is portable; Python was NOT installed into Windows.' -ForegroundColor Green
    exit 0
} catch {
    Write-Host ('Runtime setup failed: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host 'Put python-3.13.11-embed-amd64.zip from python.org beside Start Multiverse RP.bat and retry.'
    exit 1
} finally {
    if ($downloaded -and (Test-Path $zipLocal)) { Remove-Item $zipLocal -Force }
}
