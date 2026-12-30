@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "TEP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\BKnight.bat"
if exist "%TEP%" goto go
echo BKnight se tu mo moi khi dang nhap Windows, o che do radar that.
choice /c CK /m "Dong y"
if errorlevel 2 goto ngu
> "%TEP%" echo @echo off
>> "%TEP%" echo chcp 65001 ^>nul
>> "%TEP%" echo start "BKnight" /min "%~dp0CHAY-RADAR-THAT.bat"
echo Da bat tu mo.
goto ngu
:go
echo BKnight dang duoc dat tu mo cung Windows.
choice /c CK /m "Tat tu mo"
if errorlevel 2 goto ngu
del "%TEP%"
echo Da tat tu mo.
:ngu
echo.
echo May tinh ngu thi BKnight ngung theo doi.
choice /c CK /m "Dat may khong tu ngu khi dang cam dien"
if errorlevel 2 goto het
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
echo Da dat. Muon doi lai: Settings, System, Power.
echo Neu la laptop, hay de may mo nap, vi gap nap may van ngu.
:het
pause
