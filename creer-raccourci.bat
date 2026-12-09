@echo off
rem Cree un raccourci « Harmos » (avec son icone) sur le Bureau et dans le menu Demarrer.
rem Le raccourci ouvre Harmos dans sa propre fenetre, sans fenetre noire.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0outils\creer-raccourci.ps1" -Dossier "%~dp0."
timeout /t 4 >nul
