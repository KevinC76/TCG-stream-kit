@echo off
title TCG Stream Kit
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org and open this file again.
  pause
  exit /b 1
)
node scripts\obs-setup.ts --ask
pause
