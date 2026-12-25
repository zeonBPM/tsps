@echo off
setlocal
cd /d "%~dp0"

echo Stopping TSPS server/client processes...
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='SilentlyContinue'; $root=(Resolve-Path '.').Path; $ports=@(3000,43594,49600,49700); $pids=@(); foreach($port in $ports){ $conns=Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue; if($conns){ $pids += $conns.OwningProcess } }; $procs=Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine -like ('*' + $root + '*') -and $_.CommandLine -match 'local-panel|Server\.ts|elvarg[/\\]Server|craco|run-with-env\.mjs|scripts[/\\]start\.js|nodemon|tsx[/\\]dist[/\\]cli\.mjs' }; if($procs){ $pids += $procs.ProcessId }; $pids=$pids | Where-Object { $_ -and $_ -ne $PID } | Sort-Object -Unique; if(-not $pids){ Write-Host 'No TSPS server/client processes found.'; exit 0 }; foreach($procId in $pids){ $p=Get-CimInstance Win32_Process -Filter ('ProcessId=' + $procId); if($p){ Write-Host ('Stopping PID ' + $procId + ' ' + $p.Name); Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } }; Write-Host 'Done.'"

echo.
pause
