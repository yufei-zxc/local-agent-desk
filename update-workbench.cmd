@echo off
title Update workbench
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\Lenovo\.dsh\agent-collab\update-workbench.ps1" %*
echo.
pause
