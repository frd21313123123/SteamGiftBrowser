@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0scripts\build.ps1"
if errorlevel 1 (
  echo Build failed. See the error above.
  pause
  exit /b 1
)
start "" "%~dp0dist"
