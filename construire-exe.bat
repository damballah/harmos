@echo off
rem Construit Harmos.exe (dossier dist\Harmos) avec PyInstaller : pas besoin de Python pour l'utiliser ensuite.
rem Les donnees (Tasks, Notes, MyKBase...) seront creees a cote de Harmos.exe.
cd /d "%~dp0"
set "PY=py -3"
where py >nul 2>nul || set "PY=python"
rem Construction dans un environnement Python isole (.venv-build) : seul PyInstaller y est installe,
rem aucun autre paquet de votre Python ne peut se retrouver dans Harmos.exe ni dans le journal.
set "PYTHONPATH="
set "PYTHONHOME="
set "PYTHONNOUSERSITE=1"
if not exist .venv-build\Scripts\python.exe (
  %PY% -m venv .venv-build || goto :err
)
set "BPY=.venv-build\Scripts\python.exe"
"%BPY%" -m pip install --upgrade pip pyinstaller || goto :err
rem Version, copyright (Damballah Oueddo) et site web, visibles dans Proprietes > Details de Harmos.exe
"%BPY%" outils\version_exe.py || goto :err
"%BPY%" -m PyInstaller --noconfirm --clean --windowed --onedir --name Harmos --icon harmos.ico ^
  --version-file outils\version_exe.txt ^
  --hidden-import server --hidden-import backup --hidden-import docexport --hidden-import docimages ^
  --hidden-import pptxgen --hidden-import preview --hidden-import textindex --hidden-import testdata ^
  Harmos.pyw || goto :err
xcopy app dist\Harmos\app /E /I /Y /Q >nul
xcopy Languages dist\Harmos\Languages /E /I /Y /Q >nul
copy /Y LICENSE dist\Harmos\ >nul
copy /Y harmos.ico dist\Harmos\ >nul
copy /Y README.md dist\Harmos\ >nul
copy /Y creer-raccourci.bat dist\Harmos\ >nul
if not exist dist\Harmos\outils mkdir dist\Harmos\outils
copy /Y outils\creer-raccourci.ps1 dist\Harmos\outils\ >nul
echo.
echo Termine : dist\Harmos\Harmos.exe
echo Copiez tout le dossier dist\Harmos ou vous voulez (pas seulement le .exe).
pause
exit /b 0
:err
echo La construction a echoue.
pause
exit /b 1
