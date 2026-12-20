# ==============================================================================
# Start All 8 Independent FastAPI Microservices + Next.js Frontend Locally
# ==============================================================================
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$PythonExe = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$RunnerPy = Join-Path $RepoRoot "scripts\local\run_service.py"
$LogDir = Join-Path $RepoRoot "logs"
$PidFile = Join-Path $LogDir "local-pids.json"

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$Services = @(
    @{ Name = "auth-service";         Port = 8001 },
    @{ Name = "user-service";         Port = 8002 },
    @{ Name = "product-service";      Port = 8003 },
    @{ Name = "cart-service";         Port = 8004 },
    @{ Name = "order-service";        Port = 8005 },
    @{ Name = "inventory-service";    Port = 8006 },
    @{ Name = "payment-service";      Port = 8007 },
    @{ Name = "notification-service"; Port = 8008 }
)

$Pids = @{}

foreach ($svc in $Services) {
    $svcDir = Join-Path $RepoRoot "backend\$($svc.Name)"
    $outLog = Join-Path $LogDir "$($svc.Name).out.log"
    $errLog = Join-Path $LogDir "$($svc.Name).err.log"
    $proc = Start-Process -FilePath $PythonExe `
        -ArgumentList @("`"$RunnerPy`"", "`"$svcDir`"", "$($svc.Port)") `
        -WorkingDirectory $svcDir `
        -RedirectStandardOutput $outLog `
        -RedirectStandardError $errLog `
        -WindowStyle Hidden `
        -PassThru
    $Pids[$svc.Name] = $proc.Id
    Write-Host "Started $($svc.Name) on http://127.0.0.1:$($svc.Port) (PID $($proc.Id))"
}

# Start Next.js production server on http://localhost:3000
$FrontendDir = Join-Path $RepoRoot "frontend"
$feOut = Join-Path $LogDir "frontend.out.log"
$feErr = Join-Path $LogDir "frontend.err.log"
$feProc = Start-Process -FilePath "cmd.exe" `
    -ArgumentList "/c", "npm run start" `
    -WorkingDirectory $FrontendDir `
    -RedirectStandardOutput $feOut `
    -RedirectStandardError $feErr `
    -WindowStyle Hidden `
    -PassThru
$Pids["frontend"] = $feProc.Id
Write-Host "Started frontend on http://localhost:3000 (PID $($feProc.Id))"

$Pids | ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8
Write-Host "Saved PIDs to $PidFile"
