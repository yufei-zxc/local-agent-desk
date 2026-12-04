@echo off
setlocal
rem CDP route: restart WorkBuddy with a remote debugging port so the UI can be
rem driven directly. This is the only route that needs no credentials, because
rem it reuses the session the desktop app is already signed in with.
rem
rem Removed from the previous version: any taskkill. If WorkBuddy is running this
rem script just tells you, so a live conversation can never be killed by accident.

set "EXE=C:\Users\Lenovo\AppData\Local\Programs\WorkBuddy\WorkBuddy.exe"
set "PORT=9223"

if not exist "%EXE%" (
  echo [X] WorkBuddy.exe not found at:
  echo     %EXE%
  echo     Edit the EXE line in this file to match your install.
  pause
  exit /b 1
)

rem The single-instance lock silently drops command line flags when an instance
rem is already alive. That is what made the earlier attempt fail, so check first.
tasklist /FI "IMAGENAME eq WorkBuddy.exe" 2>nul | find /I "WorkBuddy.exe" >nul
if not errorlevel 1 (
  echo [X] WorkBuddy is still running.
  echo.
  echo     Right-click its tray icon and choose Quit ^(退出^).
  echo     Wait 3 seconds, then double-click this file again.
  echo.
  pause
  exit /b 1
)

echo [1/3] Starting WorkBuddy with --remote-debugging-port=%PORT% ...
start "" "%EXE%" --remote-debugging-port=%PORT%

echo [2/3] Waiting 12s for it to come up ...
timeout /t 12 >nul

echo [3/3] Checking http://127.0.0.1:%PORT%/json/version ...
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:%PORT%/json/version' -TimeoutSec 5; Write-Host '[OK] debug port is live:'; Write-Host $r.Content } catch { Write-Host '[X] port %PORT% is not listening.'; Write-Host '    The flag was probably dropped by the single-instance lock.'; Write-Host '    Quit from the tray (not task manager), wait 3s, try again.' }"
echo.
pause
