@echo off
rem Dung chung cho cac tep .bat: kiem tra Node.js va tep .env
where node >nul 2>nul
if errorlevel 1 (
  echo Chua co Node.js. Tai ban LTS tai https://nodejs.org, cai xong thi mo lai tep nay.
  pause
  exit /b 1
)
node -e "const [a,b]=process.versions.node.split(String.fromCharCode(46)).map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)"
if errorlevel 1 (
  echo Node.js qua cu. Can ban 22.13 tro len: https://nodejs.org
  pause
  exit /b 1
)
if not exist .env if exist .env.example copy .env.example .env >nul
exit /b 0
