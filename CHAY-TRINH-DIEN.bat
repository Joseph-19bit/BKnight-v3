@echo off
chcp 65001 >nul
cd /d "%~dp0"
call scripts\kiem-node.bat || exit /b 1
title BKnight - trinh dien
echo Ban trinh dien: nguoi va tin nhan deu la mo phong. Trang web se tu mo.
echo Giu cua so nay mo. Dong cua so la tat BKnight.
set BKNIGHT_OPEN=1
:chay
node --disable-warning=ExperimentalWarning backend/app/server.js
set MA=%errorlevel%
set BKNIGHT_OPEN=
if "%MA%"=="0" goto het
if "%MA%"=="1" goto het
if "%MA%"=="98" goto het
echo.
echo BKnight vua dung dot ngot, ma %MA%. Tu mo lai sau 5 giay. Bam Ctrl+C de dung han.
timeout /t 5 >nul
goto chay
:het
pause
