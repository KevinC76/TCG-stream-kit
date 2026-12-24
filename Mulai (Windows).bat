@echo off
title TCG Stream Kit
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Unduh versi LTS dari https://nodejs.org lalu buka file ini lagi.
  pause
  exit /b 1
)
node scripts\launch.mjs
pause
