@echo off
cd /d "%~dp0"
if not defined JF_NODE set "JF_NODE=node"
:loop
"%JF_NODE%" server\server.js
echo.
echo Server stopped. Restarting in 3 seconds... close this window to quit for good.
timeout /t 3 /nobreak >nul
goto loop