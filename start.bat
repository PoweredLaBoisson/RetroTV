@echo off
cd /d "%~dp0"
set HOST=0.0.0.0
set PORT=8099
set TZ=Europe/Paris
echo.
echo  RetroTV - Recepteur : http://localhost:8099
echo  Regie              : http://localhost:8099/studio
echo.
node server.js
if errorlevel 1 pause
