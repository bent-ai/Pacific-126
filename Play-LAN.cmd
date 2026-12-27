@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 22 or newer first. & pause & exit /b 1)
if not exist node_modules\ws\index.js (
  call npm ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (pause & exit /b 1)
)
set "PORT=8126"
set "HOST=127.0.0.1"
echo Keep this window open while playing. Press Ctrl+C to stop.
node server.mjs --lan --open
if errorlevel 1 pause
