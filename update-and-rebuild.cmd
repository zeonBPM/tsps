@echo off
setlocal
cd /d "%~dp0"

echo Updating TSPS...
echo.

git pull --ff-only
if errorlevel 1 (
  echo.
  echo Git pull failed. Resolve git issues, then run this script again.
  pause
  exit /b 1
)

echo.
echo Installing dependencies...
where corepack >nul 2>nul
if %errorlevel%==0 (
  call corepack yarn install
  if errorlevel 1 goto :fail
  call corepack yarn --cwd server install
  if errorlevel 1 goto :fail
  call corepack yarn --cwd client install
  if errorlevel 1 goto :fail
) else (
  call yarn install
  if errorlevel 1 goto :fail
  call yarn --cwd server install
  if errorlevel 1 goto :fail
  call yarn --cwd client install
  if errorlevel 1 goto :fail
)

echo.
echo Building server...
where corepack >nul 2>nul
if %errorlevel%==0 (
  call corepack yarn --cwd server build
) else (
  call yarn --cwd server build
)
if errorlevel 1 goto :fail

echo.
echo Building client...
where corepack >nul 2>nul
if %errorlevel%==0 (
  call corepack yarn --cwd client build
) else (
  call yarn --cwd client build
)
if errorlevel 1 goto :fail

echo.
echo Update and rebuild complete.
pause
exit /b 0

:fail
echo.
echo Update/build failed.
pause
exit /b 1
