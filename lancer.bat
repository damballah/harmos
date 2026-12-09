@echo off
title Harmos
cd /d "%~dp0"
where py >nul 2>nul && (py -3 harmos.py & goto :end)
where python >nul 2>nul && (python harmos.py & goto :end)
echo Python n'est pas installe. Telechargez-le sur https://www.python.org/downloads/
echo (cochez "Add python.exe to PATH" pendant l'installation)
pause
:end
