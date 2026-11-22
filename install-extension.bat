@echo off
title Private Vault ^& History - Installer
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem ===== 1. Request administrator privileges =====
net session >nul 2>&1
if not "%errorlevel%"=="0" (
  echo Requesting administrator privileges. Click "Yes" in the UAC prompt...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo ============================================
echo   Private Vault ^& History - Policy Installer
echo ============================================
echo.
echo Close Chrome/Edge first (writing works anyway, but the
echo extension loads only after the browser is restarted).
echo.
echo Choose target browser:
echo   1 - Chrome
echo   2 - Edge
echo   3 - Both Chrome ^& Edge
echo.
set /p B="Enter number [1/2/3]: "

if "%B%"=="1" call :doimport chrome-policy.reg Chrome
if "%B%"=="2" call :doimport edge-policy.reg Edge
if "%B%"=="3" (
  call :doimport chrome-policy.reg Chrome
  call :doimport edge-policy.reg Edge
)
if not defined DONE (
  echo Invalid input. Run the script again.
  pause
  exit /b
)

echo.
echo ============================================
echo   Done! Fully close and reopen the browser.
echo   Open chrome://extensions to verify - the
echo   extension should appear with no
echo   "Developer mode" mark.
echo ============================================
pause
exit /b

:doimport
echo Importing %2 policy...
reg import "%~1" >nul 2>&1
if errorlevel 1 (
  echo [FAILED] %2 policy import failed. Run as administrator.
  pause
  exit /b
)
echo [OK] %2 policy imported
set DONE=1
goto :eof