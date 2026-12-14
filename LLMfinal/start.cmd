@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22 or newer is required. Install it from https://nodejs.org
  pause
  exit /b 1
)
echo Open http://127.0.0.1:8787 in your browser.
echo Press Ctrl+C to stop the local server.
node scripts/serve.mjs
pause
