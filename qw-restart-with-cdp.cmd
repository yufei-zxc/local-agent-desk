@echo off
setlocal EnableDelayedExpansion
rem 重启千问办公并带远程调试端口，随后自检端口。
rem 为什么必须杀进程：--remote-debugging-port 只在进程启动时读取；
rem 已经有一个实例在跑时，单实例锁会静默丢掉这个参数。
rem 日志写到 qw-restart.log，方便事后核对结果。

set "EXE=D:\应用\软件\QwenWorkCN\2.4.4-26120201\QwenWorkCN.exe"
set "PORT=9225"
set "LOG=%~dp0qw-restart.log"

call :log "=== restart requested ==="

if not exist "%EXE%" (
  call :log "[X] exe not found: %EXE%"
  exit /b 1
)

call :log "killing QwenWorkCN.exe in 3s"
timeout /t 3 >nul

for /f "tokens=2 delims=," %%p in ('tasklist /FI "IMAGENAME eq QwenWorkCN.exe" /FO CSV /NH 2^>nul') do (
  taskkill /PID %%~p /T /F >nul 2>&1
)

set /a n=0
:waitgone
timeout /t 1 >nul
tasklist /FI "IMAGENAME eq QwenWorkCN.exe" 2>nul | find /I "QwenWorkCN.exe" >nul
if not errorlevel 1 (
  set /a n+=1
  if !n! lss 20 goto waitgone
)
call :log "processes cleared after ~!n!s"

start "" "%EXE%" --remote-debugging-port=%PORT%
call :log "launched with --remote-debugging-port=%PORT%"

set /a k=0
:poll
timeout /t 2 >nul
set /a k+=1
powershell -NoProfile -Command "try{$r=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:%PORT%/json/version' -TimeoutSec 3; exit 0}catch{exit 1}" >nul 2>&1
if not errorlevel 1 (
  call :log "[OK] port %PORT% live after ~!k! polls"
  goto done
)
if !k! lss 15 goto poll

call :log "[X] port %PORT% never came up; relaunching without the flag so the app still works"
start "" "%EXE%"

:done
call :log "=== done ==="
exit /b 0

:log
>>"%LOG%" echo [%date% %time%] %~1
exit /b 0
