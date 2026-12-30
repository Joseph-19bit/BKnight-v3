@echo off
chcp 65001 >nul
cd /d "%~dp0"
call scripts\kiem-node.bat || exit /b 1
title BKnight - radar that
echo Trang web se tu mo. Giu cua so nay mo: dong cua so la NGUNG THEO DOI.
echo May tinh ngu thi BKnight cung ngung. Chay TU-MO-CUNG-MAY.bat de tat che do ngu.
set BKNIGHT_OPEN=1
:chay
node --disable-warning=ExperimentalWarning backend/bridge/start.js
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
