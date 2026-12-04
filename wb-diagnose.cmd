@echo off
rem WorkBuddy member diagnosis. Read-only: it never launches anything.
rem
rem Why this exists: the WorkBuddy install ships ONLY the lite CLI bundle.
rem   dist/codebuddy.js        <- missing (the interactive TUI)
rem   dist/codebuddy-headless.js <- missing
rem   dist/lazy/ , lazy-headless/ <- missing
rem and the command table has no login subcommand. So there is no screen where
rem "/login" can be typed; running the CLI bare dies with
rem "Cannot find module '../dist/codebuddy'". Do not chase CLI login again.
title WorkBuddy member diagnosis
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [X] node not found in PATH. Install Node.js or run this from a shell that has it.
  pause
  exit /b 1
)

node scripts\diagnose-wb.mjs

echo.
echo ------------------------------------------------------------
echo If the verdict above says CLI is unusable, use the CDP route:
echo   1. Right-click the WorkBuddy tray icon and Quit (do NOT kill it).
echo   2. Double-click wb-debug-restart.cmd
echo ------------------------------------------------------------
echo.
pause
