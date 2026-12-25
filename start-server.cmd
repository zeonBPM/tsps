@echo off
setlocal
cd /d "%~dp0"

echo Starting TSPS (server + client)...
echo.

where corepack >nul 2>nul
if %errorlevel%==0 (
  call corepack yarn start
) else (
  call yarn start
)

if errorlevel 1 (
  echo.
  echo Server exited with an error.
  pause
)
