@echo off
chcp 65001 >nul
cd /d "%~dp0"
call scripts\kiem-node.bat || exit /b 1
node --disable-warning=ExperimentalWarning scripts/kiem-tra-zalo.js
pause
