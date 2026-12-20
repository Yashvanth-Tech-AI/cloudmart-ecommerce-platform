# ==============================================================================
# Stop All Locally Running CloudMart Microservices & Frontend
# ==============================================================================
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$PidFile = Join-Path $RepoRoot "logs\local-pids.json"

if (-not (Test-Path $PidFile)) {
    Write-Host "No running PID file found at $PidFile."
    exit 0
}

$Pids = Get-Content $PidFile -Raw | ConvertFrom-Json
foreach ($prop in $Pids.PSObject.Properties) {
    $pidVal = [int]$prop.Value
    try {
        Stop-Process -Id $pidVal -Force -ErrorAction Stop
        Write-Host "Stopped $($prop.Name) (PID $pidVal)"
    } catch {
        Write-Host "$($prop.Name) (PID $pidVal) already stopped"
    }
}
Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
