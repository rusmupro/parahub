@echo off
rem PARAHUB launcher for Windows: uses node from PATH, otherwise the one bundled with DSH.
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel%==0 (
  node server\index.js
  goto :eof
)

set "DSH_NODE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if exist "%DSH_NODE%" (
  "%DSH_NODE%" server\index.js
  goto :eof
)

echo.
echo   Node.js 22.5+ not found. Install it from https://nodejs.org
echo   or run the server with any node you already have:
echo     node server\index.js
echo.
pause
