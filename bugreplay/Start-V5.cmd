@echo off
setlocal
cd /d "%~dp0"
node scripts/start-v5.cjs
if errorlevel 1 pause
