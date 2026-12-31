@echo off
REM One-click launcher for Good Economy Simulator on Windows.
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 (
  echo Python 3 is required. Install it from https://www.python.org/downloads/ and run this again.
  pause
  exit /b 1
)
set GES_LOCAL=1
echo Starting Good Economy Simulator '97 at http://127.0.0.1:8471 ...
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8471"
python -B status.py
pause
