@echo off
title Private Vault - Local Update Server
echo ============================================
echo   Starting local update server
echo   URL: http://127.0.0.1:8765
echo ============================================
echo.
echo  Keep this window OPEN while installing or
echo  updating the extension. Close it when done -
echo  the installed extension keeps working.
echo.
cd /d "%~dp0"
python -m http.server 8765 --directory "%~dp0"
pause